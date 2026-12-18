// Pure number crunching over enriched transactions.
import { CATEGORIES, GROUPS } from './lexicon.js';

export const DAY = 864e5;
export const MONTH_DAYS = 30.44;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export { MONTHS };

export const sum = a => a.reduce((s, x) => s + x, 0);
export const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : 0; };
export const isSpending = x => x.out && !CATEGORIES[x.cat].notSpending;

export function groupBy(list, f) {
  const m = new Map();
  for (const x of list) { const k = f(x); const a = m.get(k); if (a) a.push(x); else m.set(k, [x]); }
  return m;
}

/** Time buckets. Continuous ones include empty periods so gaps are visible. */
export const SCALES = {
  week: { name: 'Week', of: t => { const d = Math.floor(t / DAY); return (d - ((d + 4) % 7)) * DAY; }, next: k => k + 7 * DAY, label: k => `Week of ${day(k)}`, tick: k => { const d = new Date(k); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; } },
  month: { name: 'Month', of: t => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); }, next: k => { const d = new Date(k); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); }, label: k => { const d = new Date(k); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; }, tick: k => { const d = new Date(k); return d.getUTCMonth() ? MONTHS[d.getUTCMonth()] : String(d.getUTCFullYear()); } },
  quarter: { name: 'Quarter', of: t => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - d.getUTCMonth() % 3, 1); }, next: k => { const d = new Date(k); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 3, 1); }, label: k => { const d = new Date(k); return `Q${d.getUTCMonth() / 3 + 1} ${d.getUTCFullYear()}`; } },
  half: { name: 'Half year', of: t => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() < 6 ? 0 : 6, 1); }, next: k => { const d = new Date(k); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 6, 1); }, label: k => { const d = new Date(k); return `${d.getUTCMonth() ? 'Jul–Dec' : 'Jan–Jun'} ${d.getUTCFullYear()}`; } },
  year: { name: 'Year', of: t => Date.UTC(new Date(t).getUTCFullYear(), 0, 1), next: k => Date.UTC(new Date(k).getUTCFullYear() + 1, 0, 1), label: k => String(new Date(k).getUTCFullYear()) },
  weekday: { name: 'Day of week', cyclic: 7, of: t => (Math.floor(t / DAY) + 4) % 7, label: k => WEEKDAYS[k], tick: k => WEEKDAYS[k].slice(0, 3) },
  monthday: { name: 'Day of month', cyclic: 31, of: t => new Date(t).getUTCDate() - 1, label: k => `Day ${k + 1}`, tick: k => String(k + 1) },
};

export function day(t) { const d = new Date(t); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; }

/** A month that starts on another day, such as payday. Days above 28 are not in every month. */
export const monthFrom = start => (start === 1 ? SCALES.month : {
  name: 'Month', tick: SCALES.month.tick, next: k => SCALES.month.next(k) + (start - 1) * DAY,
  of: t => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - (d.getUTCDate() < start ? 1 : 0), start); },
  label: k => { const a = new Date(k), b = new Date(SCALES.month.next(k) + (start - 2) * DAY), short = d => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; return `${short(a)}${a.getUTCFullYear() === b.getUTCFullYear() ? '' : ` ${a.getUTCFullYear()}`} – ${short(b)} ${b.getUTCFullYear()}`; },
});

/** `scale` is a name from SCALES or a scale of its own. */
const scaleOf = scale => SCALES[scale] ?? scale;
export function buckets(scale, from, to) {
  const s = scaleOf(scale);
  const keys = s.cyclic ? Array.from({ length: s.cyclic }, (_, i) => i) : [];
  if (!s.cyclic) for (let k = s.of(from); k <= to; k = s.next(k)) keys.push(k);
  return keys.map(k => ({ key: k, label: s.label(k), tick: (s.tick || s.label)(k), end: s.cyclic ? null : s.next(k) - DAY }));
}

/**
 * Steps the data or the period covers only partly, such as the month still running at the last row: they would
 * look like a sudden drop. Each gets `partial`, the share of its days covered, and `running` when the data stops
 * inside it. The slack is cashFlow's: a month that starts on the 3rd or ends on the 29th is whole.
 */
