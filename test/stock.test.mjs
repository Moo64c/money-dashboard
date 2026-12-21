import test from 'node:test';
import assert from 'node:assert/strict';
import { movers, payersOf, resultOf, totalReturn } from '../public/js/portfolio.js';
import { fits, lastYear, priceOn, readHistory, sharesSince, storyOf } from '../public/js/stock.js';

// All names and amounts are invented.
const at = (m, d, y = 2025) => Date.UTC(y, m, d), sec = t => t / 1000 + 14.5 * 3600, near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
const row = (no, name, quantity, price) => ({ no, name, quantity, price, value: quantity * price / 25, currency: 'USD', due: false, cash: false });
const report = (t, rows) => ({ t, rows, checks: { holdings: { rates: [{ code: 'USD', rate: 400 }] } } });
const trade = (t, no, quantity, price) => ({ date: t, settled: t + 2 * 864e5, no, name: 'x', kind: quantity > 0 ? 'buy' : 'sell', quantity, price, leg: { currency: 'USD', amount: -quantity * price / 100 } });
const answer = (days, events) => ({ chart: { result: [{ timestamp: days.map(d => sec(d[0])), indicators: { quote: [{ close: days.map(d => d[1]) }] }, events }] } });

test('price history: days, dividends and splits, in hundredths; Tel Aviv is there already', () => {
  const json = answer([[at(0, 2), 10], [at(0, 3), null], [at(0, 6), 11], [at(0, 6), 12]], { dividends: { a: { date: sec(at(0, 3)), amount: 0.5 } }, splits: { b: { date: sec(at(0, 6)), numerator: 10, denominator: 1 }, c: { date: 'x' } } });
  assert.deepEqual(readHistory(json, 'AA'), { points: [{ t: at(0, 2), price: 1000 }, { t: at(0, 6), price: 1200 }], dividends: [{ t: at(0, 3), amount: 50 }], splits: [{ t: at(0, 6), ratio: 10 }] });
  assert.equal(readHistory(json, 'AA.TA').points[0].price, 10);
  for (const bad of [null, 'x', {}, { chart: { result: null } }, answer([[at(0, 2), 10]])]) assert.equal(readHistory(bad, 'AA'), null);
});

test('the price on a day is the last one before it, if it is recent', () => {
  const p = [{ t: at(0, 3), price: 5 }, { t: at(0, 10), price: 6 }];
  assert.deepEqual([priceOn(p, at(0, 5)), priceOn(p, at(0, 10)), priceOn(p, at(0, 2)), priceOn(p, at(2, 1))], [5, 6, null, null]);
});

test('a split: old trades are put in the shares of today, and the history still fits the reports', () => {
  const splits = [{ t: at(1, 15), ratio: 10 }];
  assert.deepEqual([sharesSince(splits, at(1, 14)), sharesSince(splits, at(1, 15))], [10, 1]);
  const reports = [report(at(0, 31), [row('7', 'AA', 2, 100000)]), report(at(1, 28), [row('7', 'AA', 20, 11000)])];
  const s = storyOf('7', reports, [trade(at(0, 10), '7', 2, 90000)], splits);
  assert.deepEqual([s.trades[0].quantity, s.trades[0].price, s.trades[0].shares, s.trades[0].at, s.average], [2, 90000, 20, 9000, 9000]);
  const history = { points: [{ t: at(0, 31), price: 10100 }, { t: at(1, 28), price: 11000 }], splits };
  assert.equal(fits(history, s.reported), true);
  assert.equal(fits({ ...history, splits: [] }, [s.reported[0]]), false);
  assert.equal(fits({ points: [{ t: at(5, 1), price: 1 }], splits: [] }, s.reported), true); // nothing to compare
});

