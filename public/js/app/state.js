// What the dashboard knows right now, and how it writes numbers.


export const $ = id => document.getElementById(id);
export const RULES_KIND = 'spending-dashboard-categories';
export const noFilters = () => ({ period: '36', from: null, to: null, cats: null, payee: null, q: '', min: '', max: '', savings: false, returned: false, cards: false });

export const noRules = () => ({ payees: [], single: {}, words: [], links: {}, cats: {}, accounts: noAccounts() });
/** Your choices about accounts: names, kinds, merges, payments moved, balances you entered, the sectors and tickers of investments, and whether to ask for live prices. */
export const noAccounts = () => ({ names: {}, kinds: {}, merged: {}, moved: {}, balances: {}, rates: {}, sectors: {}, symbols: {}, lines: {}, outside: false });
export const noDraft = () => ({ text: '', min: '', max: '', method: '', cat: '' });

// Everything lives in this object. S.rules, your own category choices, is saved by the container (store.js);
// S.sheets, the uploaded files, and S.reports, the investment reports, are kept in this browser until "Clear" (files.js).
export const S = {
  sheets: [], reports: [], raw: [], tx: [], payees: new Map(), recurring: [], rules: noRules(), kept: true, stuck: false, open: false, guest: false, unsaved: false, saving: true, loaded: false,
  currency: null, duplicates: 0, statements: [], bills: [], accounts: [], banks: [], foreignRows: [], foreign: [], rates: {}, cardNames: new Map(), start: 0, end: 0, f: noFilters(), tab: 'overview', tables: new Set(), hidden: new Set(), slots: {},
  scale: 'month', yearMode: 'cumulative', yearTable: 'avg', x: { split: 'category', scale: 'month', as: 'stack' }, repeats: new Set(),
  flow: { show: 'both', scale: 'month', start: 1, split: 'none', versus: 'before', only: 'all', at: null },
  span: null, madeOf: 'holding', stock: 'mine', lines: { all: null, alike: true, show: 50 }, sectorsOpen: false, ret: { id: null, from: null, div: true, tax: true, real: false }, out: { as: 'pdf', off: new Set() }, answers: new Map(), reading: null, modelFailed: false,
  sort: { payees: ['total', -1], tx: ['t', -1], inv: ['value', -1] }, limit: 100, open: null, dir: 'out', todo: 'none', picked: new Set(), several: false, catsAs: 'bars', cardsShow: 'all', txAll: true, zoomedFrom: null, reviewed: null, draft: noDraft(), checksBy: 'similar',
};

/* ---------- formatting ---------- */

const formats = new Map();
export function money(v, digits = 0, currency = S.currency) {
  const key = `${currency}|${digits}`;
  if (!formats.has(key)) formats.set(key, new Intl.NumberFormat('en', { ...(currency ? { style: 'currency', currency, currencyDisplay: 'narrowSymbol' } : {}), minimumFractionDigits: digits, maximumFractionDigits: digits }));
  return formats.get(key).format(Math.abs(v) < 0.005 ? 0 : v);
}
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
export const axis = v => (Math.abs(v) >= 10000 ? compact.format(v) : v.toLocaleString('en'));
export const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
export const iso = t => new Date(t).toISOString().slice(0, 10);
