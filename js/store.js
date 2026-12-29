// One interface, two back ends: this device (sample data) or Supabase (shared).
import { SUPABASE_URL, SUPABASE_KEY } from './config.js?v=11';
import { isoDate, periodStart } from './logic.js?v=11';

const KEY = 'family-app-v1';
const TABLES = ['transactions', 'grocery_items', 'receipts', 'todos'];

export async function createStore() {
  return SUPABASE_URL && SUPABASE_KEY ? supabaseStore() : localStore();
}

// ---------- This device ----------

function sampleData() {
  const day = (n) => {
    const d = new Date();
    d.setDate(Math.max(1, d.getDate() - n));
    return isoDate(d);
  };
  const tx = (type, amount_cents, category, note, date) => ({
    id: crypto.randomUUID(), type, amount_cents, category, note, date, receipt_id: null,
  });
  const item = (name, qty, last_price_cents) => ({
    id: crypto.randomUUID(), name, qty, on_list: true, price_cents: null, last_price_cents,
  });
  return {
    transactions: [
      tx('income', 450000, 'Salary', 'Monthly salary', day(12)),
      tx('expense', 18500, 'Bil Api', 'Electricity', day(8)),
      tx('expense', 12000, 'Kereta', 'Petrol', day(5)),
      tx('expense', 8640, 'Barang Dapur', 'Market', day(2)),
    ],
    grocery_items: [item('Rice 5kg', 1, 2690), item('Eggs (30)', 1, 1350), item('Milk 1L', 2, 750)],
    receipts: [],
    todos: [
      ['day', 'Pay the electricity bill'], ['day', 'Buy school books'],
      ['week', 'Clean the house'], ['month', 'Renew car insurance'], ['year', 'Renew road tax'],
    ].map(([period, title]) => ({
      id: crypto.randomUUID(), title, period, period_start: periodStart(period, isoDate()), done: false,
    })),
  };
}

function localStore() {
  const read = () => {
    const saved = localStorage.getItem(KEY);
    if (saved) return JSON.parse(saved);
    const data = sampleData();
    write(data);
    return data;
  };
  const write = (data) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch {
      throw new Error('This device is out of storage. Delete some receipt photos.');
    }
  };
  const change = (fn) => {
    const data = read();
    const result = fn(data);
    write(data);
    return result;
  };

  return {
    mode: 'local',
    signedIn: async () => true,
    list: async (table) => read()[table] ?? [],
    insert: async (table, row) =>
      change((d) => {
        const saved = { id: crypto.randomUUID(), ...row };
        (d[table] ??= []).push(saved);
        return saved;
      }),
    update: async (table, id, patch) =>
      change((d) => Object.assign(d[table].find((r) => r.id === id) ?? {}, patch)),
    remove: async (table, id) =>
      change((d) => {
        d[table] = d[table].filter((r) => r.id !== id);
      }),
    checkout: async ({ shop, date, total_cents, category, items, item_ids, photo }) =>
      change((d) => {
        const inCart = d.grocery_items.filter((i) => item_ids.includes(i.id) && i.price_cents != null);
        if (inCart.length !== item_ids.length) throw new Error('The trolley changed. Please check it again.');
        const id = crypto.randomUUID();
        d.receipts.push({ id, shop, date, total_cents, items, photo_path: photo });
        d.transactions.push({
          id: crypto.randomUUID(), type: 'expense', amount_cents: total_cents,
          category, note: shop, date, receipt_id: id,
        });
        for (const i of inCart) {
          Object.assign(i, { on_list: false, last_price_cents: i.price_cents, price_cents: null });
        }
      }),
    updateReceipt: async (id, { shop, date, total_cents, category }) =>
      change((d) => {
        Object.assign(d.receipts.find((r) => r.id === id) ?? {}, { shop, date, total_cents });
        const expense = d.transactions.find((t) => t.receipt_id === id);
        if (expense) Object.assign(expense, { note: shop, date, amount_cents: total_cents, category });
      }),
    photoURL: async (receipt) => receipt.photo_path,
    deleteReceipt: async (receipt) =>
      change((d) => {
        d.receipts = d.receipts.filter((r) => r.id !== receipt.id);
        d.transactions = d.transactions.filter((t) => t.receipt_id !== receipt.id);
      }),
    reset: async (empty) =>
      write(empty ? Object.fromEntries(TABLES.map((t) => [t, []])) : sampleData()),
  };
}

// ---------- Supabase ----------

async function supabaseStore() {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  const db = createClient(SUPABASE_URL, SUPABASE_KEY);
  const unwrap = ({ data, error }) => {
    if (error) throw new Error(error.message);
    return data;
  };
  const bucket = () => db.storage.from('receipts');

  return {
    mode: 'supabase',
    signedIn: async () => Boolean(unwrap(await db.auth.getSession()).session),
    signIn: async (email, password) => unwrap(await db.auth.signInWithPassword({ email, password })),
    signOut: async () => unwrap(await db.auth.signOut()),
    isFamily: async () => unwrap(await db.rpc('is_family')),
    async list(table) {
      // The API returns at most 1000 rows per request, so read in pages.
      const rows = [];
      for (let from = 0; ; from += 1000) {
        const page = unwrap(
          await db.from(table).select('*').order('created_at').order('id').range(from, from + 999),
        );
        rows.push(...page);
        if (page.length < 1000) return rows;
      }
    },
    insert: async (table, row) => unwrap(await db.from(table).insert(row).select().single()),
    update: async (table, id, patch) => unwrap(await db.from(table).update(patch).eq('id', id)),
    remove: async (table, id) => unwrap(await db.from(table).delete().eq('id', id)),
    async checkout({ shop, date, total_cents, category, items, item_ids, photo }) {
      let path = null;
      if (photo) {
        path = `${crypto.randomUUID()}.jpg`;
        const blob = await (await fetch(photo)).blob();
        unwrap(await bucket().upload(path, blob, { contentType: 'image/jpeg' }));
      }
      try {
        unwrap(
          await db.rpc('checkout', {
            p_shop: shop, p_date: date, p_total_cents: total_cents, p_category: category,
            p_items: items, p_item_ids: item_ids, p_photo_path: path,
          }),
        );
      } catch (err) {
        if (path) await bucket().remove([path]);
        throw err;
      }
    },
    async updateReceipt(id, { shop, date, total_cents, category }) {
      // Two writes; if the second fails, saving again puts both right.
      unwrap(await db.from('receipts').update({ shop, date, total_cents }).eq('id', id));
      unwrap(
        await db.from('transactions')
          .update({ note: shop, date, amount_cents: total_cents, category })
          .eq('receipt_id', id),
      );
    },
    async photoURL(receipt) {
      if (!receipt.photo_path) return null;
      return unwrap(await bucket().createSignedUrl(receipt.photo_path, 3600)).signedUrl;
    },
    async deleteReceipt(receipt) {
      // The linked expense is removed by the database (on delete cascade).
      unwrap(await db.from('receipts').delete().eq('id', receipt.id));
      if (receipt.photo_path) await bucket().remove([receipt.photo_path]);
    },
  };
}
