// Income by source: who pays, how regularly and on which day, whether this month's payment came, and what changed.
import { DAY, SCALES, cadence, groupBy, median, sum } from './analyze.js';

const MONTHLY = 35; // days: a source paid at least this often is expected every month
const spread = a => { const m = median(a); return m ? Math.max(...a.map(v => Math.abs(v / m - 1))) : 0; };

/** The day of the month a payment usually comes, read across the turn of the month (the 30th and the 2nd are close). */
export function usualDay(ts) {
  const days = ts.slice(-6).map(t => new Date(t).getUTCDate());
  const turns = days.some(d => d >= 26) && days.some(d => d <= 5);
  const d = Math.round(median(turns ? days.map(d => (d <= 15 ? d + 31 : d)) : days));
  return d > 31 ? d - 31 : d;
}

/**
 * A raise or a cut: the latest amounts hold steady at a level the ones before them did not have.
 * values: amounts in date order, ts: their dates. Returns {from, to, at} or null.
 */
export function levelChange(values, ts) {
  if (values.length < 4) return null;
  const now = median(values.slice(-3));
  let k = values.length;
  while (k > 0 && Math.abs(values[k - 1] / now - 1) <= 0.03) k--;
  if (k === 0 || values.length - k < 2) return null;
  const before = values.slice(Math.max(0, k - 3), k), was = median(before);
  if (spread(before) > 0.05 || Math.abs(now / was - 1) <= 0.03) return null;
  return { from: was, to: now, at: ts[k] };
}

/**
 * rows: income rows up to the end of the period, with history before it, so the usual day and amount are known.
 * {from, to}: the period shown; end: the last day the bank data covers, which "late" and "stopped" are measured from.
 * One entry per source (payee), largest in the period first:
 * {id, payee, cat, rows, period, total, regular, day, next, state, change, since, history}
 * state: 'ok' | 'late' | 'stopped' for a regular source, 'new' | 'other' for the rest.
 */
export function incomeSources(rows, { from, to, end }) {
  const months = [];
  for (let k = SCALES.month.of(end), i = 0; i < 12; i++, k = SCALES.month.of(k - DAY)) months.unshift(k);
  const out = [];
  for (const list of groupBy(rows.filter(x => x.t <= to), x => x.payeeId).values()) {
    const r = [...list].sort((a, b) => a.t - b.t), period = r.filter(x => x.t >= from);
    const cats = groupBy(r, x => x.cat), cat = [...cats].sort((a, b) => b[1].length - a[1].length || sum(b[1].map(x => x.abs)) - sum(a[1].map(x => x.abs)))[0][0];
    const days = [...groupBy(r, x => x.t)].map(([t, xs]) => ({ t, v: sum(xs.map(x => x.abs)) }));
    const c = cadence(r, end);
    const s = { id: r[0].payeeId, payee: r[0].payee, cat, rows: r, period, total: sum(period.map(x => x.abs)), regular: c, since: r[0].t, last: r.at(-1).t };
    s.history = months.map(k => sum(r.filter(x => SCALES.month.of(x.t) === k).map(x => x.abs)));
    s.change = levelChange(days.map(d => d.v), days.map(d => d.t));
    if (c) {
      s.day = c.days <= MONTHLY ? usualDay(days.map(d => d.t)) : null;
      // The next payment: the usual day of the month after the last one, or one cycle on.
      if (s.day) { const l = new Date(c.last), d = l.getUTCDate(), shift = d > 25 && s.day < 10 ? 2 : d < 10 && s.day > 25 ? 0 : 1; s.next = Date.UTC(l.getUTCFullYear(), l.getUTCMonth() + shift, s.day); } else s.next = c.next;
      const slack = Math.max(4, c.days * 0.15) * DAY;
      s.state = !c.active ? 'stopped' : end > s.next + slack ? 'late' : 'ok';
    } else s.state = r[0].t >= end - 92 * DAY ? 'new' : 'other';
    // Shown when it paid in the period, or should have.
    if (period.length || (c && s.state !== 'ok' && s.next >= from && s.next <= to)) out.push(s);
  }
  return out.sort((a, b) => b.total - a.total);
}

/** Regular sources expected in the month of `end`: what came, what is still to come, what is late. */
export function thisMonth(sources, end) {
  const start = SCALES.month.of(end), stop = SCALES.month.next(start) - DAY;
  const out = { start, came: [], due: [], late: [] };
  for (const s of sources) {
    if (!s.regular || s.state === 'stopped') continue;
    const got = s.rows.filter(x => x.t >= start && x.t <= end);
    if (got.length && s.state !== 'late') out.came.push({ s, got: sum(got.map(x => x.abs)), on: got.at(-1).t });
    else if (s.state === 'late') out.late.push(s);
    else if (s.next <= stop) out.due.push(s);
  }
  return out;
}
