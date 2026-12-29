import {
  CATEGORIES, EXPENSE_GROUPS, PHOTO_ACCEPT, isPhotoFile, toCents, formatRM, lineTotal, cartItems, cartTotal,
  isoDate, shiftMonth, monthSummary, monthlyTrend,
  PERIODS, PERIOD_NAMES, periodStart, shiftPeriod, periodLabel, formatDate, autoSlash, parseDateInput,
} from './logic.js?v=13';
import { donutChart, selectSlice, trendChart, selectMonth } from './charts.js?v=13';
import { createStore } from './store.js?v=13';
import { startCamera, stopCamera, captureAim, readPrice } from './scanner.js?v=13';

const view = document.getElementById('view');
const tabs = document.getElementById('tabs');
const toastEl = document.getElementById('toast');

let store;
const state = {
  month: isoDate().slice(0, 7),
  txType: 'expense',
  todoPeriod: 'day',
  todoAnchor: isoDate(), // any date inside the period being shown
  scanItem: '',
  receiptDraft: false, // true after "Finish shopping"
  photo: null,
  editing: '', // id of the list row being edited
};

// ---------- helpers ----------

// Every value placed in HTML goes through this: the data is typed by several people.
const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let toastTimer;
function toast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.hidden = true), 3500);
}

const options = (list, selected) =>
  list.map((v) => `<option${v === selected ? ' selected' : ''}>${esc(v)}</option>`).join('');

const niceDate = formatDate;

/** Choices for the Category box; expenses are listed under their headings. */
function categoryOptions(type, selected) {
  if (type !== 'expense') return options(CATEGORIES[type], selected);
  const placeholder = selected ? '' : '<option value="" disabled selected>Choose category</option>';
  return placeholder + EXPENSE_GROUPS.map(
    ([group, items]) => `<optgroup label="${esc(group)}">${options(items, selected)}</optgroup>`,
  ).join('');
}

const glyph = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const PENCIL = glyph('<path d="M4 20h4L19 9a2.800 2.800 0 0 0-4-4L4 16v4Z"/><path d="m13.500 6.500 4 4"/>');
const TRASH = glyph('<path d="M4 7h16M10 11v6M14 11v6M9 7V4h6v3M6 7l1 13h10l1-13"/>');

const editButton = (id, label) =>
  `<button class="icon" data-action="edit" data-id="${esc(id)}" aria-label="Edit ${esc(label)}">${PENCIL}</button>`;

/** A list row turned into a small form. */
const editRow = (form, id, fields) => `
  <li class="editing">
    <form data-form="${form}" data-id="${esc(id)}">
      ${fields}
      <div class="row">
        <button type="button" class="secondary grow" data-action="cancel-edit">Cancel</button>
        <button class="grow">Save</button>
      </div>
    </form>
  </li>`;

/** Keeps a saved category selectable even if it is no longer in the list. */
function editCategory(type, selected) {
  const known = type === 'expense' ? EXPENSE_GROUPS.flatMap(([, items]) => items) : CATEGORIES[type];
  const extra = selected && !known.includes(selected) ? options([selected], selected) : '';
  return `<label>Category<select name="category" required>${extra}${categoryOptions(type, selected)}</select></label>`;
}

const txEditRow = (t) => editRow('edit-tx', t.id, `
  <label>Type<select name="type">
    <option value="expense"${t.type === 'expense' ? ' selected' : ''}>Expense</option>
    <option value="income"${t.type === 'income' ? ' selected' : ''}>Income</option>
  </select></label>
  <label>Amount (RM)<input name="amount" inputmode="decimal" value="${(t.amount_cents / 100).toFixed(2)}" required></label>
  ${editCategory(t.type, t.category)}
  <label>Note<input name="note" maxlength="80" value="${esc(t.note)}" placeholder="Optional"></label>
  ${dateField(t.date)}`);

/** For the grocery list and the trolley; the price box appears once an item is priced. */
const itemEditRow = (i) => editRow('edit-item', i.id, `
  <label>Item name<input name="name" maxlength="60" value="${esc(i.name)}" required></label>
  <div class="row">
    <label class="grow">Quantity<input name="qty" type="number" min="0.1" step="any" value="${esc(i.qty)}" required></label>
    ${i.price_cents != null ? `<label class="grow">Price (RM)<input name="price" inputmode="decimal" value="${(i.price_cents / 100).toFixed(2)}" required></label>` : ''}
  </div>`);

