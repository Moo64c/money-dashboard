import test from 'node:test';
import assert from 'node:assert/strict';
import { findAccounts } from '../public/js/accounts.js';
import { linkCards } from '../public/js/cards.js';
import { demoSheet } from '../public/js/demo.js';
import { enrich, txKey } from '../public/js/enrich.js';
import { CATEGORIES } from '../public/js/lexicon.js';
import { isEarned, isSpent, reconcile } from '../public/js/reconcile.js';
import { fullMonths, reviewMonth } from '../public/js/review.js';
import { detectLayout, extract } from '../public/js/table.js';

// All names and amounts are invented.
const at = (m, d = 1, y = 2025) => Date.UTC(y, m, d);
const groupOf = id => CATEGORIES[id].group;
const near = (a, b, by = 0.0005) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const accountsOf = (rows, choices) => findAccounts(enrich(rows.map(([t, amount, desc]) => ({ t, amount, desc, details: '', memo: '', ref: '', file: 'f', account: '' }))).tx, { choices, groupOf, start: at(0), keyOf: txKey }).accounts;

const sheet = demoSheet(), demo = enrich(extract(sheet, detectLayout(sheet), 'demo').tx).tx;
const start = Math.min(...demo.map(x => x.t)), end = Math.max(...demo.map(x => x.t));
const oldest = list => [...list].sort((a, b) => a.t - b.t || b.id - a.id); // the sheet lists the newest first
const check = (list, over = {}) => reconcile({ tx: list, banks: [{ rows: oldest(list.filter(x => !x.isCard)) }], accounts: findAccounts(list, { groupOf, start }).accounts, statements: [], from: start, to: end, ...over });

test('on the made-up data every total agrees with the bank, for the whole and for any part', () => {
  for (const [from, to] of [[start, end], [at(3, 1, 2025), at(8, 30, 2025)], [at(1, 11, 2026), at(1, 12, 2026)]]) {
    const r = check(demo, { from, to });
    near(r.off, 0, 0.01); near(r.cards, 0, 0.01); near(r.kept, r.bank + r.aside, 0.01);
    assert.deepEqual([r.gaps.length, r.stray.length], [0, 0]);
  }
});

test('a missing row is found, with its day and amount', () => {
  const lost = demo.find(x => x.abs === 874.2), r = check(demo.filter(x => x !== lost));
  near(r.off, -874.2, 0.01);
  assert.equal(r.gaps.length, 1); near(r.gaps[0].amount, -874.2, 0.01);
  assert.ok(r.gaps[0].t >= lost.t && r.gaps[0].t - lost.t < 7 * 864e5);
});

test('card purchases not charged yet, and a statement counted twice, are told apart', () => {
  const bank = [[at(0, 5), 1000, 'משכורת', 6000], [at(1, 10), -300, 'חיוב ויזה 1234', 5700], [at(2, 20), -100, 'שופרסל', 5600]].map(([t, amount, desc, balance]) => ({ t, amount, desc, balance, details: '', memo: '', ref: '', file: 'b', account: '' }));
  const tx = enrich(bank).tx, buy = (id, t, abs) => ({ ...tx[2], id, t, abs, amount: -abs, isCard: true, balance: null, account: '1234' });
  const bill = tx[1]; bill.cat = 'cards'; bill.listed = true;
  const paid = buy(10, at(1, 2), 300), later = buy(11, at(2, 12), 80), twice = buy(12, at(2, 1), 55), all = [...tx, paid, later, twice];
  const r = reconcile({ tx: all, banks: [{ rows: tx }], accounts: [], statements: [{ state: 'missing', rows: [twice] }], from: at(0), to: at(3) });
  assert.deepEqual([r.income, r.spent, r.bank, r.doubled, r.off], [1000, 535, 600, 55, 0]);
  near(r.kept, r.bank - r.off + r.aside - r.cards - r.doubled, 0.001); near(r.cards, 80, 0.001);
});

test('a split card bill keeps the key its choices are saved under', () => {
  const raw = [{ t: at(1, 10), amount: -500, desc: 'חיוב ויזה 1234', details: '', memo: '', ref: '', file: 'b', account: '' }, { t: at(1, 2), amount: -300, desc: 'שופרסל', details: '', memo: '', ref: '', file: 'c', account: '1234', isCard: true, cardName: 'Visa 1234', charge: { from: at(1, 10), to: at(1, 10) } }];
  const { tx } = enrich(raw), key = txKey(tx[0]); tx[0].cat = 'cards';
  linkCards(tx, { [linkCards(enrich(raw).tx).statements[0].key]: key });
  assert.deepEqual([tx[0].listed, tx[0].amount, txKey(tx[0])], [true, -300, key]);
});

