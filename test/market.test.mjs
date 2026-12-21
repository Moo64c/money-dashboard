import test from 'node:test';
import assert from 'node:assert/strict';
import { CPI, indexOn, joinCpi, readCpi } from '../public/js/cpi.js';
import { priced, readQuotes, symbolOf } from '../public/js/market.js';
import { resultOf, totalReturn } from '../public/js/portfolio.js';

// All names and amounts are invented.
const at = (m, d, y = 2025) => Date.UTC(y, m, d);
const row = (no, name, quantity, price, value, more = {}) => ({ no, name, quantity, price, value, currency: 'USD', due: false, cash: false, ...more });
const report = (t, rows, rate = 400) => ({ t, rows, total: rows.reduce((s, r) => s + r.value, 0), checks: { holdings: { rates: [{ code: 'USD', rate }] } } });
const near = (a, b, by = 0.005) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);

test('a holding has a symbol only when its ticker is likely', () => {
  const of = (name, currency = 'USD', chosen) => symbolOf({ name, currency }, chosen);
  assert.deepEqual([of('NVIDIA(NVDA)'), of('NVIDIA(US)'), of('INTEL(US)'), of('BERKSHIRE(BRK.B)'), of('VANGUARD TOTAL(VTI US)')], ['NVDA', 'NVDA', 'INTC', 'BRK-B', 'VTI']);
  assert.deepEqual([of('ACME LONG NAME(US)'), of('FUND NAME(ACC)'), of('TEVA', 'ILS'), of('NVDA', null), of('ACME LONG NAME(US)', 'USD', 'ACM')], [null, null, 'TEVA.TA', null, 'ACM']);
});

test('quotes: the last price and the change on the day before; nonsense is left out', () => {
  const q = readQuotes({ AA: { close: [100, null, 110, null], chartPreviousClose: 100, timestamp: [1, 2] }, BB: { close: [] }, CC: null, DD: { close: ['9'] } });
  assert.deepEqual([...q.keys()], ['AA']);
  assert.deepEqual([q.get('AA').price, q.get('AA').t], [110, 2000]); near(q.get('AA').change, 0.1);
  assert.equal(readQuotes('oops').size, 0);
});

test('live prices move worth by price and by exchange rate, and a wrong security is not believed', () => {
  const r = report(at(0, 31), [row('1', 'AA', 10, 10000, 4000), row('2', 'BB', 10, 5000, 2000), row('3', 'CC', 1, 10000, 400), row('9', 'cash', 100, 400, 400, { cash: true }), row('', 'shekels', null, null, 50, { cash: true, currency: 'ILS' })]);
  const quotes = new Map([['AA', { price: 110, change: 0.02, t: 5 }], ['CC', { price: 9000, change: 0, t: 5 }], ['ILS=X', { price: 3.6, change: 0, t: 5 }]]);
  const l = priced(r, quotes, x => x.name, at(1, 10));
  [3960, 1800, 360, 360, 50].forEach((v, i) => near(l.rows[i].value, v));
  assert.deepEqual([l.live.found, l.live.without.map(x => x.name), l.live.odd.map(x => x.name), l.rows[0].day], [1, ['BB'], ['CC'], 0.02]);
  near(l.total, 6530);
  assert.equal(priced(r, new Map(), x => x.name, at(1, 10)), null);
});

const trade = (t, no, quantity, usd) => ({ date: t, settled: t, no, name: 'x', kind: quantity > 0 ? 'buy' : 'sell', quantity, price: 1, amount: 0, leg: { currency: 'USD', amount: -usd } });
const pays = (t, no, quantity) => ({ date: t, settled: t, no, name: 'x', kind: quantity > 0 ? 'dividend' : 'withheld', quantity, price: 400, currency: 'USD', leg: null });
const flat = [{ t: at(0, 1, 2020), value: 100 }, { t: at(0, 31), value: 100 }, { t: at(0, 31, 2026), value: 102 }];

test('total return: price and exchange rate add up to the gain, then dividends, tax and inflation', () => {
  const a = report(at(0, 31), [row('1', 'AA', 10, 10000, 4000), row('2', 'BB', 10, 10000, 4000)]), b = report(at(0, 31, 2026), [row('1', 'AA', 10, 12000, 6000), row('2', 'BB', 10, 9000, 4500)], 500);
  const moves = [pays(at(5, 1), '1', 25), pays(at(5, 1), '1', -6.25), pays(at(0, 5), '1', 99)];
  const r = totalReturn([a, b], moves, { cpi: flat });
  assert.deepEqual([r.gain, r.fx, r.price, r.gross, r.kept, r.tax, r.capital], [2500, 2000, 500, 100, 25, 625, 8000]);
  near(r.inflation, 160);
  assert.equal(resultOf(r, { div: false, tax: false }).total, 2500);
  near(resultOf(r, { real: true }).total, 2500 - 625 + 75 - 160);
  near(resultOf(r, { real: true }).share, (1 + 1950 / 8000) / 1.02 - 1, 1e-9); // the same as dividing out inflation
  const one = totalReturn([a, b], moves, { id: '2', cpi: flat });
  assert.deepEqual([one.gain, one.gross, one.capital], [500, 0, 4000]);
});

test('money put in later counts for its own time, and a holding nobody can explain is left out with its dividends', () => {
  const a = report(at(0, 31), [row('1', 'AA', 10, 10000, 4000)]), b = report(at(6, 30), [row('1', 'AA', 10, 10000, 4000), row('2', 'BB', 10, 11000, 4400), row('3', 'CC', 5, 10000, 2000)]);
  const moves = [trade(at(6, 20), '2', 10, 1000), pays(at(5, 1), '3', 10)], r = totalReturn([a, b], moves, { cpi: flat });
  assert.deepEqual([r.gain, r.gross, r.lost.map(x => x.id)], [400, 0, ['3']]);
  near(r.capital, 4000 + 4000 * 10 / 180);
  const late = totalReturn([a, b], moves, { id: '2', cpi: flat });
  assert.deepEqual([late.from, late.capital, resultOf(late, { tax: false }).share], [at(6, 20), 4000, 0.1]);
  assert.equal(totalReturn([a, report(at(6, 30), [row('1', 'AA', 10, 5000, 2000)])], [], { cpi: flat }).tax, 0);
});

test('the price index chains over a change of base, and new months are joined to the table', () => {
  const m = (year, month, value, percent, baseDesc) => ({ year, month, percent, currBase: { baseDesc, value } });
  const got = readCpi({ month: [{ date: [m(2025, 1, 101, 1, 'b'), m(2024, 12, 110, 10, 'a'), m(2024, 11, 100, 0, 'a'), m(2025, 2, 102.01, 1, 'b')] }] });
  assert.deepEqual(got.map(r => Number(r.value.toFixed(3))), [100, 110, 111.1, 112.211]);
  assert.deepEqual(readCpi(null), []);
  assert.equal(indexOn(got, at(5, 1)), got.at(-1).value);
  const table = got.slice(0, 2).map(r => ({ ...r, value: r.value * 2 })), joined = joinCpi(table, got);
  assert.deepEqual([joined.length, Number(joined.at(-1).value.toFixed(3))], [4, 224.422]);
  assert.equal(joinCpi(got, []), got);
  assert.deepEqual([CPI.length, CPI[0].t, CPI.at(-1).t], [179, at(0, 31, 2012), at(10, 30, 2026)]);
});
