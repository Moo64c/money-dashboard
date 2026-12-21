// One holding: its price day by day, and what you did with it. Only arithmetic: asking for the prices is in app/live.js.
// Prices are in hundredths, as in the reports: cents, or agorot.
import { DAY, sum } from './analyze.js';
import { hundredths } from './market.js';
import { GAINS_TAX, costOf, payersOf, rateOn } from './portfolio.js';

const idOf = r => r.no.replace(/^0+/, '');
const dayOf = t => Math.floor(t / DAY) * DAY;

/** Yahoo's answer about one symbol -> {points: [{t, price}], dividends: [{t, amount}], splits: [{t, ratio}]}, or null. */
export function readHistory(json, symbol) {
  const r = json?.chart?.result?.[0], times = r?.timestamp, close = r?.indicators?.quote?.[0]?.close;
  if (!Array.isArray(times) || !Array.isArray(close)) return null;
  const days = new Map(), list = (x, of) => Object.values(x && typeof x === 'object' ? x : {}).map(of).filter(e => Number.isFinite(e.t) && Object.values(e).every(v => Number.isFinite(v) && v > 0)).sort((a, b) => a.t - b.t);
  times.forEach((t, i) => { if (Number.isFinite(t) && Number.isFinite(close[i]) && close[i] > 0) days.set(dayOf(t * 1000), hundredths(symbol, close[i])); });
  return days.size < 2 ? null : {
    points: [...days].map(([t, price]) => ({ t, price })).sort((a, b) => a.t - b.t),
    dividends: list(r.events?.dividends, d => ({ t: dayOf(d?.date * 1000), amount: hundredths(symbol, d?.amount) })),
    splits: list(r.events?.splits, d => ({ t: dayOf(d?.date * 1000), ratio: d?.numerator / d?.denominator })),
  };
}

/** What one share of that day has become since. Yahoo's old prices are already divided by it; those in the reports are not. */
export const sharesSince = (splits, t) => splits.filter(x => x.t > t).reduce((n, x) => n * x.ratio, 1);

/** The last price on that day or before it, unless it is more than ten days old. */
export function priceOn(points, t) {
  const p = points.findLast(x => x.t <= t);
  return p && t - p.t <= 10 * DAY ? p.price : null;
}

/** Whether the history is of the same security: on the days of the reports, its price is theirs. With nothing to compare, true. */
export function fits(history, reported) {
  const off = reported.map(r => { const p = priceOn(history.points, r.t); return p && Math.abs(Math.log(p * sharesSince(history.splits, r.t) / r.price)); }).filter(v => v !== null).sort((a, b) => a - b);
  return !off.length || off[Math.floor((off.length - 1) / 2)] < Math.log(1.25);
}

/**
 * What you did with one holding, from the reports: {row, gone, reported, trades, paid, whole, average, gains}. A trade's
 * price and quantity are as they were; `at` is the price in the shares of today, and a sale has `made`: {average, gain,
 * share}, against the average cost just before it. reports may end with one at live prices; moves are all the trades.
 * Shares from before the first report count as bought at its price then, and `whole` says there were none.
 * gains is null when the trades do not explain the quantity. In shekels otherwise: {realized, unrealized}, each {gain, fx,
 * cost, shares, tax}. fx is the part of a gain that the exchange rate made.
 */
