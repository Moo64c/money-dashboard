import test from 'node:test';
import assert from 'node:assert/strict';
import { incomeSources, levelChange, thisMonth, usualDay } from '../public/js/income.js';

// All names and amounts are invented.
const at = (y, m, d) => Date.UTC(y, m, d);
const payee = (id, name = id) => ({ id, name });
const row = (p, t, abs, cat) => ({ t, abs, amount: abs, out: false, cat, payeeId: p.id, payee: p });
/** One payment a month from month `a` to month `b` of 2026 (0 = January), on day `d`. */
const monthly = (p, a, b, d, abs, cat, f = () => abs) => Array.from({ length: b - a + 1 }, (_, i) => row(p, at(2026, a + i, d), f(i), cat));

test('the usual day reads across the turn of the month', () => {
  assert.equal(usualDay([at(2026, 0, 9), at(2026, 1, 10), at(2026, 2, 9)]), 9);
  assert.equal(usualDay([at(2026, 0, 31), at(2026, 2, 1), at(2026, 2, 31), at(2026, 4, 1)]), 1);
});

test('a raise is a new level that holds, not one odd month', () => {
  assert.deepEqual(levelChange([100, 100, 100, 110, 110, 110], [1, 2, 3, 4, 5, 6]), { from: 100, to: 110, at: 4 });
  assert.equal(levelChange([100, 100, 100, 100, 100, 130], [1, 2, 3, 4, 5, 6]), null);
  assert.equal(levelChange([100, 101, 99, 100, 101, 100], [1, 2, 3, 4, 5, 6]), null);
});

test('sources: on time, late, stopped, new, and a raise', () => {
  const job = payee('job'), kids = payee('kids'), old = payee('old'), tenant = payee('tenant'), shop = payee('shop');
  const rows = [
    ...monthly(job, 0, 11, 9, 0, 'salary', i => (i < 7 ? 16800 : 18950)),
    ...monthly(kids, 0, 10, 10, 340, 'benefits'), // December's has not come by the 17th
    ...monthly(old, 0, 6, 20, 900, 'benefits'), // last in July
    row(tenant, at(2026, 10, 15), 3000, 'received'), row(tenant, at(2026, 11, 15), 3000, 'received'),
    row(shop, at(2026, 5, 3), 120, 'refunds'),
  ];
  const end = at(2026, 11, 17), list = incomeSources(rows, { from: at(2026, 0, 1), to: end, end });
  const by = Object.fromEntries(list.map(s => [s.id, s]));
  assert.deepEqual(list.map(s => s.id), ['job', 'old', 'tenant', 'kids', 'shop']);
  assert.deepEqual([by.job.state, by.job.day, by.job.change], ['ok', 9, { from: 16800, to: 18950, at: at(2026, 7, 9) }]);
  assert.deepEqual([by.kids.state, by.kids.next], ['late', at(2026, 11, 10)]);
  assert.equal(by.old.state, 'stopped');
  assert.deepEqual([by.tenant.state, by.shop.state], ['new', 'other']);
  assert.equal(by.job.history.at(-1), 18950);
  const now = thisMonth(list, end);
  assert.deepEqual([now.came.map(q => q.s.id), now.due.map(s => s.id), now.late.map(s => s.id)], [['job'], [], ['kids']]);
  // Earlier in the month the benefit is still to come, not late.
  const early = thisMonth(incomeSources(rows, { from: at(2026, 0, 1), to: at(2026, 11, 8), end: at(2026, 11, 8) }), at(2026, 11, 8));
  assert.deepEqual([early.came.length, early.due.map(s => s.id).sort(), early.late.length], [0, ['job', 'kids'], 0]);
});