export function markPartial(bs, from, to, scale) {
  const slack = scale === 'week' ? 0 : 1;
  for (const b of bs) {
    if (b.end === null || (b.key >= from - 4 * DAY * slack && b.end <= to + 2 * DAY * slack)) continue;
    b.partial = (Math.min(b.end, to) - Math.max(b.key, from) + DAY) / (b.end - b.key + DAY);
    b.running = b.end > to;
    if (b.running) b.upTo = to;
  }
  return bs;
}
/**
 * What the step still running is likely to come to: what it has so far, plus what the full steps before it (the
 * last six) had after the same point. Rent paid on the 1st is not counted again, as a straight line would.
 */
export function likelyEnd(list, bs) {
  const b = bs.at(-1), before = bs.slice(0, -1).filter(p => !p.partial).slice(-6);
  if (!b?.running || !before.length) return null;
  const cut = b.upTo - b.key, rest = before.map(p => sum(list.filter(x => x.t > p.key + cut && x.t <= p.end).map(x => x.abs)));
  return sum(list.filter(x => x.t >= b.key && x.t <= b.upTo).map(x => x.abs)) + sum(rest) / rest.length;
}
/** What a step's label says when it is only partly covered. */
export const partLabel = b => (!b.partial ? b.label : b.running ? `${b.label}, so far` : `${b.label}, partly covered`);

/** rows x series matrix: {seriesId: number[] aligned with buckets}. */
export function pivot(list, scale, bs, seriesOf) {
  const at = new Map(bs.map((b, i) => [b.key, i])), of = scaleOf(scale).of, out = new Map();
  for (const x of list) {
    const i = at.get(of(x.t));
    if (i === undefined) continue;
    const s = seriesOf(x);
    if (!out.has(s)) out.set(s, new Array(bs.length).fill(0));
    out.get(s)[i] += x.abs;
  }
  return out;
}

/* ---------- income against spending ---------- */

/**
 * One entry per step of time: what came in, what went out, what was left, and the running total since `from`.
 * Steps before `from` are in `earlier`, so the first step still has something to be compared with.
 * `full` is false for a step the data or the period covers only partly: it would look like a sudden change.
 */
export function cashFlow(ins, outs, scale, { start, from, to }) {
  const of = scaleOf(scale).of, slack = scale === 'week' ? 0 : 1;
  const steps = buckets(scale, start, to).map(b => ({ ...b, ins: [], outs: [] })), at = new Map(steps.map(x => [x.key, x]));
  const first = of(from);
  for (const [list, side] of [[ins, 'ins'], [outs, 'outs']]) for (const x of list) if (x.t <= to && !(x.t < from && of(x.t) === first)) at.get(of(x.t))?.[side].push(x);
  let run = 0;
  for (const x of steps) {
    x.in = sum(x.ins.map(r => r.abs)); x.out = sum(x.outs.map(r => r.abs)); x.net = x.in - x.out;
    x.full = x.key >= (x.key >= first ? from : start) - 4 * DAY * slack && x.end <= to + 2 * DAY * slack;
    if (x.key >= first) x.run = run += x.net;
  }
  const shown = steps.filter(x => x.key >= first), full = shown.filter(x => x.full);
  const mean = { label: 'the average', key: null, full: true, ins: full.flatMap(x => x.ins), outs: full.flatMap(x => x.outs), over: Math.max(1, full.length) };
  mean.in = sum(full.map(x => x.in)) / mean.over; mean.out = sum(full.map(x => x.out)) / mean.over; mean.net = mean.in - mean.out;
  /** What to hold a step against: the one before, the same time a year earlier, or the average. */
  const versus = (x, how) => {
    if (how === 'mean') return full.length > 1 ? mean : null;
    const i = steps.indexOf(x), d = new Date(x.key);
    return (how === 'year' ? (scale === 'week' ? steps[i - 52] : at.get(Date.UTC(d.getUTCFullYear() - 1, d.getUTCMonth(), d.getUTCDate()))) : steps[i - 1]) ?? null;
  };
  return { steps: shown, full, versus };
}
/** Why one step left more or less than another: the difference per category (or anything else), biggest effect first. */
export function drivers(now, then, idOf) {
  const out = new Map(), over = then.over || 1;
  const put = (rows, side, f) => { for (const x of rows) { const k = `${side}|${idOf(x)}`, e = out.get(k) || out.set(k, { id: idOf(x), side, now: 0, then: 0 }).get(k); f(e, x.abs); } };
  put(now.ins, 'in', (e, v) => { e.now += v; }); put(now.outs, 'out', (e, v) => { e.now += v; });
  put(then.ins, 'in', (e, v) => { e.then += v / over; }); put(then.outs, 'out', (e, v) => { e.then += v / over; });
  return [...out.values()].map(e => ({ ...e, effect: (e.now - e.then) * (e.side === 'in' ? 1 : -1) })).filter(e => Math.abs(e.effect) >= 0.5).sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));
}

