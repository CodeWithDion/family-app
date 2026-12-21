import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toCents, formatRM, parsePrice, cartTotal, monthSummary, shiftMonth, monthlyTrend, periodStart, shiftPeriod, periodLabel, formatDate, autoSlash, parseDateInput, groupOf, CATEGORIES, isPhotoFile } from '../js/logic.js';

test('typed amounts become sen', () => {
  assert.equal(toCents('12.90'), 1290);
  assert.equal(toCents('RM 1,234.50'), 123450);
  assert.equal(toCents('12,9'), 1290);
  assert.equal(toCents('0.1'), 10);
  for (const bad of ['', '0', '-5', 'abc', '1.234', '1.2.3']) assert.equal(toCents(bad), null, bad);
});

test('camera text becomes a price', () => {
  assert.deepEqual(parsePrice('RM 12.90'), { cents: 1290, guessed: false });
  assert.deepEqual(parsePrice('RM4 . 50\n'), { cents: 450, guessed: false });
  assert.deepEqual(parsePrice('12 90'), { cents: 1290, guessed: true });
  assert.deepEqual(parsePrice('1290'), { cents: 1290, guessed: true });
  assert.deepEqual(parsePrice('RM 7'), { cents: 700, guessed: true });
  assert.equal(parsePrice('RM'), null);
  assert.equal(parsePrice('0.00'), null);
});

test('running total counts only priced items still on the list', () => {
  const items = [
    { on_list: true, price_cents: 750, qty: 2 },
    { on_list: true, price_cents: 333, qty: 1.5 },
    { on_list: true, price_cents: null, qty: 4 },
    { on_list: false, price_cents: 100, qty: 1 },
  ];
  assert.equal(cartTotal(items), 1500 + 500);
});

test('month summary', () => {
  const s = monthSummary(
    [
      { type: 'income', amount_cents: 1000, category: 'Salary', date: '2026-12-01' },
      { type: 'expense', amount_cents: 300, category: 'Bills', date: '2026-12-02' },
      { type: 'expense', amount_cents: 500, category: 'Groceries', date: '2026-12-03' },
      { type: 'expense', amount_cents: 999, category: 'Bills', date: '2026-11-30' },
    ],
    '2026-12',
  );
  assert.equal(s.balance, 200);
  assert.deepEqual(s.categories, [['Dapur', 500], ['Bil & Utiliti', 300]]);
});

test('months and money formatting', () => {
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(formatRM(-123450), '-RM 1,234.50');
});

test('six month trend ends at the chosen month', () => {
  const trend = monthlyTrend([{ type: 'income', amount_cents: 100, category: 'Other', date: '2025-12-31' }], '2026-02');
  assert.deepEqual(trend.map((m) => m.month), ['2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02']);
  assert.equal(trend[3].income, 100);
});

test('to-do periods', () => {
  // 17 Dec 2026 is a Thursday.
  assert.equal(periodStart('day', '2026-12-17'), '2026-12-17');
  assert.equal(periodStart('week', '2026-12-17'), '2026-12-14');
  assert.equal(periodStart('week', '2026-12-20'), '2026-12-14');
  assert.equal(periodStart('week', '2026-12-21'), '2026-12-21');
  assert.equal(periodStart('month', '2026-12-17'), '2026-12-01');
  assert.equal(periodStart('year', '2026-12-17'), '2026-01-01');
  assert.equal(shiftPeriod('day', '2026-12-31', 1), '2027-01-01');
  assert.equal(shiftPeriod('week', '2026-12-17', 1), '2026-12-21');
  assert.equal(shiftPeriod('week', '2026-01-01', -1), '2025-12-22');
  assert.equal(shiftPeriod('month', '2026-01-31', -1), '2025-12-01');
  assert.equal(shiftPeriod('month', '2026-12-17', 1), '2027-01-01');
  assert.equal(shiftPeriod('year', '2026-12-17', -1), '2025-01-01');
  assert.equal(periodLabel('month', '2026-12-17'), 'December 2026');
  assert.equal(periodLabel('year', '2026-12-17'), '2026');
  assert.equal(periodLabel('week', '2026-12-17'), '14/12/2026 – 20/12/2026');
  assert.equal(periodLabel('day', '2026-12-17'), 'Thu, 17/12/2026');
});

test('dates are dd/MM/yyyy', () => {
  assert.equal(formatDate('2026-12-07'), '07/12/2026');
  assert.equal(formatDate(''), '');
  assert.equal(autoSlash('1712'), '17/12');
  assert.equal(autoSlash('17122026999'), '17/12/2026');
  assert.equal(autoSlash('17/12/20'), '17/12/20');
  assert.equal(parseDateInput('17/12/2026'), '2026-12-17');
  assert.equal(parseDateInput('7/1/2026'), '2026-01-07');
  assert.equal(parseDateInput('29/02/2028'), '2028-02-29');
  for (const bad of ['', '31/02/2026', '29/02/2027', '12/17/2026', '17-12-2026', '17/12/26', '00/01/2026']) {
    assert.equal(parseDateInput(bad), null, bad);
  }
});

test('expense items roll up into their headings', () => {
  assert.equal(groupOf('Bil Unifi'), 'Bil & Utiliti');
  assert.equal(groupOf('Internet Bil'), 'Bil & Utiliti');
  assert.equal(groupOf('Nafkah Isteri'), 'Keluarga');
  assert.equal(groupOf('Groceries'), 'Dapur'); // saved before the change
  assert.equal(groupOf('School'), 'Lain-lain');
  assert.equal(new Set(CATEGORIES.expense).size, CATEGORIES.expense.length);
  assert.equal(CATEGORIES.expense.length, 19); // the family's 18 items plus Other
});

test('only photos can be attached to a receipt', () => {
  assert.ok(isPhotoFile({ name: 'a.jpg', type: 'image/jpeg' }));
  assert.ok(isPhotoFile({ name: 'IMG_1.HEIC', type: '' }));
  assert.ok(!isPhotoFile({ name: 'bill.pdf', type: 'application/pdf' }));
  assert.ok(!isPhotoFile({ name: 'fake.jpg', type: 'application/pdf' }));
  assert.ok(!isPhotoFile({ name: 'drawing.svg', type: 'image/svg+xml' }));
  assert.ok(!isPhotoFile({ name: 'notes', type: '' }));
});