const receiptEditRow = (r, category) => editRow('edit-receipt', r.id, `
  <label>Shop<input name="shop" maxlength="60" value="${esc(r.shop)}" required></label>
  <label>Total paid (RM)<input name="total" inputmode="decimal" value="${(r.total_cents / 100).toFixed(2)}" required></label>
  ${editCategory('expense', category)}
  ${dateField(r.date)}`);

/** The date moves the task to the day, week, month or year containing it. */
const todoEditRow = (t) => editRow('edit-todo', t.id, `
  <label>Task<input name="title" maxlength="100" value="${esc(t.title)}" required></label>
  <label>List<select name="period">
    ${PERIODS.map((p) => `<option value="${p}"${p === t.period ? ' selected' : ''}>${esc(PERIOD_NAMES[p])}</option>`).join('')}
  </select></label>
  ${dateField(t.period_start)}`);

/** A typed dd/MM/yyyy box with a calendar button (the button's own date format follows the phone). */
const dateField = (iso = isoDate()) => `
  <label>Date (dd/MM/yyyy)
    <span class="datefield">
      <input name="date" data-date inputmode="numeric" autocomplete="off" placeholder="dd/MM/yyyy" maxlength="10" value="${formatDate(iso)}" required>
      <input type="date" class="datepick" value="${esc(iso)}" aria-label="Pick a date from the calendar" tabindex="-1">
    </span>
  </label>`;

const monthName = (month) =>
  new Date(`${month}-01T00:00`).toLocaleDateString('en-MY', { month: 'long', year: 'numeric' });

const monthPicker = () => `
  <div class="month">
    <button class="ghost" data-action="month" data-step="-1" aria-label="Previous month">‹</button>
    <strong>${esc(monthName(state.month))}</strong>
    <button class="ghost" data-action="month" data-step="1" aria-label="Next month">›</button>
  </div>`;

const ICONS = {
  star: '<path d="m12 3.500 2.600 5.400 5.900.800-4.300 4.100 1 5.800L12 16.800 6.800 19.600l1-5.800L3.500 9.700l5.900-.800Z"/>',
  week: '<rect x="4" y="5.500" width="16" height="14.500" rx="3"/><path d="M4 10h16M8.500 3.500v4M15.500 3.500v4"/>',
};

/** A small "widget" card: title, number still to do, and the first few open tasks. */
const todoWidget = ({ period, title, icon, open, total }) => `
  <a class="widget" href="#todo" data-action="open-period" data-period="${period}">
    <span class="widget-head">
      <svg viewBox="0 0 24 24" aria-hidden="true" class="${icon}">${ICONS[icon]}</svg>
      <strong>${esc(title)}</strong>
      <span class="badge" aria-label="${open.length} to do">${open.length}</span>
    </span>
    ${open.length
      ? `<ul>${open.slice(0, 3).map((t) => `<li>${esc(t.title)}</li>`).join('')}</ul>${open.length > 3 ? `<small>+ ${open.length - 3} more</small>` : ''}`
      : `<p class="widget-empty">${total ? 'All done' : 'Nothing planned'}</p>`}
  </a>`;

const empty = (text) => `<p class="empty">${esc(text)}</p>`;

const txRow = (t, changeable) => `
  <li>
    <div class="grow"><strong>${esc(t.note || t.category)}</strong><small>${esc(t.category)} · ${esc(niceDate(t.date))}</small></div>
    <span class="amount ${t.type}">${t.type === 'income' ? '+' : '−'} ${esc(formatRM(t.amount_cents))}</span>
    ${changeable ? `${editButton(t.id, t.note || t.category)}<button class="icon danger" data-action="delete-tx" data-id="${esc(t.id)}" aria-label="Delete">${TRASH}</button>` : ''}
  </li>`;

const newestFirst = (rows) => [...rows].sort((a, b) => b.date.localeCompare(a.date));

// ---------- screens ----------