/* ---------- recurring payments ---------- */

const CADENCES = [['Weekly', 7, 1.5, 6], ['Every 2 weeks', 14, 2, 5], ['Monthly', 30.44, 6, 3], ['Every 2 months', 60.9, 9, 3], ['Quarterly', 91.3, 12, 3], ['Twice a year', 182.6, 20, 3], ['Yearly', 365.25, 25, 2]];
const CHOSEN_EACH_TIME = new Set(['groceries', 'dining', 'shopping', 'transport', 'cash', 'entertainment', 'travel', 'people']);

const spread = a => { const m = median(a); return m ? median(a.map(x => Math.abs(x - m))) / m : 0; };

export function cadence(rows, end) {
  const days = [...groupBy(rows, x => x.t)].map(([t, xs]) => ({ t, v: sum(xs.map(x => x.abs)) })).sort((a, b) => a.t - b.t);
  if (days.length < 2) return null;
  const gaps = days.slice(1).map((d, i) => (d.t - days[i].t) / DAY);
  const mid = median(gaps);
  const c = CADENCES.find(([, d, tol]) => Math.abs(mid - d) <= tol);
  if (!c || days.length < c[3]) return null;
  const [name, length, tol] = c;
  if (gaps.filter(g => Math.abs(g - length) <= tol || Math.abs(g - 2 * length) <= tol).length / gaps.length < 0.7) return null;
  const vals = days.map(d => d.v), wobble = spread(vals);
  if (wobble > (length < 20 ? 0.1 : 0.6)) return null;
  if (CHOSEN_EACH_TIME.has(rows[0].cat) && wobble > (length > 100 ? 0.01 : 0.12)) return null;
  if (name === 'Yearly' && days.length < 3 && Math.max(...vals) / Math.min(...vals) > 1.5) return null;
  const last = days.at(-1), typical = median(vals.slice(-3)), before = median(vals.slice(0, 3));
  const fixed = wobble < 0.12;
  return {
    cadence: name, days: length, count: days.length, typical, first: days[0].t, last: last.t, latest: last.v, next: last.t + length * DAY,
    perMonth: typical * MONTH_DAYS / length, active: (end - last.t) / DAY <= length * 1.35 + 5, fixed, values: vals,
    change: fixed && days.length >= 4 && Math.abs(typical / before - 1) > 0.02 ? { from: before, to: typical } : null,
  };
}

/** Payments that repeat on a schedule. Looks at the payee as a whole, then at each price. */
export function findRecurring(list, end) {
  const found = [];
  for (const rows of groupBy(list.filter(x => x.out && !x.nameless), x => x.payeeId).values()) {
    const add = (r, part) => found.push({ ...r, payee: rows[0].payee, cat: rows.at(-1).cat, part });
    const whole = cadence(rows, end);
    if (whole) { add(whole); continue; }
    if (rows.length < 3) continue;
    const prices = [];
    for (const x of [...rows].sort((a, b) => a.abs - b.abs)) {
      const p = prices.at(-1);
      if (p && x.abs <= p[0].abs * 1.03) p.push(x); else prices.push([x]);
    }
    for (const p of prices) if (p.length >= 4 && !(CHOSEN_EACH_TIME.has(rows[0].cat) && rows[0].cat !== 'people' && p.length < 6)) { const c = cadence(p, end); if (c) add(c, true); }
  }
  return found.sort((a, b) => b.perMonth - a.perMonth);
}