test('selling keeps the average, and its gain is against the average before it', () => {
  const moves = [trade(at(0, 5), '7', 10, 1000), trade(at(1, 5), '7', 10, 2000), trade(at(1, 9), '7', -5, 3000), trade(at(1, 9), '8', 1, 5)];
  const end = (n, p = 2500) => [report(at(0, 31), [row('7', 'AA', 10, 1000)]), report(at(1, 28), n ? [row('7', 'AA', n, p)] : [])];
  const s = storyOf('7', end(15), moves), { realized: r, unrealized: u } = s.gains;
  assert.deepEqual([s.whole, s.trades.length, s.average], [true, 3, 1500]);
  const made = s.trades[2].made; near(made.average, 1500); near(made.gain, 75); near(made.share, 1);
  // 4 shekels to the dollar all along: 75 and 150 dollars.
  near(r.gain, 300); near(r.cost, 300); near(r.tax, 75); near(u.gain, 600); near(u.cost, 900); near(u.tax, 150); near(r.fx + u.fx, 0);
  const sold = storyOf('7', end(0), [...moves, trade(at(1, 20), '7', -15, 1000)]);
  assert.deepEqual([sold.gone, sold.average, sold.row.name, sold.gains.unrealized.gain], [true, null, 'AA', 0]); near(sold.gains.realized.gain, 0);
  // A loss already taken is set against the tax on the rest.
  const loss = storyOf('7', end(15), [moves[0], moves[1], trade(at(1, 9), '7', -5, 500)]).gains;
  near(loss.realized.gain, -200); near(loss.realized.tax, 0); near(loss.unrealized.tax, 100);
});

test('shares from before the first report count from its price; a quantity nobody explained has no gains', () => {
  const a = report(at(0, 31), [row('7', 'AA', 10, 1000)]), b = report(at(1, 28), [row('7', 'AA', 8, 2000)]), sale = trade(at(1, 9), '7', -2, 1500);
  const s = storyOf('7', [a, b], [sale]);
  assert.equal(s.whole, false); near(s.average, 1000); near(s.gains.realized.gain, 40); near(s.gains.unrealized.gain, 320);
  assert.deepEqual([storyOf('7', [a, b], []).gains, storyOf('7', [a, b], []).average], [null, null]);
  assert.equal(storyOf('7', [report(at(0, 31), []), b], []).gains, null);
});

test('realized and unrealized add up to the gain of the Total return panel', () => {
  const rep = (t, n, p, rate) => ({ t, rows: [{ ...row('7', 'AA', n, p), value: n * p * rate / 1e4 }], checks: { holdings: { rates: [{ code: 'USD', rate }] } } });
  const reports = [rep(at(0, 31), 10, 1000, 400), rep(at(1, 28), 16, 1200, 380), rep(at(2, 31), 12, 1500, 350)];
  const moves = [trade(at(1, 9), '7', 6, 1100), trade(at(2, 9), '7', -4, 1400)];
  const { realized: r, unrealized: u } = storyOf('7', reports, moves).gains, [m] = movers(reports, moves);
  near(r.gain + u.gain, m.gain); assert.ok(r.fx < 0 && u.fx < 0);
});

test('a trade whose money line was not read is not free', () => {
  const reports = [report(at(0, 31), [row('7', 'AA', 10, 1000)]), report(at(1, 28), [row('7', 'AA', 20, 1000)])], lost = { ...trade(at(1, 5), '7', 10, 1000), leg: null, amount: 0 };
  near(movers(reports, [lost])[0].gain, 0); near(storyOf('7', reports, [lost]).gains.unrealized.gain, 0);
  assert.equal(movers(reports, [{ ...lost, price: null }])[0].gain, null);
});

test('around the end of a month some trades count from their day and some from their settlement', () => {
  const reports = [report(at(0, 31), [row('7', 'AA', 10, 1000)]), report(at(1, 28), [row('7', 'AA', 15, 1000)]), report(at(2, 31), [row('7', 'AA', 18, 1000)])];
  const moves = [trade(at(1, 10), '7', 1, 1000), trade(at(1, 27), '7', 4, 1000), trade(at(1, 28), '7', 3, 1000)];
  near(movers(reports, moves)[0].gain, 0); // of the last two, only the first was in February's holdings
});

