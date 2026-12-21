// Small hand-drawn SVG charts for the dashboard (no library needed).
import { EXPENSE_GROUPS, formatRM } from './logic.js?v=10';

// Each heading keeps its own colour every month (.s1–.s10 in styles.css).
const slot = (name) => {
  const i = EXPENSE_GROUPS.findIndex(([group]) => group === name);
  return (i < 0 ? EXPENSE_GROUPS.length - 1 : i) + 1;
};

/** `categories` is monthSummary().categories; `esc` escapes text for HTML. */
export function donutChart(categories, total, esc) {
  const rows = [...categories].sort((a, b) => slot(a[0]) - slot(b[0]));
  const gap = rows.length > 1 ? 0.8 : 0;
  let start = 0;
  const slices = [];
  const legend = [];
  for (const [name, cents] of rows) {
    const share = (cents / total) * 100;
    const percent = share < 1 ? '<1%' : `${Math.round(share)}%`;
    const data = `data-action="slice" data-name="${esc(name)}" data-value="${esc(formatRM(cents))}" data-percent="${esc(percent)}"`;
    const length = Math.max(share - gap, 0.4);
    slices.push(`<circle class="slice s${slot(name)}" ${data} cx="60" cy="60" r="46" pathLength="100"
      stroke-dasharray="${length} ${100 - length}" stroke-dashoffset="${-start}"><title>${esc(name)}: ${esc(formatRM(cents))}</title></circle>`);
    legend.push(`<li><button type="button" class="legend-row" ${data} aria-pressed="false">
      <span class="dot s${slot(name)}"></span><span class="grow">${esc(name)}</span>
      <span class="amount">${esc(formatRM(cents))}</span><small>${esc(percent)}</small></button></li>`);
    start += share;
  }
  return `
    <div class="donut" data-total="${esc(formatRM(total))}">
      <svg viewBox="0 0 120 120" role="img" aria-label="Spending by category"><g transform="rotate(-90 60 60)">${slices.join('')}</g></svg>
      <div class="donut-centre" aria-live="polite"><small>Spent</small><strong>${esc(formatRM(total))}</strong></div>
    </div>
    <ul class="legend">${legend.join('')}</ul>`;
}

/** Highlight one category (or none, if it was already selected). */
export function selectSlice(el) {
  const card = el.closest('.card');
  const name = el.dataset.name;
  const clear = card.dataset.selected === name;
  card.dataset.selected = clear ? '' : name;
  for (const part of card.querySelectorAll('[data-action="slice"]')) {
    const on = !clear && part.dataset.name === name;
    part.classList.toggle('dim', !clear && !on);
    if (part.tagName === 'BUTTON') part.setAttribute('aria-pressed', on);
  }
  const centre = card.querySelector('.donut-centre');
  centre.querySelector('small').textContent = clear ? 'Spent' : `${name} · ${el.dataset.percent}`;
  centre.querySelector('strong').textContent = clear ? card.querySelector('.donut').dataset.total : el.dataset.value;
}

const shortMonth = (month) => new Date(`${month}-01T00:00`).toLocaleDateString('en-MY', { month: 'short' });

/** A round number at or above the largest value, so the gridlines read cleanly. */
function niceMax(cents) {
  if (cents <= 0) return 10000;
  const power = 10 ** Math.floor(Math.log10(cents));
  return [1, 2, 4, 5, 10].map((m) => m * power).find((v) => v >= cents);
}

const axisLabel = (cents) => {
  const rm = cents / 100;
  return rm >= 1000 ? `${rm / 1000}k` : `${rm}`;
};

/** Income and expenses side by side for each month of `trend`. */
export function trendChart(trend, esc) {
  const max = niceMax(Math.max(...trend.flatMap((m) => [m.income, m.expense])));
  const top = 10;
  const height = 120;
  const base = top + height;
  const left = 34;
  const group = (320 - left) / trend.length;
  const width = 14;

  // Rounded top, square bottom sitting on the baseline.
  const column = (x, cents, kind) => {
    if (!cents) return '';
    const h = Math.max((cents / max) * height, 2);
    const r = Math.min(4, h);
    return `<path class="col ${kind}" d="M${x} ${base}V${base - h + r}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}V${base}Z"/>`;
  };

  const grid = [0, 0.5, 1].map((f) => {
    const y = base - f * height;
    return `<line class="grid" x1="${left}" x2="320" y1="${y}" y2="${y}"/><text x="${left - 6}" y="${y + 3}" text-anchor="end">${axisLabel(max * f)}</text>`;
  }).join('');

  const months = trend.map((m, i) => {
    const centre = left + group * i + group / 2;
    const text = `${shortMonth(m.month)}: income ${formatRM(m.income)}, expenses ${formatRM(m.expense)}`;
    return `<g class="month-col" data-action="bar" data-text="${esc(text)}" tabindex="0" role="button" aria-label="${esc(text)}">
      <rect class="hit" x="${left + group * i}" y="0" width="${group}" height="${base + 20}" rx="8"/>
      ${column(centre - width - 1, m.income, 'income')}${column(centre + 1, m.expense, 'expense')}
      <text x="${centre}" y="${base + 14}" text-anchor="middle">${esc(shortMonth(m.month))}</text>
      <title>${esc(text)}</title></g>`;
  }).join('');

  return `
    <div class="key"><span><span class="dot income"></span>Income</span><span><span class="dot expense"></span>Expenses</span><small>RM</small></div>
    <svg class="trend" viewBox="0 0 320 150" role="group" aria-label="Income and expenses by month">${grid}${months}</svg>
    <small class="readout" aria-live="polite">Tap a month to see the amounts.</small>
    <details><summary>Show as table</summary>
      <table><thead><tr><th>Month</th><th>Income</th><th>Expenses</th></tr></thead>
      <tbody>${trend.map((m) => `<tr><td>${esc(shortMonth(m.month))}</td><td>${esc(formatRM(m.income))}</td><td>${esc(formatRM(m.expense))}</td></tr>`).join('')}</tbody></table>
    </details>`;
}

export function selectMonth(el) {
  const card = el.closest('.card');
  for (const g of card.querySelectorAll('.month-col')) g.classList.toggle('on', g === el);
  card.querySelector('.readout').textContent = el.dataset.text;
}