export function storyOf(id, reports, moves, splits = []) {
  const rows = reports.map(r => ({ t: r.t, row: r.rows.find(x => !x.due && !x.cash && x.no && idOf(x) === id) })), last = rows.findLast(x => x.row), whose = payersOf(reports), code = last?.row.currency;
  const order = (a, b) => a.date - b.date || b.quantity - a.quantity, trades = moves.filter(m => ['buy', 'sell'].includes(m.kind) && m.no && idOf(m) === id).sort(order).map(m => {
    const n = sharesSince(splits, m.date), currency = m.leg?.currency ?? code;
    return { t: m.date, settled: m.settled, kind: m.kind, quantity: m.quantity, shares: m.quantity * n, price: m.price, at: m.price ? m.price / n : null, currency, cost: costOf(m), rate: rateOn(reports, currency, m.date) };
  });
  const paid = moves.filter(m => ['dividend', 'withheld'].includes(m.kind) && whose(m).id === id).sort((a, b) => a.date - b.date);
  // Live prices come with the quantities of the report before them.
  const gone = !rows.at(-1)?.row, held = gone ? 0 : last.row.quantity * sharesSince(splits, reports.findLast(r => !r.live).t), before = held - sum(trades.map(m => m.shares)), first = rows[0];
  const whole = Math.abs(before) < 0.011, rate = t => rateOn(reports, code, t);
  // What was there before any trade must be in the first report too, with the trades up to its day.
  const there = (first.row?.quantity ?? 0) * sharesSince(splits, first.t), early = k => before + sum(trades.filter(m => m[k] <= first.t).map(m => m.shares));
  let known = before > -0.011 && trades.every(m => m.cost !== null && m.rate) && Boolean(rate(first.t)) && (whole || ['t', 'settled'].some(k => Math.abs(early(k) - there) < 0.011));
  // shares, and what they cost: in their currency and in shekels.
  let n = 0, cost = 0, ils = 0;
  if (known && !whole) { n = before; cost = before * first.row.price / sharesSince(splits, first.t) / 100; ils = cost * rate(first.t) / 100; }
  const realized = { gain: 0, fx: 0, cost: 0, shares: 0 };
  for (const m of known ? trades : []) {
    if (m.shares > 0) { n += m.shares; cost += m.cost; ils += m.cost * m.rate / 100; continue; }
    if (-m.shares > n + 0.011) { known = false; break; }
    const part = Math.min(1, -m.shares / n), was = cost * part, wasIls = ils * part, got = -m.cost;
    m.made = { average: cost / n * 100, gain: got - was, share: was > 0 ? (got - was) / was : null };
    realized.gain += got * m.rate / 100 - wasIls; realized.fx += was * m.rate / 100 - wasIls; realized.cost += wasIls; realized.shares -= m.shares;
    n += m.shares; cost -= was; ils -= wasIls;
  }
  if (!known) for (const m of trades) delete m.made;
  const unrealized = known ? { gain: gone ? 0 : last.row.value - ils, fx: gone ? 0 : cost * rate(last.t) / 100 - ils, cost: gone ? 0 : ils, shares: held } : null;
  if (known) {
    // A loss you already took lowers the tax on what is left; one you have not taken lowers nothing yet.
    realized.tax = Math.max(0, realized.gain) * GAINS_TAX;
    unrealized.tax = Math.max(0, unrealized.gain + Math.min(0, realized.gain)) * GAINS_TAX;
  }
  return { row: last?.row ?? null, gone, whole, trades, paid, reported: rows.filter(x => x.row?.price).map(x => ({ t: x.t, price: x.row.price })), average: known && !gone && n > 0.011 ? cost / n * 100 : null, gains: known ? { realized, unrealized } : null };
}

/** How many dividends were paid while you held it, between two days, by the history. */
export function paidWhile({ dividends }, { trades, gone, row }, from, to) {
  const now = gone ? 0 : row.quantity, held = t => now - sum(trades.filter(m => m.t >= t).map(m => m.quantity));
  return dividends.filter(d => d.t > from && d.t <= to && held(d.t) > 0.011).length;
}

/** The lowest and highest close of the last year, and the dividends of that year as a part of the price. */
export function lastYear({ points, dividends }) {
  const end = points.at(-1), from = end.t - 365 * DAY, prices = points.filter(p => p.t >= from).map(p => p.price), low = Math.min(...prices), high = Math.max(...prices);
  return { low, high, whole: points[0].t <= from + 10 * DAY, place: high > low ? (end.price - low) / (high - low) : 1, yield: sum(dividends.filter(d => d.t > from).map(d => d.amount)) / end.price };
}
