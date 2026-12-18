import test from 'node:test';
import assert from 'node:assert/strict';
import { findAccounts } from '../public/js/accounts.js';
import { enrich, txKey } from '../public/js/enrich.js';
import { CATEGORIES } from '../public/js/lexicon.js';

// All names and amounts are invented. Rows go through the real categorizing first.
const at = (m, d = 1) => Date.UTC(2025, m, d);
const read = rows => enrich(rows.map(([t, amount, desc, details = '']) => ({ t, amount, desc, details, memo: '', ref: '', file: 'f', account: '' }))).tx;
const run = (tx, choices) => findAccounts(tx, { choices, groupOf: id => CATEGORIES[id].group, start: at(0), keyOf: txKey });
const by = r => Object.fromEntries(r.accounts.map(a => [a.id, a]));
const gains = r => r.gains.map(g => g.gain);

test('a bill bought and paid back under different texts is one account, and the discount is the gain', () => {
  for (const [buy, end] of [['קניית מק"מ', 'פדיון מק"מ'], ['מק"מ 816', 'פדיון ני"ע'], ['מ.ק.מ 816', 'פדיון סופי'], ['קניית ני"ע', 'פירעון מק"מ']]) {
    const r = run(read([[at(2), -9600, buy], [at(11), 10000, end]])), a = by(r)['k:treasury'];
    assert.deepEqual([r.accounts.length, a?.rows.length, a?.kind, a?.open, gains(r)], [1, 2, 'treasury', 0, [400]], `${buy} / ${end}`);
  }
});

test('a maturity goes to its bill, not to a deposit or shares of about the same amount', () => {
  const r = run(read([[at(1), -9500, 'הפקדה לפקדון'], [at(1, 5), -9000, 'קניית מניות'], [at(2), -9700, 'קניית מק"מ'], [at(10), 10000, 'פדיון סופי']])), a = by(r);
  assert.deepEqual([a['k:treasury'].rows.length, a['k:deposit'].rows.length, a['k:deposit'].open, gains(r)], [2, 1, 9500, [300]]);
});

test('bills rolled over and bought every month close in turn; one payment can end several', () => {
  const roll = run(read([[at(1), -9800, 'קניית מק"מ'], [at(7), 10000, 'פדיון ני"ע'], [at(7), -9820, 'קניית מק"מ']]));
  assert.deepEqual([by(roll)['k:treasury'].open, gains(roll)], [9820, [200]]);
  const monthly = run(read([[at(1), -9650, 'קניית מק"מ'], [at(2), -9660, 'קניית מק"מ'], [at(3), -9670, 'קניית מק"מ'], [at(12), 10000, 'פדיון מק"מ']]));
  assert.deepEqual([by(monthly)['k:treasury'].open, gains(monthly)], [19330, [350]]);
  const both = run(read([[at(1), -9700, 'מק"מ 816'], [at(2), -4860, 'מק"מ 816'], [at(3), -7000, 'מק"מ 916'], [at(10), 15000, 'מק"מ 816']]));
  assert.deepEqual([by(both)['k:treasury'].open, gains(both)], [7000, [440]]);
});

test('what is not a bill coming back is left alone', () => {
  const late = run(read([[at(1), -9700, 'קניית מק"מ'], [at(3), 11500, 'פדיון ני"ע']])); // far too much for two months
  assert.equal(by(late)['k:treasury'].open, 9700);
  const tx = read([[at(1), -9700, 'קניית מק"מ'], [at(2), -60, 'מס רווח הון מק"מ'], [at(2), -12, 'עמלת קניית מק"מ'], [at(3), 25, 'ריבית מק"מ']]);
  assert.deepEqual([tx[1].cat, tx[2].cat, tx[3].cat], ['taxes', 'fees', 'returns']);
  const r = run(tx);
  assert.deepEqual([by(r)['k:treasury'].open, r.moves.length], [9700, 0]);
});

test('money categorized as interest that is really a bill paid back is your own money', () => {
  const tx = read([[at(1), -9700, 'קניית מק"מ'], [at(10), 10000, 'ריבית מק"מ']]), r = run(tx);
  assert.deepEqual([r.moves, gains(r)], [[tx[1]], [300]]);
});

test('a payment you move stays where you put it', () => {
  const rows = [[at(1), -9700, 'קניית מק"מ'], [at(2), -9000, 'הפקדה לפקדון'], [at(10), 10000, 'פדיון סופי']], tx = read(rows), back = tx[2];
  const to = id => by(run(read(rows), { moved: { [txKey(back)]: id } }));
  assert.deepEqual(to('u:new')['u:new'].rows.map(x => x.amount), [10000]); // an account nothing was paid into
  assert.deepEqual(to('k:deposit')['k:deposit'].rows.length, 2);
  // Once the gain is split off, the row is still known by the amount the bank moved.
  const key = txKey(back);
  Object.assign(back, { moved: back.amount, amount: 9700, abs: 9700, gained: 300 });
  assert.equal(txKey(back), key);
});