const screens = {
  async home() {
    const [tx, items, todos] = await Promise.all([
      store.list('transactions'), store.list('grocery_items'), store.list('todos'),
    ]);
    const widgets = [
      { period: 'day', title: 'Today', icon: 'star' },
      { period: 'week', title: 'This week', icon: 'week' },
    ].map((w) => {
      const start = periodStart(w.period, isoDate());
      const all = todos.filter((t) => t.period === w.period && t.period_start === start);
      return todoWidget({ ...w, open: all.filter((t) => !t.done), total: all.length });
    }).join('');
    const s = monthSummary(tx, state.month);
    const toBuy = items.filter((i) => i.on_list).length;
    return `
      <div class="widgets">${widgets}</div>
      ${monthPicker()}
      <section class="card hero">
        <small>Left this month</small>
        <div class="big ${s.balance < 0 ? 'negative' : ''}">${esc(formatRM(s.balance))}</div>
      </section>
      <div class="tiles">
        <section class="card"><small>Income</small><div class="value">${esc(formatRM(s.income))}</div></section>
        <section class="card"><small>Expenses</small><div class="value">${esc(formatRM(s.expense))}</div></section>
      </div>
      <section class="card">
        <h2>Spending by category</h2>
        ${s.categories.length ? donutChart(s.categories, s.expense, esc) : empty('No spending recorded this month.')}
      </section>
      <section class="card">
        <h2>Last 6 months</h2>
        ${trendChart(monthlyTrend(tx, state.month), esc)}
      </section>
      <a class="card link" href="#groceries">${toBuy} item${toBuy === 1 ? '' : 's'} on the grocery list</a>
      <section class="card">
        <h2>Recent</h2>
        ${s.rows.length ? `<ul class="list">${newestFirst(s.rows).slice(0, 5).map((t) => txRow(t, false)).join('')}</ul>` : empty('Nothing yet.')}
      </section>
      ${store.mode === 'local' ? `
        <section class="card note">
          <p>Trying it out: data is saved on this device only.</p>
          <div class="row">
            <button class="secondary" data-action="reset" data-empty="1">Clear all data</button>
            <button class="secondary" data-action="reset" data-empty="">Restore samples</button>
          </div>
        </section>` : ''}`;
  },

  async money() {
    const tx = await store.list('transactions');
    const s = monthSummary(tx, state.month);
    return `
      <form class="card" data-form="tx">
        <div class="segmented">
          ${['expense', 'income'].map((t) => `<button type="button" data-action="tx-type" data-type="${t}" aria-pressed="${state.txType === t}">${t === 'expense' ? 'Expense' : 'Income'}</button>`).join('')}
        </div>
        <label>Amount (RM)<input name="amount" inputmode="decimal" placeholder="0.00" required></label>
        <label>Category<select name="category" required>${categoryOptions(state.txType)}</select></label>
        <label>Note<input name="note" maxlength="80" placeholder="Optional"></label>
        ${dateField()}
        <button>Add ${state.txType}</button>
      </form>
      ${monthPicker()}
      <section class="card">
        ${s.rows.length ? `<ul class="list">${newestFirst(s.rows).map((t) => (t.id === state.editing && !t.receipt_id ? txEditRow(t) : txRow(t, !t.receipt_id))).join('')}</ul>` : empty('No records this month.')}
        ${s.rows.some((t) => t.receipt_id) ? '<small>Entries from receipts are edited or deleted on the Receipts screen.</small>' : ''}
      </section>`;
  },

  async todo() {
    const period = state.todoPeriod;
    const start = periodStart(period, state.todoAnchor);
    const current = start === periodStart(period, isoDate());
    // Unfinished tasks first; each group keeps the order they were added.
    const tasks = (await store.list('todos'))
      .filter((t) => t.period === period && t.period_start === start)
      .sort((a, b) => Number(a.done) - Number(b.done));
    const done = tasks.filter((t) => t.done).length;
    const name = PERIOD_NAMES[period].toLowerCase();
    return `
      <div class="segmented four">
        ${PERIODS.map((p) => `<button type="button" data-action="todo-period" data-period="${p}" aria-pressed="${p === period}">${PERIOD_NAMES[p]}</button>`).join('')}
      </div>
      <div class="month">
        <button class="ghost" data-action="todo-shift" data-step="-1" aria-label="Previous">‹</button>
        <strong>${esc(periodLabel(period, start))}</strong>
        <button class="ghost" data-action="todo-shift" data-step="1" aria-label="Next">›</button>
      </div>
      ${current ? '' : '<button class="secondary jump" data-action="todo-now">Back to now</button>'}
      <form class="card row" data-form="todo">
        <input class="grow" name="title" maxlength="100" placeholder="Add a ${esc(name)} task" aria-label="Task" required>
        <button>Add</button>
      </form>
      <section class="card">
        ${tasks.length ? `
          <div class="progress" role="img" aria-label="${done} of ${tasks.length} done"><span style="width:${(done / tasks.length) * 100}%"></span></div>
          <small>${done} of ${tasks.length} done</small>
          <ul class="list tasks">${tasks.map((t) => (t.id === state.editing ? todoEditRow(t) : `
            <li>
              <button class="check" role="checkbox" aria-checked="${t.done}" aria-label="${esc(t.title)}" data-action="todo-toggle" data-id="${esc(t.id)}" data-done="${t.done}"></button>
              <span class="grow${t.done ? ' done' : ''}">${esc(t.title)}</span>
              ${editButton(t.id, t.title)}
              <button class="icon danger" data-action="todo-delete" data-id="${esc(t.id)}" aria-label="Delete ${esc(t.title)}">${TRASH}</button>
            </li>`)).join('')}</ul>` : empty(`No ${name} tasks for this period.`)}
      </section>`;
  },

  async groceries() {
    const items = (await store.list('grocery_items')).filter((i) => i.on_list);
    const priced = cartItems(items).length;
    return `
      <section class="card total">
        <small>Total · ${priced} of ${items.length} item${items.length === 1 ? '' : 's'} priced</small>
        <div class="big">${esc(formatRM(cartTotal(items)))}</div>
      </section>
      <form class="card row" data-form="item">
        <input class="grow" name="name" maxlength="60" placeholder="Add an item" aria-label="Item name" required>
        <input class="qty" name="qty" type="number" min="0.1" step="any" value="1" aria-label="Quantity" required>
        <button>Add</button>
      </form>
      <section class="card">
        ${items.length ? `<ul class="list">${items.map((i) => (i.id === state.editing ? itemEditRow(i) : `
          <li>
            <div class="grow"><strong>${esc(i.name)}</strong>
              <small>Qty ${esc(i.qty)}${i.price_cents != null ? ` · ✓ in trolley ${esc(formatRM(i.price_cents))}` : i.last_price_cents != null ? ` · last ${esc(formatRM(i.last_price_cents))}` : ''}</small></div>
            <button class="secondary" data-action="price-item" data-id="${esc(i.id)}">Price</button>
            ${editButton(i.id, i.name)}
            <button class="icon danger" data-action="drop-item" data-id="${esc(i.id)}" aria-label="Remove ${esc(i.name)}">${TRASH}</button>
          </li>`)).join('')}</ul>` : empty('Your list is empty.')}
      </section>`;
  },

  async scan() {
    const items = (await store.list('grocery_items')).filter((i) => i.on_list);
    const cart = cartItems(items);
    const pending = items.filter((i) => i.price_cents == null);
    const current = pending.find((i) => i.id === state.scanItem);
    return `
      <section class="card total">
        <small>Running total · ${cart.length} item${cart.length === 1 ? '' : 's'}</small>
        <div class="big">${esc(formatRM(cartTotal(items)))}</div>
      </section>
      <form class="card" data-form="price">
        <label>Item
          <select name="item">
            <option value="">Something not on the list…</option>
            ${pending.map((i) => `<option value="${esc(i.id)}"${i === current ? ' selected' : ''}>${esc(i.name)}</option>`).join('')}
          </select>
        </label>
        <label data-new-name ${current ? 'hidden' : ''}>Item name<input name="name" maxlength="60" placeholder="What is it?"></label>
        <div class="camera" hidden><video playsinline muted></video><div class="aim"></div></div>
        <div class="row">
          <button type="button" class="secondary grow" data-action="camera">Open camera</button>
          <button type="button" class="grow" data-action="read" hidden>Read price</button>
        </div>
        <small data-hint>Point the box at the price, or type it below.</small>
        <div class="row">
          <label class="grow">Price (RM)<input name="price" inputmode="decimal" placeholder="0.00" required></label>
          <label class="qty">Qty<input name="qty" type="number" min="0.1" step="any" value="${esc(current?.qty ?? 1)}" required></label>
        </div>
        <button>Add to total</button>
      </form>
      <section class="card">
        <h2>In the trolley</h2>
        ${cart.length ? `<ul class="list">${cart.map((i) => (i.id === state.editing ? itemEditRow(i) : `
          <li>
            <div class="grow"><strong>${esc(i.name)}</strong><small>${esc(i.qty)} × ${esc(formatRM(i.price_cents))}</small></div>
            <span class="amount">${esc(formatRM(lineTotal(i.price_cents, i.qty)))}</span>
            ${editButton(i.id, i.name)}
            <button class="icon danger" data-action="unprice" data-id="${esc(i.id)}" aria-label="Take out ${esc(i.name)}">${TRASH}</button>
          </li>`)).join('')}</ul>
          <button data-action="finish">Finish shopping</button>` : empty('Nothing priced yet.')}
      </section>`;
  },

  async receipts() {
    const [receipts, items, tx] = await Promise.all([
      store.list('receipts'), store.list('grocery_items'), store.list('transactions'),
    ]);
    const categoryOf = (r) => tx.find((t) => t.receipt_id === r.id)?.category ?? 'Barang Dapur';
    const cart = state.receiptDraft ? cartItems(items) : [];
    const rows = await Promise.all(
      newestFirst(receipts).map(async (r) => ({ ...r, url: await store.photoURL(r).catch(() => null) })),
    );
    return `
      <form class="card" data-form="receipt">
        <h2>${cart.length ? 'Save this shopping trip' : 'Add a receipt'}</h2>
        <label>Shop<input name="shop" maxlength="60" required></label>
        <label>Total paid (RM)<input name="total" inputmode="decimal" placeholder="0.00" value="${cart.length ? (cartTotal(items) / 100).toFixed(2) : ''}" required></label>
        <label>Category<select name="category">${categoryOptions('expense', 'Barang Dapur')}</select></label>
        ${dateField()}
        <label>Photo of receipt (JPG or PNG)<input name="photo" type="file" accept="${PHOTO_ACCEPT}"></label>
        <small class="error" data-photo-error role="alert" hidden></small>
        <img class="preview" alt="Receipt preview" ${state.photo ? `src="${esc(state.photo)}"` : 'hidden'}>
        <button>Save receipt and record expense</button>
        ${cart.length ? '<button type="button" class="secondary" data-action="cancel-draft">Not from this trolley</button>' : ''}
      </form>
      <section class="card">
        <h2>Saved receipts</h2>
        ${rows.length ? `<ul class="list">${rows.map((r) => (r.id === state.editing ? receiptEditRow(r, categoryOf(r)) : `
          <li class="receipt">
            <details class="grow">
              <summary><strong>${esc(r.shop)}</strong><small>${esc(niceDate(r.date))} · ${esc(formatRM(r.total_cents))}</small></summary>
              ${r.items?.length ? `<ul>${r.items.map((i) => `<li>${esc(i.name)} — ${esc(i.qty)} × ${esc(formatRM(i.price_cents))}</li>`).join('')}</ul>` : ''}
              ${r.url ? `<img src="${esc(r.url)}" alt="Receipt from ${esc(r.shop)}">` : '<small>No photo.</small>'}
            </details>
            ${editButton(r.id, r.shop)}
            <button class="icon danger" data-action="delete-receipt" data-id="${esc(r.id)}" aria-label="Delete receipt">${TRASH}</button>
          </li>`)).join('')}</ul>` : empty('No receipts yet.')}
      </section>`;
  },

  signin: async () => `
    <form class="card" data-form="signin">
      <h2>Family sign in</h2>
      <label>Email<input name="email" type="email" autocomplete="username" required></label>
      <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
      <button>Sign in</button>
    </form>`,
};