/* ---------- things worth pointing out ---------- */

/** Each insight: {tone, title, text, go}. `go` is a filter patch applied on click. */
export function insights(spend, recurring, { start, end }, money) {
  const out = [];
  const total = sum(spend.map(x => x.abs));
  if (!spend.length) return out;
  const pct = x => `${Math.round(Math.abs(x) * 100)}%`;

  // Last 3 full months against the 12 before them, per category.
  const d = new Date(end + DAY), edge = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const back = n => { const e = new Date(edge); return Date.UTC(e.getUTCFullYear(), e.getUTCMonth() - n, 1); };
  if (start <= back(9)) {
    const baseFrom = Math.max(back(15), start), baseMonths = (back(3) - baseFrom) / DAY / MONTH_DAYS;
    const moves = [...groupBy(spend, x => x.cat)].filter(([c]) => c !== 'other').map(([cat, rows]) => {
      const now = sum(rows.filter(x => x.t >= back(3) && x.t < edge).map(x => x.abs)) / 3;
      const was = sum(rows.filter(x => x.t >= baseFrom && x.t < back(3)).map(x => x.abs)) / baseMonths;
      return { cat, now, was, diff: now - was };
    }).filter(m => m.was > 0 && Math.abs(m.diff) / m.was > 0.15);
    const floor = total / ((end - start) / DAY / MONTH_DAYS) * 0.01;
    const up = moves.filter(m => m.diff > floor).sort((a, b) => b.diff - a.diff)[0], down = moves.filter(m => -m.diff > floor).sort((a, b) => a.diff - b.diff)[0];
    const months = Math.round(baseMonths);
    for (const [m, word] of [[up, 'up'], [down, 'down']]) if (m) out.push({ tone: word, title: m.now ? `${CATEGORIES[m.cat].name}: ${word} ${pct(m.diff / m.was)}` : `${CATEGORIES[m.cat].name}: nothing lately`, text: `${money(m.now)} a month over the last 3 full months, against ${money(m.was)} in the ${months} months before.`, go: { cats: [m.cat] } });
  }

  const live = recurring.filter(r => r.active && !CATEGORIES[r.cat].notSpending);
  const raised = live.filter(r => r.change && r.change.to > r.change.from).map(r => ({ r, extra: (r.change.to - r.change.from) * 365.25 / r.days })).sort((a, b) => b.extra - a.extra);
  for (const { r, extra } of raised.slice(0, 2)) out.push({ tone: 'up', title: [{ name: r.payee.name }, ' went up'], text: `From ${money(r.change.from, 2)} to ${money(r.change.to, 2)}, about ${money(extra)} more a year.`, go: { payee: r.payee.id } });

  const odd = [];
  for (const rows of groupBy(spend.filter(x => !x.nameless), x => x.payeeId).values()) {
    if (rows.length < 5) continue;
    const mid = median(rows.map(x => x.abs));
    for (const x of rows) if (x.abs > mid * 4 && x.abs > total / 1000) odd.push({ x, mid });
  }
  odd.sort((a, b) => b.x.abs - a.x.abs);
  for (const { x, mid } of odd.slice(0, 2)) out.push({ tone: 'note', title: [{ name: x.payee.name }, `: unusual ${money(x.abs)}`], text: `On ${day(x.t)}. A typical payment there is ${money(mid)}.`, go: { payee: x.payeeId } });

  const byMonth = [...groupBy(spend, x => SCALES.month.of(x.t))].map(([k, r]) => [k, sum(r.map(x => x.abs))]).sort((a, b) => b[1] - a[1]);
  if (byMonth.length >= 6) {
    const [k, v] = byMonth[0], top = spend.filter(x => SCALES.month.of(x.t) === k).sort((a, b) => b.abs - a.abs)[0];
    out.push({ tone: 'note', title: `${SCALES.month.label(k)} was the most expensive month`, text: [`${money(v)} against a typical ${money(median(byMonth.map(m => m[1])))}. Largest payment: `, { name: top.payee.name }, `, ${money(top.abs)}.`], go: { from: k, to: SCALES.month.next(k) - DAY } });
  }
  return out;
}

export const groupOf = cat => GROUPS[CATEGORIES[cat].group];
