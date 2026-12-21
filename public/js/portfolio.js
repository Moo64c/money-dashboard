// Several investment reports of one account, in order: what each holding made between them, and the dividends by month.
// reports are what readReport in broker.js gives; moves is every transaction in them once.
import { DAY, SCALES, buckets, groupBy, sum } from './analyze.js';
import { CPI, indexOn } from './cpi.js';
import { tickerOf } from './sectors.js';

const idOf = r => r.no.replace(/^0+/, '');
const held = report => new Map([...groupBy(report.rows.filter(r => !r.due && !r.cash && r.no), idOf)].map(([id, [r]]) => [id, r]));
const rateIn = (report, currency) => (currency === 'ILS' || !currency ? 100 : report.checks.holdings.rates.find(q => q.code === currency)?.rate ?? null);
/** The exchange rate of a day, in hundredths: on the line between the reports around it. */
export function rateOn(reports, currency, t) {
  const known = reports.map(r => ({ t: r.t, rate: rateIn(r, currency) })).filter(r => r.rate), i = known.findIndex(r => r.t >= t);
  if (i <= 0) return (i ? known.at(-1) : known[0])?.rate ?? null;
  const [a, b] = [known[i - 1], known[i]];
  return a.rate + (b.rate - a.rate) * (t - a.t) / (b.t - a.t);
}
/**
 * What a trade cost, in its own currency: more than zero for a purchase, less for a sale. It is the money that moved,
 * commission included, or quantity x price when that line was not read. Null when neither is known, and never zero for it.
 */
export function costOf(m) {
  const size = m.leg ? Math.abs(m.leg.amount) : m.price ? Math.abs(m.quantity * m.price / 100) : Math.abs(m.amount ?? 0);
  return size > 0 ? Math.sign(m.quantity) * size : null;
}
export const FLAT = 0.01; // less than one percent either way is sideways

/** Some of one month's trades may count from one day and some from the other: the ones that explain the quantity. */
function mixed(sure, maybe, fits) {
  if (maybe.length > 10) return undefined;
  for (let k = 0; k < 2 ** maybe.length; k++) { const list = [...sure, ...maybe.filter((_, i) => k >> i & 1)]; if (fits(list)) return list; }
  return undefined;
}

/**
 * One holding between two reports: {gain, put, flows, fx}. gain, in shekels, is the change in its worth less what was paid into it, so buying
 * more is not a gain. It is null when the quantity changed and no transaction says why: a report is missing, or a split.
 */
function step(id, a, b, from, to, moves, used) {
  const mine = moves.filter(m => m.no && idOf(m) === id && ['buy', 'sell'].includes(m.kind) && !used.has(m));
  const inside = (m, k) => m[k] > from.t && m[k] <= to.t, fits = l => Math.abs((a?.quantity ?? 0) + sum(l.map(m => m.quantity)) - (b?.quantity ?? 0)) < 0.011;
  // A trade at the end of a month may be in the holdings from the day it was made, or from the day it was settled.
  const list = ['date', 'settled'].map(k => mine.filter(m => inside(m, k))).find(fits) ?? mixed(mine.filter(m => inside(m, 'date') && inside(m, 'settled')), mine.filter(m => inside(m, 'date') !== inside(m, 'settled')), fits);
  const nothing = { gain: null, put: 0, flows: [], fx: 0 };
  if (!list) return nothing;
  const flows = [];
  for (const m of list) used.add(m);
  for (const m of list) {
    const rate = rateOn([from, to], m.leg?.currency ?? (b ?? a)?.currency, m.date), cost = costOf(m);
    if (!rate || cost === null) return nothing;
    flows.push({ t: m.date, rate, put: cost * rate / 100 });
  }
  const put = sum(flows.map(f => f.put)), code = (b ?? a)?.currency, was = rateIn(from, code), is = rateIn(to, code);
  // The part of the gain that is the exchange rate: on what was held all along, and from that day on what was bought or sold.
  const fx = was && is ? (a?.value ?? 0) * (is / was - 1) + sum(flows.map(f => f.put * (is / f.rate - 1))) : 0;
  return { gain: (b?.value ?? 0) - (a?.value ?? 0) - put, put, flows, fx };
}

/**
 * What moved from one report to a later one, through every report between them: [{id, name, currency, price, gain, put,
 * value, way, gone, isNew}]. price is the change of its price in its own currency, from the first of these reports it is in.
 */