// ---------- routing ----------

let renderCount = 0;
async function render() {
  const mine = ++renderCount;
  stopCamera();
  try {
    const signedIn = await store.signedIn();
    let name = location.hash.slice(1) || 'home';
    if (!Object.hasOwn(screens, name) || name === 'signin') name = 'home';
    if (!signedIn) name = 'signin';
    const html = await screens[name]();
    if (mine !== renderCount) return; // a newer render has started
    view.innerHTML = html;
    tabs.hidden = !signedIn;
    document.getElementById('title').textContent =
      { home: 'Home', money: 'Money', groceries: 'Groceries', scan: 'Scanner', receipts: 'Receipts', todo: 'To-do', signin: 'Welcome' }[name];
    document.getElementById('signout').hidden = !(signedIn && store.mode === 'supabase');
    for (const a of tabs.querySelectorAll('a')) {
      a.toggleAttribute('aria-current', a.hash === `#${name}`);
    }
  } catch (err) {
    if (mine !== renderCount) return;
    view.innerHTML = `<section class="card"><p>Could not load: ${esc(err.message)}</p><button data-action="retry">Try again</button></section>`;
  }
}

// ---------- actions ----------

const actions = {
  retry: () => render(),
  edit: (el) => { state.editing = el.dataset.id; return render(); },
  'cancel-edit': () => { state.editing = ''; return render(); },
  'open-period': (el) => { state.todoPeriod = el.dataset.period; state.todoAnchor = isoDate(); },
  'todo-period': (el) => { state.editing = ''; state.todoPeriod = el.dataset.period; return render(); },
  'todo-shift': (el) => {
    state.editing = '';
    state.todoAnchor = shiftPeriod(state.todoPeriod, state.todoAnchor, Number(el.dataset.step));
    return render();
  },
  'todo-now': () => { state.editing = ''; state.todoAnchor = isoDate(); return render(); },
  'todo-toggle': async (el) => {
    await store.update('todos', el.dataset.id, { done: el.dataset.done !== 'true' });
    await render();
  },
  'todo-delete': async (el) => {
    await store.remove('todos', el.dataset.id);
    await render();
  },
  slice: (el) => selectSlice(el),
  bar: (el) => selectMonth(el),
  month: (el) => { state.month = shiftMonth(state.month, Number(el.dataset.step)); return render(); },
  'tx-type': (el) => {
    // Redraw only the parts that change, so a typed amount is not lost.
    state.txType = el.dataset.type;
    const form = el.closest('form');
    for (const b of form.querySelectorAll('[data-type]')) b.setAttribute('aria-pressed', b === el);
    form.category.innerHTML = categoryOptions(state.txType);
    form.querySelector('button:not([type])').textContent = `Add ${state.txType}`;
  },
  'delete-tx': async (el) => {
    if (!confirm('Delete this record?')) return;
    await store.remove('transactions', el.dataset.id);
    await render();
  },
  'price-item': (el) => { state.scanItem = el.dataset.id; location.hash = 'scan'; },
  'drop-item': async (el) => {
    // Kept (off the list) so the last price is remembered next time.
    await store.update('grocery_items', el.dataset.id, { on_list: false, price_cents: null });
    await render();
  },
  unprice: async (el) => {
    await store.update('grocery_items', el.dataset.id, { price_cents: null });
    await render();
  },
  finish: () => { state.receiptDraft = true; location.hash = 'receipts'; },
  'cancel-draft': () => { state.receiptDraft = false; return render(); },
  camera: async (el) => {
    const form = el.closest('form');
    const box = form.querySelector('.camera');
    box.hidden = false;
    try {
      if (!(await startCamera(box.querySelector('video')))) return;
      el.hidden = true;
      form.querySelector('[data-action="read"]').hidden = false;
    } catch (err) {
      box.hidden = true;
      toast(err.name === 'NotAllowedError' ? 'Camera permission was refused. Type the price instead.' : `Camera: ${err.message}`);
    }
  },
  read: async (el) => {
    const form = el.closest('form');
    const hint = form.querySelector('[data-hint]');
    const shot = captureAim(form.querySelector('video'));
    if (!shot) return toast('The camera is still starting.');
    el.disabled = true;
    hint.textContent = 'Reading… the first time takes a little longer.';
    try {
      const result = await readPrice(shot);
      if (!result) {
        hint.textContent = 'No price found. Move closer and try again, or type it.';
        return;
      }
      form.price.value = (result.cents / 100).toFixed(2);
      hint.textContent = result.guessed
        ? '⚠️ The decimal point was not clear. Check the price before adding.'
        : 'Check the price, then tap “Add to total”.';
    } finally {
      el.disabled = false;
    }
  },
  'delete-receipt': async (el) => {
    if (!confirm('Delete this receipt and its expense?')) return;
    const receipt = (await store.list('receipts')).find((r) => r.id === el.dataset.id);
    if (receipt) await store.deleteReceipt(receipt);
    await render();
  },
  reset: async (el) => {
    const clearing = Boolean(el.dataset.empty);
    if (!confirm(clearing ? 'Erase all data on this device?' : 'Replace everything on this device with sample data?')) return;
    await store.reset(clearing);
    await render();
  },
};