test('the yearly return: closed deposits and bills, growth between balances, and nothing when nothing says', () => {
  const [deposit] = accountsOf([[at(2), -10000, 'הפקדה לפקדון'], [at(2) + 365 * 864e5, 10400, 'פירעון פקדון']]);
  near(deposit.rate.year, 0.04);
  const [half] = accountsOf([[at(2), -9800, 'קניית מק"מ'], [at(2) + 182.5 * 864e5, 10000, 'פדיון מק"מ'], [at(11), -9800, 'קניית מק"מ']]);
  near(half.rate.year, 200 / 9800 * 2); // the bill still running does not pull it down
  const [grown] = accountsOf([[at(2), -10000, 'קניית ני"ע']], { balances: { 'k:securities': [{ t: at(2) + 365 * 864e5, value: 10700 }] } });
  near(grown.rate.year, 0.07); assert.equal(grown.gain, 0);
  const [plain] = accountsOf([[at(2), -1000, 'הפקדה לחסכון'], [at(8), 400, 'משיכה מחסכון']]);
  assert.equal(plain.rate, null);
});

const shop = (t, abs, who, cat = 'groceries', x = {}) => ({ id: shop.n = (shop.n || 0) + 1, t, abs, amount: -abs, out: true, cat, payeeId: who, payee: { id: who, name: who }, ...x });
const monthly = (f, n = 8) => Array.from({ length: n }, (_, m) => f(m)).flat();

test('a month in review: prices, payments that did not come, doubles, large and first payments', () => {
  const outs = [
    ...monthly(m => [shop(at(m, 1), 4000, 'rent', 'housing'), shop(at(m, 11), m < 7 ? 50 : 62, 'video', 'subscriptions'), ...[3, 9, 16, 23].map((d, i) => shop(at(m, d), 200 + i, 'market'))]),
    ...monthly(m => shop(at(m, 6), 120, 'gym', 'fitness'), 7), // stops before the last month
    shop(at(7, 12), 350, 'dentist', 'health'), shop(at(7, 13), 350, 'dentist', 'health'), shop(at(7, 20), 1500, 'market'),
  ];
  const ins = monthly(m => ({ ...shop(at(m, 9), 9000, 'employer', 'salary'), out: false, amount: 9000 }), 7);
  const r = reviewMonth(ins, outs, at(7), at(0));
  assert.equal(r.usual.months, 6);
  assert.deepEqual(r.prices.map(p => [p.payee.name, p.from, p.to]), [['video', 50, 62]]);
  assert.deepEqual(r.missing.map(m => [m.payee.name, m.out]), [['employer', false], ['gym', true]]);
  assert.deepEqual(r.doubles.map(d => d[1].payee.name), ['dentist']);
  assert.deepEqual(r.large.map(l => l.x.abs), [1500]);
  assert.deepEqual(r.first.map(f => [f.payee.name, f.total]), [['dentist', 700]]);
  assert.deepEqual([r.changes[0].cat, r.changes[0].payee.name], ['groceries', 'market']);
  const calm = reviewMonth(ins, outs, at(5), at(0));
  assert.deepEqual([calm.prices, calm.missing, calm.doubles, calm.large, calm.first, calm.changes].map(l => l.length), [0, 0, 0, 0, 0, 0]);
});

test('months: only whole ones, and the first month has nothing to compare with', () => {
  assert.deepEqual(fullMonths(at(0, 3), at(2, 17)), [at(0), at(1)]);
  assert.equal(fullMonths(at(0, 12), at(2, 30)).length, 2);
  const outs = demo.filter(isSpent), ins = demo.filter(isEarned), months = fullMonths(start, end);
  assert.deepEqual([months.length, reviewMonth(ins, outs, months[0], start).usual], [35, null]);
  const all = months.map(k => reviewMonth(ins, outs, k, start));
  // Subscriptions and rent change price once; the electricity bill is metered and never counts as a new price.
  assert.equal(all.flatMap(r => r.prices).filter(p => p.payee.name === 'Netflix').length, 1);
  assert.ok(!all.some(r => r.prices.some(p => p.payee.name === 'Israel Electric')));
});
