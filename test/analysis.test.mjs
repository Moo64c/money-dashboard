import test from 'node:test';
import assert from 'node:assert/strict';
import { demoSheet } from '../public/js/demo.js';
import { detectLayout, extract } from '../public/js/table.js';
import { enrich } from '../public/js/enrich.js';
import { cashFlow, drivers, monthFrom, findRecurring, insights, buckets, likelyEnd, markPartial, partLabel, pivot, isSpending, sum } from '../public/js/analyze.js';

const sheet = demoSheet();
const ex = extract(sheet, detectLayout(sheet), 'demo');
const { tx } = enrich(ex.tx);
const end = Math.max(...tx.map(x => x.t)), start = Math.min(...tx.map(x => x.t));
const spend = tx.filter(isSpending);

test('three years import without losing rows', () => {
  assert.equal(ex.tx.length, sheet.rows.length - 10);
  assert.deepEqual([ex.skipped.length, ex.check.ok], [0, ex.check.total]);
});

test('nearly everything gets a category', () => {
  const none = tx.filter(x => x.conf === 'none');
  assert.ok(none.length / tx.length < 0.04, [...new Set(none.map(x => x.desc))].join(', '));
});

test('pivots add up to the total', () => {
  for (const scale of ['week', 'month', 'quarter', 'half', 'year', 'weekday', 'monthday']) {
    const p = pivot(spend, scale, buckets(scale, start, end), x => x.cat);
    assert.ok(Math.abs(sum([...p.values()].flat()) - sum(spend.map(x => x.abs))) < 0.01, scale);
  }
});

test('recurring payments, price rises and stopped ones', () => {
  const r = findRecurring(tx, end), by = n => r.find(x => x.payee.name === n);
  assert.equal(by('ישראלה ישראלי').cadence, 'Monthly');
  assert.deepEqual(by('Netflix').change, { from: 54.9, to: 69.9 });
  assert.equal(by('Holmes Place').active, false);
  assert.equal(by('Tel Aviv Municipality').cadence, 'Every 2 months');
  assert.ok(!by('Shufersal') && !by('Wolt') && !by('El Al') && !by('Starbucks'));
  assert.equal(by('Netflix').active, true);
  assert.ok(by('עמלת פעולה בערוץ ישיר'));
});

test('income is labelled by what it is', () => {
  assert.deepEqual(new Set(tx.filter(x => !x.out).map(x => `${x.payee.name}:${x.cat}`)), new Set(['אקמה שיווק והפצה:salary', 'National Insurance (Israel):benefits', 'Amazon:refunds', 'פירעון פקדון:drawn']));
});

test('insights are produced', () => {
  const list = insights(spend, findRecurring(tx, end), { start, end }, n => String(Math.round(n)));
  assert.ok(list.length >= 4);
});

test('cash flow adds up, spots overspending and explains every change', () => {
  const D = (m, d, y = 2026) => Date.UTC(y, m - 1, d), row = (t, abs, cat) => ({ t, abs, cat });
  const ins = [row(D(1, 9), 100, 'salary'), row(D(2, 10), 100, 'salary'), row(D(3, 10), 120, 'salary')];
  const outs = [row(D(1, 20), 60, 'food'), row(D(2, 5), 90, 'food'), row(D(2, 20), 50, 'rent'), row(D(3, 15), 70, 'food')];
  const span = { start: D(1, 1), from: D(2, 1), to: D(3, 20) }, f = cashFlow(ins, outs, 'month', span), [feb, mar] = f.steps;
  assert.deepEqual(f.steps.map(x => [x.in, x.out, x.net, x.run, x.full]), [[100, 140, -40, -40, true], [120, 70, 50, 10, false]]);
  assert.equal(f.versus(feb, 'before').net, 40); // January is outside the period and still there to compare with
  assert.equal(f.versus(feb, 'year'), null);
  for (const [a, b] of [[feb, f.versus(feb, 'before')], [mar, feb]]) assert.ok(Math.abs(sum(drivers(a, b, x => x.cat).map(d => d.effect)) - (a.net - b.net)) < 1e-9);
  // From payday to payday.
  const pay = monthFrom(9), g = cashFlow(ins, outs, pay, { ...span, from: D(1, 1) });
  assert.deepEqual(g.steps.map(x => [x.label, x.in, x.out]), [['9 Dec 2025 – 8 Jan 2026', 0, 0], ['9 Jan – 8 Feb 2026', 100, 150], ['9 Feb – 8 Mar 2026', 100, 50], ['9 Mar – 8 Apr 2026', 120, 70]]);
  // A period that starts inside a step leaves out what came before it.
  assert.equal(cashFlow(ins, outs, 'month', { ...span, from: D(2, 6) }).steps[0].out, 50);
});

test('the month still running at the last row is marked, whole months are not', () => {
  const bs = markPartial(buckets('month', Date.UTC(2026, 9, 3), Date.UTC(2026, 11, 17)), Date.UTC(2026, 9, 3), Date.UTC(2026, 11, 17), 'month');
  assert.deepEqual(bs.map(b => Boolean(b.partial)), [false, false, true]); // the 3rd is close enough to the 1st
  assert.equal(bs[2].running, true);
  assert.equal(Math.round(bs[2].partial * 31), 17);
  assert.equal(partLabel(bs[2]), 'Dec 2026, so far');
  const late = markPartial(buckets('month', Date.UTC(2026, 9, 15), Date.UTC(2026, 10, 29)), Date.UTC(2026, 9, 15), Date.UTC(2026, 10, 29), 'month');
  assert.deepEqual(late.map(b => [Boolean(b.partial), Boolean(b.running)]), [[true, false], [false, false]]);
  assert.equal(partLabel(late[0]), 'Oct 2026, partly covered');
});

test('the month still running is likely to end as the months before it did after the same day', () => {
  const t = (m, d) => Date.UTC(2026, m, d), pay = (m, d, abs) => ({ t: t(m, d), abs });
  const list = [9, 10, 11].flatMap(m => [pay(m, 1, 5000), pay(m, 10, 300), ...(m < 11 ? [pay(m, 25, 700)] : [])]);
  const bs = markPartial(buckets('month', t(9, 1), t(11, 17)), t(9, 1), t(11, 17), 'month');
  assert.equal(likelyEnd(list, bs), 5300 + 700); // rent once, the rest of the month as before
  assert.equal(likelyEnd(list, markPartial(buckets('month', t(9, 1), t(10, 30)), t(9, 1), t(10, 30), 'month')), null);
});

test('the made-up data: a deposit paid back with interest, a savings plan and a loan', async () => {
  const { findAccounts } = await import('../public/js/accounts.js');
  const { CATEGORIES } = await import('../public/js/lexicon.js');
  const { accounts, gains } = findAccounts(tx, { groupOf: id => CATEGORIES[id].group, start });
  const by = Object.fromEntries(accounts.map(a => [a.id, a]));
  assert.deepEqual(Object.keys(by).sort(), ['k:deposit', 'k:loan', 'k:savings']);
  assert.deepEqual([by['k:deposit'].put, by['k:deposit'].back, by['k:deposit'].gain, by['k:deposit'].open], [20000, 20410, 410, 0]);
  assert.deepEqual(gains.map(g => g.gain), [410]);
  assert.equal(by['k:savings'].open, 36 * 1500);
});
