// One month in review: what it came to against a usual month, why, and what deserves a look.
import { DAY, SCALES, cadence, groupBy, median, sum } from './analyze.js';

const NOT_DOUBLE = new Set(['cash', 'people', 'transport', 'fees']); // the same amount twice is ordinary here
const total = rows => sum(rows.map(x => x.abs));
const month = SCALES.month;

/** The months the data covers whole, oldest first. */
export function fullMonths(start, end) {
  const out = [];
  for (let k = month.of(start); month.next(k) - DAY <= end + 2 * DAY; k = month.next(k)) if (k >= start - 4 * DAY) out.push(k);
  return out;
}

/**
 * ins, outs: every income and spending row. key: the month (its first day). start: the first day of the data.
 * usual is the average of up to six full months before; null when there is none.
 */
export function reviewMonth(ins, outs, key, start) {
  const stop = month.next(key), before = fullMonths(start, key - DAY).slice(-6), since = before[0] ?? key, n = before.length;
  const inside = x => x.t >= key && x.t < stop, earlier = x => x.t >= since && x.t < key;
  const nowIn = ins.filter(inside), nowOut = outs.filter(inside), wasOut = outs.filter(earlier);
  const spent = total(nowOut), got = total(nowIn), usual = n ? { spent: total(wasOut) / n, got: total(ins.filter(earlier)) / n, months: n } : null;
  const scale = usual?.spent || spent, floor = Math.max(1, scale * 0.02);

  // Categories that moved, each with the payee that moved it most.
  const by = (rows, f) => new Map([...groupBy(rows, f)].map(([k, r]) => [k, total(r)]));
  const a = by(nowOut, x => x.cat), b = by(wasOut, x => x.cat), changes = [];
  if (usual) for (const cat of new Set([...a.keys(), ...b.keys()])) {
    const now = a.get(cat) || 0, was = (b.get(cat) || 0) / n, diff = now - was;
    if (Math.abs(diff) < floor || Math.abs(diff) < was * 0.15) continue;
    const p = by(nowOut.filter(x => x.cat === cat), x => x.payeeId), q = by(wasOut.filter(x => x.cat === cat), x => x.payeeId);
    const who = [...new Set([...p.keys(), ...q.keys()])].map(id => ({ id, now: p.get(id) || 0, was: (q.get(id) || 0) / n })).sort((x, y) => (y.now - y.was - x.now + x.was) * Math.sign(diff))[0];
    const row = [...nowOut, ...wasOut].find(x => x.payeeId === who.id);
    changes.push({ cat, now, was, diff, payee: row.payee, who });
  }
  changes.sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));

  // Payments on a schedule, as they stood before the month: a new price, or one that did not come.
  const prices = [], missing = [];
  for (const [list, out] of [[outs, true], [ins, false]]) for (const rows of groupBy(list.filter(x => !x.nameless && x.t < stop), x => x.payeeId).values()) {
    const old = rows.filter(x => x.t < key), now = rows.filter(inside), c = cadence(old, key - DAY);
    if (!c || c.days < 25 || !c.active) continue;
    const steady = c.values.slice(-3).every(v => Math.abs(v / c.typical - 1) < 0.005); // a metered bill differs every time: that is not a new price
    if (now.length === 1 && steady && Math.abs(now[0].abs / c.typical - 1) > 0.02 && Math.abs(now[0].abs / c.typical - 1) < 1) prices.push({ out, x: now[0], payee: now[0].payee, from: c.typical, to: now[0].abs, year: (now[0].abs - c.typical) * 365.25 / c.days });
    if (!now.length && c.next >= key - 10 * DAY && c.next + Math.max(5, c.days * 0.15) * DAY < stop) missing.push({ out, payee: rows[0].payee, cat: rows.at(-1).cat, typical: c.typical, due: Math.max(c.next, key) });
  }
  prices.sort((x, y) => Math.abs(y.year) - Math.abs(x.year)); missing.sort((x, y) => y.typical - x.typical);

  // The same amount to the same payee within two days, where that had not happened before.
  const doubles = [], pairs = rows => { const s = [...rows].sort((x, y) => x.t - y.t || x.id - y.id), found = []; for (let i = 1; i < s.length; i++) if (Math.abs(s[i].abs - s[i - 1].abs) < 0.005 && s[i].t - s[i - 1].t <= 2 * DAY) found.push([s[i - 1], s[i]]); return found; };
  for (const rows of groupBy(outs.filter(x => !x.nameless && !x.rest && x.abs >= 20 && !NOT_DOUBLE.has(x.cat) && x.t < stop), x => `${x.payeeId}|${x.abs.toFixed(2)}`).values()) {
    const all = pairs(rows), fresh = all.filter(p => inside(p[1]));
    if (fresh.length === 1 && all.length === 1) doubles.push(fresh[0]);
  }
  doubles.sort((x, y) => y[1].abs - x[1].abs);

  const seen = new Map([...groupBy(outs.filter(x => x.t < key), x => x.payeeId)]), priced = new Set(prices.map(p => p.x)), large = [], fresh = [];
  for (const x of nowOut) {
    if (x.nameless || x.rest || priced.has(x)) continue;
    const old = seen.get(x.payeeId), mid = old && median(old.map(y => y.abs));
    if (old?.length >= 5 && x.abs > mid * 3 && x.abs > floor) large.push({ x, usual: mid });
    if (!old && n >= 3 && x.abs > floor / 2) fresh.push(x);
  }
  const first = [...groupBy(fresh, x => x.payeeId).values()].map(rows => ({ payee: rows[0].payee, cat: rows[0].cat, total: total(rows), n: rows.length })).sort((x, y) => y.total - x.total);
  large.sort((x, y) => y.x.abs - x.x.abs);

  // Card purchases usually come from statements: far fewer than usual means one is probably not added yet.
  const cards = before.map(k => outs.filter(x => x.isCard && x.t >= k && x.t < month.next(k)).length), fewCards = cards.length >= 3 && median(cards) >= 5 && nowOut.filter(x => x.isCard).length < median(cards) * 0.4;
  return { key, end: stop - DAY, spent, got, kept: got - spent, usual, changes, prices, missing, doubles, large, first, fewCards, biggest: [...nowOut].sort((x, y) => y.abs - x.abs).slice(0, 5), since };
}
