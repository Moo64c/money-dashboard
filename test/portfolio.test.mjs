import test from 'node:test';
import assert from 'node:assert/strict';
import { dividends, missing, movers, worths } from '../public/js/portfolio.js';

// All names and amounts are invented.
const at = (m, d) => Date.UTC(2025, m, d);
const row = (no, quantity, price, value) => ({ no, name: `S${no}`, quantity, price, value, currency: 'USD', due: false, cash: false });
const report = (t, rows, rate = 400) => ({ t, rows, total: rows.reduce((s, r) => s + r.value, 0), checks: { holdings: { rates: [{ code: 'USD', rate }] } } });
const trade = (t, no, quantity, usd) => ({ date: t, settled: t + 2 * 864e5, no, kind: quantity > 0 ? 'buy' : 'sell', quantity, price: 1, amount: 0, leg: { currency: 'USD', amount: -usd } });
const pays = (t, name, quantity) => ({ date: t, settled: t, no: '9', name, kind: quantity > 0 ? 'dividend' : 'withheld', quantity, price: 400, currency: 'USD', leg: null });
const jan = report(at(0, 31), [row('001', 10, 10000, 4000), row('002', 10, 10000, 4000), row('003', 5, 10000, 2000), row('004', 1, 10000, 400)]);
const feb = report(at(1, 28), [row('001', 20, 11000, 8800), row('002', 10, 9000, 3600), row('004', 4, 2500, 400), row('005', 1, 10050, 402)]);
const moves = [trade(at(1, 10), '1', 10, 1000), trade(at(1, 12), '3', -5, -600), trade(at(1, 27), '5', 1, 100)];

test('buying more is not a gain, and selling is not a loss', () => {
  const m = Object.fromEntries(movers([jan, feb], moves).map(r => [r.id, r]));
  assert.deepEqual([m[1].gain, m[1].put, m[1].way, Number(m[1].price.toFixed(3))], [800, 4000, 'up', 0.1]);
  assert.deepEqual([m[2].gain, m[2].way], [-400, 'down']);
  assert.deepEqual([m[3].gain, m[3].gone], [400, true]);
  assert.deepEqual([m[5].gain, m[5].isNew, m[5].price], [2, true, null]);
});

test('a quantity nobody explained has no gain, instead of a wrong one', () => {
  const split = movers([jan, feb], moves).find(r => r.id === '4');
  assert.deepEqual([split.gain, split.price, split.way], [null, null, null]);
  assert.equal(worths([jan, feb], moves, r => r.total)[1].made, null);
  assert.equal(movers([jan, feb], [])[0].id, '2'); // without the trades, only what did not change is known
});

test('gains add up over several reports, and a trade may count from its settlement', () => {
  const a = report(at(0, 31), [row('1', 1, 10000, 400)]), b = report(at(1, 28), [row('1', 1, 10500, 420)]), c = report(at(2, 31), [row('1', 2, 11000, 880)]);
  const [r] = movers([a, b, c], [trade(at(1, 27), '1', 1, 105)]);
  assert.deepEqual([r.gain, r.put, Number(r.price.toFixed(2))], [60, 420, 0.1]);
});

test('money put in or taken out is not made by the holdings, and not part of the rest', () => {
  const a = report(at(0, 31), [row('1', 1, 10000, 400)]), b = report(at(1, 28), [row('1', 1, 11000, 440), { ...row('', 1, 1, 1000), cash: true }]);
  const flow = (kind, day, quantity, price = 100, currency = 'ILS') => ({ kind, date: day, quantity, price, currency, no: '9', name: 'x' });
  const list = [flow('deposit', at(1, 3), 900), flow('deposit', at(1, 4), 100, 400, 'USD'), flow('withdraw', at(1, 5), -200), flow('withdraw', at(1, 6), 100), flow('deposit', at(0, 5), 7777)];
  const [first, w] = worths([a, b], list, r => r.total);
  assert.deepEqual([first.put, w.change, w.put, w.made], [null, 1040, 1000, 40]);
  assert.equal(dividends([a, b], list), null);
});

test('a payer has the name of its holding', () => {
  const r = report(at(0, 31), [{ ...row('007', 1, 1, 1), name: 'ACME(US)' }, { ...row('008', 1, 1, 1), name: 'BETA(US)' }]);
  const d = dividends([r], [{ ...pays(at(0, 5), 'דיב/ US ACME', 10), no: '55' }, { ...pays(at(0, 6), 'דיב/ B', 5), no: '8' }]);
  assert.deepEqual(d.payers.map(p => p.name), ['ACME(US)', 'BETA(US)']);
});

test('dividends by month and payer, and months with no report', () => {
  const apr = report(at(3, 30), []), list = [pays(at(0, 10), 'דיב/ AA US', 10), pays(at(0, 10), 'מסח/ AA US', -2.5), pays(at(3, 5), 'דיב/ AA US', 20), pays(at(3, 6), 'דיב/ BB US', 5)];
  const d = dividends([jan, feb, apr], list);
  assert.deepEqual([d.gross, d.tax], [[40, 0, 0, 100], [10, 0, 0, 0]]);
  assert.deepEqual(d.payers, [{ name: 'AA US', gross: 120, tax: 10, times: 2 }, { name: 'BB US', gross: 20, tax: 0, times: 1 }]);
  assert.deepEqual(missing([jan, feb, apr]).map(b => b.key), [at(2, 1)]);
  assert.equal(dividends([jan], []), null);
});