/** Add to the list, reusing an earlier item of the same name (keeps its last price). */
async function putOnList(name, qty) {
  const items = await store.list('grocery_items');
  const old = items.find((i) => i.name.toLowerCase() === name.toLowerCase());
  if (!old) {
    return store.insert('grocery_items', { name, qty, on_list: true, price_cents: null, last_price_cents: null });
  }
  const patch = { qty, on_list: true };
  if (!old.on_list) patch.price_cents = null;
  await store.update('grocery_items', old.id, patch);
  return { ...old, ...patch };
}

const forms = {
  async 'edit-tx'(form, data) {
    const amount_cents = toCents(data.amount);
    const date = parseDateInput(data.date);
    if (!date) return toast('Enter the date as dd/MM/yyyy');
    if (!amount_cents) return toast('Enter an amount such as 12.50');
    if (!data.category) return toast('Choose a category');
    await store.update('transactions', form.dataset.id, {
      type: data.type, amount_cents, category: data.category, note: data.note.trim(), date,
    });
    state.editing = '';
    state.month = date.slice(0, 7);
    toast('Saved');
    await render();
  },
  async 'edit-todo'(form, data) {
    const title = data.title.trim();
    const date = parseDateInput(data.date);
    if (!title) return toast('Type the task');
    if (!date) return toast('Enter the date as dd/MM/yyyy');
    await store.update('todos', form.dataset.id, {
      title, period: data.period, period_start: periodStart(data.period, date),
    });
    state.editing = '';
    state.todoPeriod = data.period; // follow the task to where it now is
    state.todoAnchor = date;
    toast('Saved');
    await render();
  },
  async 'edit-item'(form, data) {
    const name = data.name.trim();
    if (!name) return toast('Type the item name');
    const patch = { name, qty: Number(data.qty) };
    if ('price' in data) {
      patch.price_cents = toCents(data.price);
      if (!patch.price_cents) return toast('Enter a price such as 4.90');
    }
    await store.update('grocery_items', form.dataset.id, patch);
    state.editing = '';
    toast('Saved');
    await render();
  },
  async 'edit-receipt'(form, data) {
    const total_cents = toCents(data.total);
    const date = parseDateInput(data.date);
    const shop = data.shop.trim();
    if (!date) return toast('Enter the date as dd/MM/yyyy');
    if (!total_cents) return toast('Enter the total paid');
    if (!shop) return toast('Type the shop name');
    await store.updateReceipt(form.dataset.id, { shop, date, total_cents, category: data.category });
    state.editing = '';
    state.month = date.slice(0, 7);
    toast('Receipt and expense updated');
    await render();
  },
  async tx(form, data) {
    const amount_cents = toCents(data.amount);
    const date = parseDateInput(data.date);
    if (!date) return toast('Enter the date as dd/MM/yyyy');
    if (!amount_cents) return toast('Enter an amount such as 12.50');
    if (!data.category) return toast('Choose a category');
    await store.insert('transactions', {
      type: state.txType, amount_cents, category: data.category,
      note: data.note.trim(), date, receipt_id: null,
    });
    state.month = date.slice(0, 7);
    toast('Saved');
    await render();
  },
  async todo(form, data) {
    const title = data.title.trim();
    if (!title) return toast('Type the task');
    await store.insert('todos', {
      title, period: state.todoPeriod, period_start: periodStart(state.todoPeriod, state.todoAnchor), done: false,
    });
    await render();
    view.querySelector('[data-form="todo"] [name="title"]')?.focus();
  },
  async item(form, data) {
    if (!data.name.trim()) return toast('Type the item name');
    await putOnList(data.name.trim(), Number(data.qty));
    await render();
    view.querySelector('[data-form="item"] [name="name"]')?.focus();
  },
  async price(form, data) {
    const price_cents = toCents(data.price);
    if (!price_cents) return toast('Enter a price such as 4.90');
    let id = data.item;
    if (!id) {
      if (!data.name.trim()) return toast('Type the item name');
      id = (await putOnList(data.name.trim(), Number(data.qty))).id;
    }
    await store.update('grocery_items', id, { price_cents, qty: Number(data.qty) });
    state.scanItem = '';
    await render();
  },
  async receipt(form, data) {
    const total_cents = toCents(data.total);
    const date = parseDateInput(data.date);
    if (!date) return toast('Enter the date as dd/MM/yyyy');
    if (!total_cents) return toast('Enter the total paid');
    if (!data.shop.trim()) return toast('Type the shop name');
    const cart = state.receiptDraft ? cartItems(await store.list('grocery_items')) : [];
    await store.checkout({
      shop: data.shop.trim(), date, total_cents, category: data.category,
      items: cart.map(({ name, qty, price_cents }) => ({ name, qty, price_cents })),
      item_ids: cart.map((i) => i.id),
      photo: state.photo,
    });
    state.photo = null;
    state.receiptDraft = false;
    state.month = date.slice(0, 7);
    toast('Receipt saved and expense recorded');
    await render();
  },
  async signin(form, data) {
    await store.signIn(data.email, data.password);
    if (!(await store.isFamily())) {
      await store.signOut();
      return toast('This account is not on the family list.');
    }
    await render();
  },
};

