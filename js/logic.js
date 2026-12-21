// Pure functions: no DOM, no network. Money is always whole sen (integer).

/** The family's expense items under their headings. Edit this list to change the dropdown. */
export const EXPENSE_GROUPS = [
  ['Rumah', ['Sewa Rumah']],
  ['Bil & Utiliti', ['Bil Api', 'Bil Air', 'Bil Unifi', 'Internet Bil']],
  ['Pengangkutan', ['Kereta', 'TNG', 'Office Parking']],
  ['Hutang & Pinjaman', ['JPA', 'Credit Card', 'SPayLater']],
  ['Keluarga', ['Nafkah Isteri']],
  ['Perlindungan', ['Medical Card Isteri', 'Hibah']],
  ['Dapur', ['Barang Dapur']],
  ['Simpanan', ['Saving', 'Saving Anak']],
  ['Langganan', ['Claude AI']],
  ['Lain-lain', ['Other']],
];

export const CATEGORIES = {
  expense: EXPENSE_GROUPS.flatMap(([, items]) => items),
  income: ['Salary', 'Allowance', 'Business', 'Other'],
};

// Records saved before the family list was added.
const OLD_CATEGORIES = { Groceries: 'Dapur', Bills: 'Bil & Utiliti', Transport: 'Pengangkutan' };

/** The heading an expense category belongs to. */
export function groupOf(category) {
  const group = EXPENSE_GROUPS.find(([, items]) => items.includes(category));
  return group ? group[0] : OLD_CATEGORIES[category] ?? 'Lain-lain';
}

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

/** "2026-12-17" -> "17/12/2026" (how every date is shown). */
export function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** What the user types while entering a date: digits only, slashes added for them. */
export function autoSlash(text) {
  const d = String(text).replace(/\D/g, '').slice(0, 8);
  return d.slice(0, 2) + (d.length > 2 ? `/${d.slice(2, 4)}` : '') + (d.length > 4 ? `/${d.slice(4)}` : '');
}

/** "17/12/2026" or "7/1/2026" -> "2026-12-17"; null unless it is a real date. */
export function parseDateInput(text) {
  const m = String(text).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const [day, month, year] = m.slice(1).map(Number);
  const date = new Date(year, month - 1, day);
  const real = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  return real && year >= 1900 && year <= 2100 ? isoDate(date) : null;
}

export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif';

/** True for the picture types a receipt may have. Some phones leave `type` empty, so fall back to the name. */
export function isPhotoFile({ name = '', type = '' }) {
  if (type) return /^image\/(jpeg|png|webp|heic|heif)$/i.test(type);
  return /\.(jpe?g|png|webp|heic|heif)$/i.test(name);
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

export const PERIODS = ['day', 'week', 'month', 'year'];
export const PERIOD_NAMES = { day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' };

const parseDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** First day of the day / week (Monday) / month / year that contains `iso`. */
export function periodStart(period, iso) {
  const d = parseDate(iso);
  if (period === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  if (period === 'month') d.setDate(1);
  if (period === 'year') d.setMonth(0, 1);
  return isoDate(d);
}

/** Start of the period `step` periods after (or before, if negative) the one containing `iso`. */
export function shiftPeriod(period, iso, step) {
  const d = parseDate(periodStart(period, iso));
  if (period === 'day') d.setDate(d.getDate() + step);
  else if (period === 'week') d.setDate(d.getDate() + 7 * step);
  else if (period === 'month') d.setMonth(d.getMonth() + step);
  else d.setFullYear(d.getFullYear() + step);
  return isoDate(d);
}

export function periodLabel(period, iso) {
  const start = parseDate(periodStart(period, iso));
  const show = (d, options) => d.toLocaleDateString('en-MY', options);
  if (period === 'day') return `${show(start, { weekday: 'short' })}, ${formatDate(isoDate(start))}`;
  if (period === 'week') {
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    return `${formatDate(isoDate(start))} – ${formatDate(isoDate(end))}`;
  }
  if (period === 'month') return show(start, { month: 'long', year: 'numeric' });
  return String(start.getFullYear());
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
      const group = groupOf(t.category);
      byCategory.set(group, (byCategory.get(group) ?? 0) + t.amount_cents);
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
