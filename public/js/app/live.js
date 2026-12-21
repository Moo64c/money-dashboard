// Live prices: none until you allow outside requests (outside.js). The container then asks Yahoo Finance for the prices of the tickers you
// hold and the exchange rate, and the statistics bureau for the price index (see nginx.conf). Tickers are all that is
// sent: no quantities, amounts, names or account numbers. The page itself still cannot reach any other address.
import { CPI, joinCpi, readCpi } from '../cpi.js';
import { PER_ASK, priced, rateSymbol, readQuotes, symbolOf } from '../market.js';
import { readHistory } from '../stock.js';
import { renderView } from './frame.js';
import { ask, isAllowed } from './outside.js';
import { idOfRow, investments } from './reports.js';
import { $, S } from './state.js';

const FRESH = 15 * 60e3, AGAIN = 60e3; // the container keeps an answer for 15 minutes too
export const live = { at: 0, tried: 0, key: '', quotes: new Map(), cpi: CPI, busy: false, failed: false };
export const isLive = () => isAllowed();
export const symbolFor = r => symbolOf(r, S.rules.accounts?.symbols?.[idOfRow(r)]);

/** The symbols asked for: one for each holding whose ticker is known, and the exchange rates. */
export function wanted() {
  const out = new Set();
  for (const { now } of investments()) {
    for (const r of now.rows) if (!r.due && !r.cash) { const s = symbolFor(r); if (s) out.add(s); }
    for (const r of now.checks.holdings.rates) out.add(rateSymbol(r.code));
  }
  return [...out].sort();
}
let timer;
/** Asks again when what is here is old or is not about these holdings. Draws the page again when there is an answer. */
export async function refreshLive() {
  if (!isLive() || live.busy) return;
  const list = wanted(), key = list.join(), now = Date.now();
  if (!list.length || (key === live.key && (now - live.at < FRESH || now - live.tried < AGAIN))) return;
  Object.assign(live, { busy: true, tried: now, key });
  const parts = [];
  for (let i = 0; i < list.length; i += PER_ASK) parts.push(list.slice(i, i + PER_ASK));
  const [cpi, ...quotes] = await Promise.allSettled([live.cpi === CPI ? ask('market/cpi').then(readCpi) : live.cpi, ...parts.map(p => ask(`market/prices?symbols=${p.join()}`).then(readQuotes))]);
  if (!isLive()) { Object.assign(live, { busy: false, key: '' }); return; } // switched off meanwhile
  for (const q of [cpi, ...quotes]) if (q.reason) console.warn('Live prices:', q.reason.message);
  if (cpi.value && live.cpi === CPI) live.cpi = joinCpi(CPI, cpi.value);
  const good = quotes.filter(q => q.value?.size);
  if (good.length) { live.quotes = new Map(good.flatMap(q => [...q.value])); live.at = Date.now(); }
  live.failed = good.length < quotes.length; live.busy = false;
  clearTimeout(timer);
  timer = setTimeout(refreshLive, live.failed ? AGAIN : FRESH);
  // Not while a ticker is being typed.
  if (!['INPUT', 'SELECT'].includes(document.activeElement?.tagName) && !$('dialog').open && (S.tab === 'investments' || !S.sheets.length)) renderView();
}

const histories = new Map();
/** Five years of one symbol, day by day: {history}, {none} when Yahoo does not know it, or {failed}. Asked for when you open a holding. */
export async function historyOf(symbol) {
  const had = histories.get(symbol);
  if (had && Date.now() - had.at < 4 * FRESH) return had.answer;
  const answer = await ask(`market/history?symbol=${symbol}`).then(j => { const history = readHistory(j, symbol); return history ? { history } : { none: true }; }, e => { console.warn('Price history:', e.message); return e.status === 404 ? { none: true } : { failed: true }; });
  if (!answer.failed) histories.set(symbol, { at: Date.now(), answer });
  return answer;
}

/** An account of investments() with today's prices: now is the live report when there is one, all ends with it, and list stays the real reports. */
export function withLive(q) {
  const at = Date.now(), report = isLive() && live.quotes.size && at > q.now.t ? priced(q.now, live.quotes, symbolFor, at) : null;
  return { ...q, live: report?.live ?? null, now: report ?? q.now, all: report ? [...q.list, { result: report }] : q.list };
}
