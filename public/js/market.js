// Today's prices on top of the newest investment report. Only arithmetic: asking for the prices is in app/live.js.
// Prices here are in hundredths, as in the reports: cents, or agorot.
import { tickerOf } from './sectors.js';

export const isSymbol = t => typeof t === 'string' && /^[A-Z0-9][A-Z0-9.=-]{0,14}$/.test(t);
export const PER_ASK = 20; // the most symbols Yahoo takes at once
export const rateSymbol = code => (code === 'USD' ? 'ILS=X' : `${code}ILS=X`);

/** Yahoo's name for a holding, or null when its ticker is not known. chosen is the one you typed. */
export function symbolOf(row, chosen) {
  if (isSymbol(chosen)) return chosen;
  const t = tickerOf(row.name);
  const symbol = !t ? null : row.currency === 'ILS' ? `${t}.TA` : row.currency === 'USD' ? ({ BRK: 'BRK-B', BRKB: 'BRK-B', BRKA: 'BRK-A' }[t] ?? t.replace('.', '-')) : null;
  return isSymbol(symbol) ? symbol : null;
}

/** Yahoo's answer -> Map of symbol -> {price, change, t}: the last price, its change on the day before, and the trading day. */
export function readQuotes(json) {
  const out = new Map();
  for (const [symbol, q] of Object.entries(json && typeof json === 'object' ? json : {})) {
    const price = Array.isArray(q?.close) ? q.close.findLast(v => Number.isFinite(v) && v > 0) : undefined, before = q?.chartPreviousClose, t = q?.timestamp?.at?.(-1);
    if (price) out.set(symbol, { price, change: Number.isFinite(before) && before > 0 ? price / before - 1 : null, t: Number.isFinite(t) ? t * 1000 : null });
  }
  return out;
}

const within = (a, b, k) => a / b < k && b / a < k;
/** A quote in hundredths. Tel Aviv and London already quote that way. */
export const hundredths = (symbol, price) => (/\.(TA|L)$/.test(symbol) ? price : price * 100);

/**
 * The report as it would be at these prices, with the same quantities: a report like any other, whose rows also have
 * day, the change of the last trading day. symbols: row -> symbol or null. What has no price keeps the report's, and is
 * in live.without; a price nowhere near the report's is another security with the same ticker, and is in live.odd.
 */
export function priced(report, quotes, symbols, at) {
  const rates = report.checks.holdings.rates.map(r => { const q = quotes.get(rateSymbol(r.code)); return q && within(q.price * 100, r.rate, 1.6) ? { code: r.code, rate: q.price * 100 } : r; });
  const moved = code => { const now = rates.find(r => r.code === code), then = report.checks.holdings.rates.find(r => r.code === code); return now && then ? now.rate / then.rate : 1; };
  const without = [], odd = [], days = [];
  let found = 0;
  const rows = report.rows.map(r => {
    if (r.due) return r;
    const fx = moved(r.currency);
    if (r.cash) return { ...r, price: r.price ? r.price * fx : r.price, value: r.value * fx };
    const symbol = symbols(r), q = symbol && quotes.get(symbol), price = q && hundredths(symbol, q.price);
    if (!q || !r.price || !within(price, r.price, 3)) { (q && r.price ? odd : without).push(r); return { ...r, value: r.value * fx }; }
    found++; if (q.t) days.push(q.t);
    return { ...r, price, value: r.value * price / r.price * fx, day: q.change };
  });
  return found || rates.some((r, i) => r !== report.checks.holdings.rates[i]) ? {
    t: at, rows, total: rows.reduce((n, r) => n + r.value, 0), moves: [], checks: { ...report.checks, holdings: { ...report.checks.holdings, rates } },
    live: { found, without, odd, day: days.length ? Math.max(...days) : null },
  } : null;
}