test('the return of one holding is measured by all that was put in, not by a small start', () => {
  const reports = [report(at(0, 1), [row('7', 'AA', 1, 1000)]), report(at(11, 31), [row('7', 'AA', 101, 1100)])], moves = [trade(at(11, 30), '7', 100, 1000)];
  const r = resultOf(totalReturn(reports, moves, { id: '7' }), { tax: false });
  near(r.total, 404); near(r.share, 0.1);
});

test('dividends are found by the payer’s name too', () => {
  const pay = (no, name) => ({ date: at(0, 9), no, name, kind: 'dividend', quantity: 5, price: 400 });
  assert.equal(storyOf('7', [report(at(0, 31), [row('7', 'ACME(US)', 1, 100)])], [pay('', 'US ACME'), pay('', 'US OTHER')]).paid.length, 1);
  const two = [report(at(0, 31), [row('7', 'ACME TECH(ACM)', 1, 100), row('8', 'BETA TECH(US)', 1, 100)])];
  assert.deepEqual(['US ACME', 'ACM US', 'US TECH', 'US'].map(n => storyOf('7', two, [pay('', n)]).paid.length), [1, 1, 0, 0]);
  assert.equal(storyOf('7', [report(at(0, 31), [row('7', 'SCHWAB US(SCHD)', 1, 100), row('8', 'INTEL(US)', 1, 100)])], [pay('99', 'דיב/ SCHD US'), pay('99', 'מסח/ SCHD US'), pay('99', 'דיב/ INTC US')]).paid.length, 2);
});

test('a payer is found by its ticker however the line was put together', () => {
  const names = ['HEWLETT-PAC(HPQ', 'INVESCO N(QQQM)', 'JEPQ US', "LOWE'S COS(LOW)", 'MASTERCARD (MA)', 'QQQI US', 'REALITY (O US)', 'SCHG US', 'SCHWAB US(SCHD)', 'BERKSHIRE(BRK.B)'], want = ['HPQ', 'QQQM', 'JEPQ', 'LOW', 'MA', 'QQQI', 'O', 'SCHG', 'SCHD', 'BRK B'];
  const whose = payersOf([report(at(0, 31), names.map((n, i) => row(String(i + 1), n, 1, 100)))]);
  const ways = [t => `דיב/ US ${t}`, t => `דיב/ ${t} US`, t => `דיב/${t} US`, t => `US ${t} /דיב`, t => `US ${t} דיב/`, t => `דיב/\u200bUS\u200b${t}`, t => `מסח/US ${t}`, t => `מסח ${t}`];
  for (const way of ways) assert.deepEqual(want.map(t => whose({ no: '99999', name: way(t) }).id), names.map((_, i) => String(i + 1)), way('X'));
  assert.equal(whose({ no: '99999', name: 'דיב/ US ZZZ' }).id, null);
});

test('a dividend belongs to the name on it, not to the dollar account its money went to', () => {
  const dollars = cash => ({ ...row('00099999', 'דולר ארה"ב', 500, 400), cash }), of = (...cash) => payersOf(cash.map(c => report(at(0, 31), [row('1', 'INVESCO N(QQQM)', 1, 100), dollars(c)])));
  const line = { no: '99999', name: 'דיב/ US QQQM' };
  for (const whose of [of(true), of(false), of(false, true)]) assert.equal(whose(line).id, '1');
  assert.equal(of(false, true)({ no: '99999', name: 'דיב/ US ZZZ' }).id, null);
  assert.equal(of(true)({ ...line, name: 'דיב/ US ZZZ', no: '1', placed: true }).id, '1');
});

test('the last year: range, place in it, and dividends as a part of the price', () => {
  const y = lastYear({ points: [{ t: at(0, 1, 2023), price: 1 }, { t: at(0, 5), price: 100 }, { t: at(5, 1), price: 200 }, { t: at(11, 20), price: 150 }], dividends: [{ t: at(0, 1, 2023), amount: 9 }, { t: at(6, 1), amount: 3 }] });
  assert.deepEqual([y.low, y.high, y.place, y.whole], [100, 200, 0.5, true]); near(y.yield, 0.02);
});
