// Pure functions: no DOM, no network. Money is always whole sen (integer).

export const CATEGORIES = {
  expense: ['Groceries', 'Bills', 'Transport', 'School', 'Health', 'Eating out', 'Other'],
  income: ['Salary', 'Allowance', 'Business', 'Other'],
};

/** "12.90", "RM 1,234.50" or "12,90" -> sen. Returns null if it is not a positive amount. */
export function toCents(input) {
  let s = String(input ?? '').replace(/rm|\s/gi, '');
  if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');
  else s = s.replace(/,(?=\d{3}(\D|$))/g, '');
  if (!/^(\d+(\.\d{1,2})?|\.\d{1,2})$/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return cents > 0 && cents <= 100_000_000 ? cents : null;
}

export function formatRM(cents) {
  const sign = cents < 0 ? '-' : '';
  const value = (Math.abs(cents) / 100).toLocaleString('en-MY', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}RM ${value}`;
}

/**
 * Pick the price out of camera (OCR) text.
 * `guessed` is true when the decimal point was not read, so the user should look twice.
 */
export function parsePrice(text) {
  const s = String(text ?? '').replace(/(\d)\s*([.,])\s*(?=\d{2}(?!\d))/g, '$1$2');

  const exact = s.match(/(?<![\d.,])\d{1,4}[.,]\d{2}(?!\d)/);
  if (exact) return found(toCents(exact[0].replace(',', '.')), false);

  // Price labels often print the sen small and apart: "12 90".
  const split = s.match(/(?<!\d)(\d{1,3})[ \t]+(\d{2})(?!\d)/);
  if (split) return found(toCents(`${split[1]}.${split[2]}`), true);

  const run = s.match(/(?<!\d)\d{3,5}(?!\d)/);
  if (run) return found(Number(run[0]), true);

  const whole = s.match(/(?<!\d)\d{1,2}(?!\d)/);
  if (whole) return found(Number(whole[0]) * 100, true);

  return null;
}

function found(cents, guessed) {
  return cents > 0 ? { cents, guessed } : null;
}

export function lineTotal(priceCents, qty) {
  return Math.round(priceCents * Number(qty));
}

/** Items on the list that already have a price are "in the trolley". */
export function cartItems(items) {
  return items.filter((i) => i.on_list && i.price_cents != null);
}

export function cartTotal(items) {
  return cartItems(items).reduce((sum, i) => sum + lineTotal(i.price_cents, i.qty), 0);
}

/** Local calendar date as YYYY-MM-DD (toISOString would give the UTC day). */
export function isoDate(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function shiftMonth(month, step) {
  const [y, m] = month.split('-').map(Number);
  return isoDate(new Date(y, m - 1 + step, 1)).slice(0, 7);
}

/** Totals for the `count` months ending at `month`, oldest first. */
export function monthlyTrend(transactions, month, count = 6) {
  return Array.from({ length: count }, (_, i) => {
    const m = shiftMonth(month, i - count + 1);
    const { income, expense } = monthSummary(transactions, m);
    return { month: m, income, expense };
  });
}

export function monthSummary(transactions, month) {
  const rows = transactions.filter((t) => t.date.startsWith(month));
  let income = 0;
  let expense = 0;
  const byCategory = new Map();
  for (const t of rows) {
    if (t.type === 'income') income += t.amount_cents;
    else {
      expense += t.amount_cents;
      byCategory.set(t.category, (byCategory.get(t.category) ?? 0) + t.amount_cents);
    }
  }
  return {
    rows,
    income,
    expense,
    balance: income - expense,
    categories: [...byCategory].sort((a, b) => b[1] - a[1]),
  };
}