export function movers(reports, moves) {
  const at = reports.map(held), last = at.length - 1, out = [];
  for (const id of new Set(at.flatMap(m => [...m.keys()]))) {
    const used = new Set(), rows = at.map(m => m.get(id)), steps = reports.slice(1).map((to, i) => step(id, rows[i], rows[i + 1], reports[i], to, moves, used));
    const first = rows.find(Boolean), end = rows.findLast(Boolean), known = steps.every(s => s.gain !== null);
    const price = known && first !== end && first.price && end.price && first.currency === end.currency ? end.price / first.price - 1 : null;
    out.push({ id, name: end.name || id, currency: end.currency, price, gain: known ? sum(steps.map(s => s.gain)) : null, put: sum(steps.map(s => s.put)), start: rows[0]?.value ?? 0, flows: steps.flatMap(s => s.flows), fx: sum(steps.map(s => s.fx)), value: rows[last]?.value ?? 0, gone: !rows[last], isNew: !rows[0],
      way: price === null ? null : price > FLAT ? 'up' : price < -FLAT ? 'down' : 'flat' });
  }
  return out.sort((p, q) => (q.gain ?? -Infinity) - (p.gain ?? -Infinity));
}

/** Money you put in from your main account, less what you took back, in shekels, after one day and up to another. */
export const putIn = (moves, from, to) => sum(moves.filter(m => ['deposit', 'withdraw'].includes(m.kind) && m.date > from && m.date <= to).map(m => (m.kind === 'withdraw' ? -1 : 1) * Math.abs(inShekels(m))));

/** The account from report to report: its worth, the change, what you put in, and what its holdings made (null when not known for all). */
export const worths = (reports, moves, worth) => reports.map((r, i) => {
  if (!i) return { t: r.t, worth: worth(r), change: null, put: null, made: null };
  const m = movers([reports[i - 1], r], moves);
  return { t: r.t, worth: worth(r), change: worth(r) - worth(reports[i - 1]), put: putIn(moves, reports[i - 1].t, r.t), made: m.every(x => x.gain !== null) ? sum(m.map(x => x.gain)) : null };
});

/** Months between the first report and the last that no report is of. */
export function missing(reports) {
  const have = new Set(reports.map(r => SCALES.month.of(r.t)));
  return reports.length < 2 ? [] : buckets('month', reports[0].t, reports.at(-1).t).filter(b => !have.has(b.key));
}

/** A dividend row in shekels: its price is the exchange rate of the day. */
export const inShekels = m => (m.price ? m.quantity * m.price / 100 : m.currency === 'ILS' ? m.quantity : 0);
const payer = m => m.name.replace(/^\s*(דיב|מסח?)(?![\u05D0-\u05EA])\S*\s*/, '').trim() || m.name;
const wordsIn = name => (name.toUpperCase().match(/[\p{L}\p{N}.]+/gu) ?? []).sort().join(' ');
/** The Latin words of a dividend's line, wherever they stand and whatever is around them, without the country. */
export const latinIn = name => (name.toUpperCase().match(/[A-Z0-9]+(?:\.[A-Z0-9]+)*/g) ?? []).filter(w => w !== 'US');
/**
 * Names a payer as the holdings do: by the same words in another order ("US ACME" is "ACME(US)"), by a
 * ticker anywhere in the line ("SCHD US" is "SCHWAB US(SCHD)"), or by some of its words when they are of one holding only.
 * Its number comes last: a dividend usually has that of the account the money went to. A holding you chose comes first.
 */
export function payersOf(reports) {
  const ids = new Map(), words = new Map(), tickers = new Map();
  const accounts = new Set(reports.flatMap(r => r.rows.filter(x => x.cash && x.no).map(idOf)));
  for (const r of reports) for (const [id, row] of held(r)) if (row.name && !accounts.has(id)) { const x = { id, name: row.name }, t = tickerOf(row.name); ids.set(id, x); words.set(wordsIn(row.name), x); if (t) tickers.set(t, x); }
  const only = list => (new Set(list.map(x => x.id)).size === 1 ? list[0] : undefined);
  const part = name => {
    const said = latinIn(name);
    if (!said.length) return undefined;
    return tickers.get(said.join('.')) ?? only(said.map(w => tickers.get(w)).filter(Boolean)) ?? only([...words].filter(([w]) => { const all = new Set(latinIn(w)); return said.every(x => all.has(x)); }).map(([, x]) => x));
  };
  return m => (m.placed && ids.get(idOf(m))) || words.get(wordsIn(payer(m))) || part(m.name) || ids.get(idOf(m)) || { id: null, name: payer(m) };
}

