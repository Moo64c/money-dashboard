import test from 'node:test';
import assert from 'node:assert/strict';
import { demoSheet } from '../public/js/demo.js';
import { detectLayout, extract } from '../public/js/table.js';
import { enrich } from '../public/js/enrich.js';
import { cashFlow, drivers, monthFrom, findRecurring, insights, buckets, pivot, isSpending, sum } from '../public/js/analyze.js';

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
  assert.deepEqual(new Set(tx.filter(x => !x.out).map(x => `${x.payee.name}:${x.cat}`)), new Set(['אקמה שיווק והפצה:salary', 'National Insurance (Israel):benefits', 'Amazon:refunds']));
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