/** Shrink a phone photo so it uploads quickly and fits the free storage. */
async function shrinkPhoto(file) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.7);
}

// ---------- events ----------

const report = (err) => toast(err.message || 'Something went wrong');

view.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (el) Promise.resolve(actions[el.dataset.action](el)).catch(report);
});

// The chart columns are SVG, so give them keyboard activation ourselves.
view.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.month-col')) {
    e.preventDefault();
    selectMonth(e.target);
  }
});

view.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  if (form.dataset.busy) return; // ignore double taps
  form.dataset.busy = '1';
  try {
    await forms[form.dataset.form](form, Object.fromEntries(new FormData(form)));
  } catch (err) {
    report(err);
  } finally {
    delete form.dataset.busy;
  }
});

view.addEventListener('input', (e) => {
  if (e.target.matches?.('[data-date]')) e.target.value = autoSlash(e.target.value);
});

view.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.name === 'type') {
    el.form.category.innerHTML = categoryOptions(el.value);
    return;
  }
  if (el.classList.contains('datepick')) {
    if (el.value) el.closest('.datefield').querySelector('[data-date]').value = formatDate(el.value);
    return;
  }
  if (el.name === 'item' && el.tagName === 'SELECT') {
    state.scanItem = el.value;
    el.form.querySelector('[data-new-name]').hidden = Boolean(el.value);
    const items = await store.list('grocery_items');
    el.form.qty.value = items.find((i) => i.id === el.value)?.qty ?? 1;
  }
  if (el.name === 'photo') {
    const preview = el.form.querySelector('.preview');
    const error = el.form.querySelector('[data-photo-error]');
    const file = el.files[0];
    let problem = '';
    state.photo = null;
    if (file && !isPhotoFile(file)) {
      problem = 'Only photos can be attached (JPG, PNG, WebP or HEIC). PDF and other files are not accepted.';
    } else if (file) {
      try {
        state.photo = await shrinkPhoto(file);
      } catch {
        problem = 'That photo could not be opened. Try a JPG or PNG.';
      }
    }
    if (problem) el.value = '';
    error.textContent = problem;
    error.hidden = !problem;
    preview.hidden = !state.photo;
    if (state.photo) preview.src = state.photo;
  }
});

document.getElementById('signout').addEventListener('click', () => store.signOut().then(render).catch(report));
window.addEventListener('hashchange', () => {
  if (location.hash !== '#receipts') state.photo = null;
  state.editing = '';
  window.scrollTo(0, 0);
  render();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCamera();
  // Refresh to pick up other family members' changes, unless someone is mid-typing.
  else if (!state.editing && !view.querySelector('input:focus, select:focus') && ['', '#home', '#groceries', '#todo'].includes(location.hash)) render();
  else if (location.hash === '#scan') {
    const box = view.querySelector('.camera');
    if (box) {
      box.hidden = true;
      view.querySelector('[data-action="camera"]').hidden = false;
      view.querySelector('[data-action="read"]').hidden = true;
    }
  }
});

createStore()
  .then((s) => { store = s; return render(); })
  .catch((err) => { view.innerHTML = `<section class="card">Could not start: ${esc(err.message)}</section>`; });