/** Dividends by month and by who paid, in shekels: {columns, gross, tax, payers: [{name, gross, tax, times}]}, or null if there were none. */
export function dividends(reports, moves) {
  const list = moves.filter(m => m.kind === 'dividend' || m.kind === 'withheld');
  if (!list.length) return null;
  const whose = payersOf(reports), columns = buckets('month', Math.min(reports[0].t - 25 * DAY, ...list.map(m => m.date)), Math.max(reports.at(-1).t, ...list.map(m => m.date))), at = new Map(columns.map((b, i) => [b.key, i]));
  const gross = columns.map(() => 0), tax = columns.map(() => 0);
  for (const m of list) (m.kind === 'dividend' ? gross : tax)[at.get(SCALES.month.of(m.date))] += (m.kind === 'dividend' ? 1 : -1) * inShekels(m);
  const payers = [...groupBy(list, m => whose(m).name)].map(([name, l]) => ({ name, gross: sum(l.filter(m => m.kind === 'dividend').map(inShekels)), tax: 0 - sum(l.filter(m => m.kind === 'withheld').map(inShekels)), times: l.filter(m => m.kind === 'dividend').length }));
  return { columns, gross, tax, payers: payers.sort((a, b) => b.gross - a.gross) };
}

export const GAINS_TAX = 0.25;

/**
 * Everything the holdings made from the first of these reports to the last, in shekels. id: one holding, or all.
 * price + fx = gain, the change in worth less money paid in; gross and kept are the dividends of the same days and the
 * tax kept from them; tax is a quarter of the gain, sold or not, with losses set against gains; inflation is what the
 * money put in had to grow by to buy the same. capital is that money, each sum counted for the part of the time it was
 * in; for one holding it is all that was ever put in, or a small start would make any gain look huge. lost are the holdings left out, with their dividends, because their gain is not known.
 */
export function totalReturn(reports, moves, { id = null, cpi = CPI } = {}) {
  const [from, to] = [reports[0], reports.at(-1)], mine = movers(reports, moves).filter(r => id === null || r.id === id), known = mine.filter(r => r.gain !== null), lost = mine.filter(r => r.gain === null);
  const whose = payersOf(reports), out = new Set(lost.map(r => r.id));
  const paid = moves.filter(m => ['dividend', 'withheld'].includes(m.kind) && m.date > from.t && m.date <= to.t).filter(m => { const w = whose(m).id; return id === null ? !out.has(w) : w === id && !out.has(w); });
  const start = sum(known.map(r => r.start)), flows = known.flatMap(r => r.flows), times = flows.map(f => f.t);
  // Money that came later or left sooner is measured over the days it was there.
  const first = start || !times.length ? from.t : Math.min(...times), end = known.length && known.every(r => r.gone) && times.length ? Math.max(...times) : to.t, days = Math.max(1, end - first), at = t => indexOn(cpi, t);
  const gain = sum(known.map(r => r.gain)), fx = sum(known.map(r => r.fx));
  return {
    from: first, to: end, gain, fx, price: gain - fx, gross: sum(paid.filter(m => m.kind === 'dividend').map(inShekels)), kept: 0 - sum(paid.filter(m => m.kind === 'withheld').map(inShekels)), tax: Math.max(0, gain) * GAINS_TAX,
    inflation: start * (at(end) / at(first) - 1) + sum(flows.map(f => f.put * (at(end) / at(f.t) - 1))),
    capital: start + sum(flows.map(f => (id === null ? f.put * Math.min(1, Math.max(0, (end - f.t) / days)) : Math.max(0, f.put)))), uneven: id !== null && flows.length > 0, known, lost,
  };
}

/** The result of a totalReturn with only what you want counted: {total, share, year}. share is null without money to measure by. */
export function resultOf(r, { div = true, tax = true, real = false } = {}) {
  const total = r.gain - (tax ? r.tax : 0) + (div ? r.gross - (tax ? r.kept : 0) : 0) - (real ? r.inflation : 0), base = r.capital + (real ? r.inflation : 0), years = (r.to - r.from) / (365.25 * DAY);
  const share = base > 1 ? total / base : null;
  return { total, share, year: share !== null && share > -1 && years >= 1 && !r.uneven ? (1 + share) ** (1 / years) - 1 : null };
}
