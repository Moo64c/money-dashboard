// The Investments tab: what the investment reports say, one account after the other. They are not added to your totals,
// because the money that went into the account is already there as transfers; a button sets the account's balance instead.
import { KINDS } from '../../accounts.js';
import { day, groupBy, sum } from '../../analyze.js';
import { legend, pie, plot } from '../../charts.js';
import { bdi, h } from '../../dom.js';
import { LINE_KINDS, NO_HOLDING, isMoney, isOpen, keysOf, moneyOf } from '../../lines.js';
import { isSymbol } from '../../market.js';
import { GAINS_TAX, dividends, missing, movers, payersOf, putIn, resultOf, totalReturn, worths } from '../../portfolio.js';
import { SECTORS, aboutOf } from '../../sectors.js';
import { changeAccounts } from '../choices.js';
import { go, renderView } from '../frame.js';
import { allowOutside, blockOutside, canAsk, runLocally } from '../outside.js';
import { isLive, live, refreshLive, symbolFor, withLive } from '../live.js';
import { notice } from '../notices.js';
import { checksOf, idOfRow as idOf, investments, worth } from '../reports.js';
import { $, S, axis, count, money } from '../state.js';
import { openStock, stockLink } from './stock.js';
import { card, enough, seg, slot, sortable, sorted } from '../ui.js';

export const KIND = { buy: 'Bought', sell: 'Sold', dividend: 'Dividend', withheld: 'Tax on dividend', tax: 'Tax', interest: 'Interest', charged: 'Interest charged', deposit: 'Put in', withdraw: 'Taken out' };
export const ils = (v, d = 0) => money(v, d, 'ILS');
export const signed = v => `${v > 0.5 ? '+' : ''}${ils(v)}`;
export const tone = v => (v === null || Math.abs(v) < 0.5 ? 'muted' : v > 0 ? 'down' : 'up'); // the class "down" is green, as for spending
const plain = (v, d = 2) => v.toLocaleString('en', { minimumFractionDigits: d, maximumFractionDigits: 2 });
const table = (heads, rows) => h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, heads.map(([t, num]) => h('th', { class: num && 'num' }, t)))), h('tbody', {}, rows)));
export const num = (t, cls = '') => h('td', { class: `num ${cls}` }, t);
/** The sector and type of a holding: what you chose, or what its ticker says. */
export const aboutRow = r => aboutOf(r.name, S.rules.accounts?.sectors?.[idOf(r)], S.rules.accounts?.symbols?.[idOf(r)]);
const chosen = id => S.rules.accounts?.sectors?.[id];

/* ---------- colours: one for each thing, as long as the page is open, whatever is added ---------- */

const painted = new Map();
function paint(what, ids) {
  if (!painted.has(what)) painted.set(what, new Map());
  const mine = painted.get(what), top = new Set(ids);
  for (const id of [...mine.keys()]) if (!top.has(id)) mine.delete(id);
  for (const id of ids) if (!mine.has(id)) { const used = new Set(mine.values()); let n = 1; while (used.has(n)) n++; mine.set(id, n); }
  return id => (mine.has(id) ? slot(mine.get(id)) : slot(0));
}
/** parts of a whole, the biggest in colour and the rest as one. gray: an id that says nothing is known. */
function slices(what, totals, nameOf, gray) {
  const ids = [...totals.keys()].filter(id => totals.get(id) > 0 && id !== gray).sort((a, b) => totals.get(b) - totals.get(a)), shown = enough(ids.map(id => totals.get(id))), top = ids.slice(0, shown), rest = ids.slice(shown), color = paint(what, top);
  const parts = top.map(id => ({ id, name: nameOf(id), color: color(id), total: totals.get(id) }));
  if (rest.length) parts.push({ id: '~rest', name: rest.length === 1 ? nameOf(rest[0]) : `${rest.length} others`, color: slot(0), total: sum(rest.map(id => totals.get(id))) });
  if (totals.get(gray) > 0) parts.push({ id: 'other', name: nameOf(gray), color: 'var(--soft)', total: totals.get(gray) });
  return parts;
}
const tally = (rows, of) => rows.reduce((m, r) => m.set(of(r), (m.get(of(r)) ?? 0) + r.value), new Map());

/* ---------- the parts of the tab ---------- */

/** Sets the balance of one of your accounts to the total of every report. Nothing once that is done. */
function link({ list }) {
  const places = S.accounts.filter(a => !KINDS[a.kind].owed && !a.currency).sort((a, b) => (b.kind === 'securities') - (a.kind === 'securities'));
  if (!places.length || (S.currency ?? 'ILS') !== 'ILS') return null;
  const has = a => x => a.balances.some(b => b.t === x.result.t && Math.abs(b.value - worth(x.result)) < 0.01), days = new Set(list.map(x => x.result.t));
  if (places.some(a => list.every(has(a)))) return null;
  const used = places.find(a => list.some(has(a))); // set before, and reports were added since
  const pick = h('select', { class: 'field', 'aria-label': 'Account' }, places.map(a => h('option', { value: a.id, selected: a === used }, a.name)));
  return h('form', { class: 'notice', onsubmit: e => {
    e.preventDefault();
    const a = places.find(p => p.id === pick.value);
    changeAccounts(c => { c.balances[a.id] = [...(c.balances[a.id] || []).filter(b => !days.has(b.t)), ...list.map(x => ({ t: x.result.t, value: worth(x.result) }))]; }, `${a.name} now has the balance of ${count(list.length, 'report')}.`);
  } }, used ? 'Newer reports are not in your totals yet. Use them all as the balance of' : 'These reports are not in your totals yet. Use them as the balance of', pick, h('button', { class: 'btn' }, 'Use'));
}

function notices(q) {
  const newest = q.list.at(-1).result, bad = checksOf(newest).filter(c => !c.good), gaps = missing(q.list.map(x => x.result));
  return [link(q),
    bad.length > 0 && h('div', { class: 'notice alert' }, `Check the report of ${day(newest.t)} against the PDF: ${bad.map(c => c.text.charAt(0).toLowerCase() + c.text.slice(1)).join('; ')}.`),
    gaps.length > 0 && h('div', { class: 'notice' }, `No report for ${gaps.slice(0, 12).map(b => b.label).join(', ')}${gaps.length > 12 ? ` and ${gaps.length - 12} more months` : ''}. Dividends and trades from then are not counted until you add it.`)];
}

/** Where the prices come from: the switch, how old they are, and the tickers. */
function livePanel(q) {
  const t = q.list.at(-1).result.t;
  if (!canAsk) return notice('live-local', {}, `Prices are from the report of ${day(t)}. For today’s prices, run the dashboard on your own computer: this page is not allowed to contact any other address. What you added here does not move there by itself.`, runLocally());
  if (!isLive()) return notice('live-off', {}, `Prices are from the report of ${day(t)}. Today’s prices need requests outside the dashboard, which are off.`,
    h('button', { type: 'button', class: 'btn', onclick: allowOutside }, 'Turn on live prices…'));
  const off = h('button', { type: 'button', class: 'link', onclick: blockOutside }, 'Turn off');
  const rows = q.now.rows.filter(r => !r.due && !r.cash), l = q.live, lost = l ? [...l.odd, ...l.without] : [];
  const at = new Date(live.at).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', hour12: false });
  const says = !l ? (live.busy || !live.tried ? 'Getting live prices…' : 'Live prices could not be fetched, so these are the report’s. The dashboard tries again by itself.')
    : `Yahoo Finance prices${l.day ? ` of ${day(l.day)}` : ''}, fetched at ${at}, with the quantities in the report of ${day(t)}. ${live.failed ? 'Some could not be fetched. ' : ''}${lost.length ? `${count(lost.length, 'holding')} of ${rows.length} ${lost.length === 1 ? 'has' : 'have'} no live price and ${lost.length === 1 ? 'keeps' : 'keep'} the report’s.` : ''}`;
  const why = r => (l?.odd.some(x => idOf(x) === idOf(r)) ? 'the price is far from the report’s: another security?' : !symbolFor(r) ? 'type its ticker' : l?.without.some(x => idOf(x) === idOf(r)) ? 'no price found' : '');
  const isLost = r => lost.some(x => idOf(x) === idOf(r));
  const field = r => h('label', { class: 'sector' }, h('span', { class: 'nm' }, bdi(r.name || r.no), why(r) && h('small', { class: 'muted' }, ` ${why(r)}`)), h('input', { class: 'field', value: symbolFor(r) ?? '', placeholder: 'Ticker', 'aria-label': `Ticker of ${r.name}`, spellcheck: false, autocomplete: 'off', onchange: e => {
    const to = e.target.value.trim().toUpperCase();
    if (to && !isSymbol(to)) { e.target.setCustomValidity('A ticker as Yahoo Finance writes it, such as KO, BRK-B or TEVA.TA'); e.target.reportValidity(); return; }
    e.target.blur(); S.tickersOpen = true;
    changeAccounts(c => { c.symbols ??= {}; if (to) c.symbols[idOf(r)] = to; else delete c.symbols[idOf(r)]; }, to ? `${r.name} is ${to}.` : `The ticker of ${r.name} is worked out from its name.`);
  }, oninput: e => e.target.setCustomValidity('') }));
  return h('div', { class: 'notice live' }, h('span', {}, says), off,
    h('details', { open: Boolean(S.tickersOpen), ontoggle: e => { S.tickersOpen = e.target.open; } }, h('summary', {}, lost.length && l ? 'Fix the missing tickers' : 'Tickers'), h('div', { class: 'sectors' }, [...rows].sort((a, b) => isLost(b) - isLost(a) || b.value - a.value).map(field))));
}

/** The report everything is compared with: the one you chose, or the one before the newest. */
export const baseOf = q => q.all.slice(0, -1).find(x => x.result.t === S.span) ?? q.all.at(-2) ?? null;
const since = (q, base) => q.all.slice(q.all.indexOf(base)).map(x => x.result);
const nameOfReport = (q, x) => { const real = q.list, i = real.indexOf(x); return `${day(x.result.t)}${i === real.length - 1 ? ' (newest report)' : i === 0 ? ' (first report)' : i === real.length - 2 && !q.live ? ' (previous report)' : ''}`; };

function figures(q, d) {
  const total = worth(q.now), cash = sum(q.now.rows.filter(r => r.cash).map(r => r.value)), base = baseOf(q), kpi = (label, value, sub, cls = '', tint = '') => h('div', { class: `kpi ${cls}` }, h('div', { class: 'muted' }, label), h('div', { class: `v ${tint}` }, value), h('div', { class: 'd' }, sub));
  const made = base && movers(since(q, base), q.moves), known = made?.filter(r => r.gain !== null), gain = made && sum(known.map(r => r.gain));
  const net = d && sum(d.gross) - sum(d.tax), stocks = q.now.rows.filter(r => Number.isFinite(r.day)), today = sum(stocks.map(r => r.value - r.value / (1 + r.day))), was = sum(stocks.map(r => r.value)) - today;
  return h('div', { class: 'kpis' }, kpi(q.live ? 'Worth now' : 'Worth', ils(total), `${q.live ? 'at live prices' : `on ${day(q.now.t)}`}${q.no ? `, account ${q.no}` : ''}`, 'hero'),
    stocks.length > 0 && kpi('Last trading day', signed(today), `${today > 0 ? '+' : ''}${(today / was * 100).toFixed(1)}% by price${q.live.day ? `, ${day(q.live.day)}` : ''}`, '', tone(today)),
    base && kpi('Gain', signed(gain), `since ${day(base.result.t)}${known.length < made.length ? `, without ${count(made.length - known.length, 'holding')}` : ''}`, '', tone(gain)),
    d && kpi('Dividends', ils(net), `after tax, about ${ils(net / d.months)} a month`),
    kpi('Cash', ils(cash), `${(cash / total * 100).toFixed(1)}% of the account`));
}

const SPLITS = [['holding', 'Holding'], ['sector', 'Sector'], ['type', 'Type'], ['currency', 'Currency']];
const TYPES = { stock: 'Stocks', fund: 'Funds', cash: 'Cash', none: 'Not sorted' };
/** The account divided one way, as parts of a pie: by holding, sector, type or currency. */
export function partsBy(q, way, all = false) {
  const rows = q.now.rows, main = new Map(rows.filter(r => !r.due).map(r => [idOf(r), r])), of = r => main.get(idOf(r)) ?? r, about = r => aboutRow(of(r));
  const currency = new Intl.DisplayNames('en', { type: 'currency' });
  const [pick, nameOf] = {
    holding: [r => (of(r).cash ? 'cash' : idOf(r)), id => (id === 'cash' ? 'Cash' : main.get(id)?.name ?? rows.find(r => idOf(r) === id).name)],
    sector: [r => (of(r).cash ? 'cash' : about(r).sector ?? 'none'), id => SECTORS[id] ?? TYPES[id]],
    type: [r => (of(r).cash ? 'cash' : about(r).type ?? 'none'), id => TYPES[id]],
    currency: [r => of(r).currency ?? 'none', id => (id === 'none' ? 'Not known' : currency.of(id))],
  }[way];
  // For a table there is room for every part.
  if (all) return [...tally(rows, pick)].map(([id, total]) => ({ id, name: nameOf(id), total })).sort((a, b) => b.total - a.total);
  return slices(way, tally(rows, pick), nameOf, 'none');
}
/** What the account is made of, as a pie. */
function madeOf(q) {
  const parts = partsBy(q, S.madeOf), holdings = q.now.rows.filter(r => !r.due && !r.cash).sort((a, b) => b.value - a.value), about = aboutRow, lost = holdings.filter(r => !about(r).sector);
  const choose = r => h('label', { class: 'sector' }, bdi(r.name || r.no), h('select', { class: 'field', onchange: e => {
    const to = e.target.value;
    S.sectorsOpen = true;
    changeAccounts(c => { c.sectors ??= {}; if (to) c.sectors[idOf(r)] = to; else delete c.sectors[idOf(r)]; }, to ? `${r.name} is now in ${SECTORS[to]}.` : `${r.name} is sorted automatically.`);
  } }, h('option', { value: '' }, chosen(idOf(r)) ? 'Work it out' : about(r).sector ? SECTORS[about(r).sector] : 'Choose a sector…'), Object.entries(SECTORS).map(([id, name]) => h('option', { value: id, selected: chosen(idOf(r)) === id }, name))));
  return card(`inv-made-${q.no}`, 'What it is made of', null, {
    tools: [seg('Split by', SPLITS, S.madeOf, v => { S.madeOf = v; })],
    chart: () => h('div', {}, pie({ name: 'What the account is made of', parts, fmt: ils, onPick: S.madeOf === 'holding' ? id => holdings.some(r => idOf(r) === id) && openStock(q.no, id) : null }),
      ['sector', 'type'].includes(S.madeOf) && h('details', { open: Boolean(S.sectorsOpen), ontoggle: e => { S.sectorsOpen = e.target.open; } }, h('summary', {}, lost.length ? `Choose the sector of ${count(lost.length, 'holding')}` : 'Change sectors'), h('div', { class: 'sectors' }, [...lost, ...holdings.filter(r => !lost.includes(r))].map(choose)))),
  });
}

const ARROW = { up: '▲', down: '▼', flat: '▬' };
/** Every holding on one line: what it is worth, and what it did since the report chosen above. */
function holdings(q) {
  const base = baseOf(q), moved = new Map((base ? movers(since(q, base), q.moves) : []).map(r => [r.id, r])), total = worth(q.now), due = tally(q.now.rows.filter(r => r.due), idOf);
  const rows = q.now.rows.filter(r => !r.due).map(r => ({ ...r, id: idOf(r), move: moved.get(idOf(r)) }));
  for (const m of moved.values()) if (m.gone) rows.push({ id: m.id, no: m.id, name: m.name, value: 0, quantity: null, price: null, move: m, gone: true });
  const before = movers(q.all.map(x => x.result), q.moves).filter(m => m.gone && !rows.some(r => r.id === m.id));
  const of = w => rows.filter(r => r.move?.way === w).length, widest = Math.max(1, ...rows.map(r => Math.abs(r.move?.gain ?? 0))), lost = rows.some(r => r.move && r.move.gain === null);
  const get = (r, k) => ({ name: r.name, value: r.value, quantity: r.cash ? -1 : r.quantity ?? -1, day: r.day ?? -Infinity, price: r.move?.price ?? -Infinity, gain: r.move?.gain ?? -Infinity })[k];
  const said = base && ['up', 'down', 'flat'].filter(of).map(w => `${of(w)} ${w === 'flat' ? 'within 1%' : w}`).join(', '), dates = q.all.slice(0, -1).reverse();
  return card(`inv-holdings-${q.no}`, 'Holdings', base ? `${said || 'No price changes'} since ${day(base.result.t)}` : 'Add an earlier report to see what went up and down', {
    tools: base ? [h('label', { class: 'inline' }, 'Compare with ', h('select', { class: 'field', onchange: e => { S.span = +e.target.value; renderView(); } }, dates.map(x => h('option', { value: x.result.t, selected: x === base }, nameOfReport(q, x)))))] : [],
    chart: () => h('div', {}, h('div', { class: 'scroll' }, h('table', {}, sortable('inv', [['name', 'Holding'], ['value', 'Worth', 1], [null, 'Share', 1], ['quantity', 'Quantity', 1], [null, 'Price', 1], ...(q.live ? [['day', 'Last day', 1]] : []), ...(base ? [['price', 'Price change', 1], ['gain', 'Gain', 1], [null, '']] : [])]),
      h('tbody', {}, sorted(rows, 'inv', get).map(r => {
        const m = r.move, sector = r.cash ? 'Cash' : SECTORS[aboutRow(r).sector], notes = [sector, r.gone ? 'sold' : m?.isNew && 'new', due.get(r.id) && `${ils(due.get(r.id), 2)} on the way`].filter(Boolean).join(' · ');
        return h('tr', { class: 'row' }, h('td', { class: 'grow' }, r.cash ? bdi(r.name || r.no) : stockLink(q.no, r.id, r.name || r.no), notes && h('div', { class: 'muted' }, notes)), num(r.gone ? '–' : ils(r.value)), num(r.gone ? '' : `${(r.value / total * 100).toFixed(1)}%`), num(r.quantity === null ? '' : plain(r.quantity, 0)), num(r.price === null || r.cash ? '' : r.currency ? money(r.price / 100, 2, r.currency) : plain(r.price)),
          ...(q.live ? [num(Number.isFinite(r.day) ? `${r.day > 0 ? '+' : ''}${(r.day * 100).toFixed(1)}%` : r.gone || r.cash ? '' : '–', Number.isFinite(r.day) && Math.abs(r.day) >= 0.0005 ? (r.day > 0 ? 'down' : 'up') : 'muted')] : []),
          ...(!base ? [] : !m ? [h('td'), h('td'), h('td')] : [num(m.price === null ? '–' : `${ARROW[m.way]} ${m.price > 0 ? '+' : ''}${(m.price * 100).toFixed(1)}%`, { up: 'down', down: 'up' }[m.way] ?? 'muted'), num(m.gain === null ? 'not known' : signed(m.gain), tone(m.gain)),
            h('td', { class: 'mini' }, m.gain !== null && h('span', { class: 'mid' }, h('i', { class: m.gain < 0 ? 'neg' : 'pos', style: { width: `${Math.abs(m.gain) / widest * 50}%` } })))]));
      })))),
    before.length > 0 && h('p', {}, 'Sold earlier: ', before.map((m, i) => [i > 0 && ', ', stockLink(q.no, m.id, m.name)])),
    base && h('p', { class: 'muted' }, 'Gain is in shekels, without money you paid in or took out, and without dividends. It moves with the exchange rate too.', lost && ' "Not known" means the quantity changed and no transaction says why: a report may be missing, or the shares were split.')),
  });
}

const TAX = `${GAINS_TAX * 100}%`;
export const pct = v => `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`;
/** The reports the total return runs over: from the one chosen, or the first. */
export function returnOver(q) {
  const from = q.all.slice(0, -1).find(x => x.result.t === S.ret.from) ?? q.all[0];
  return { from, reports: since(q, from), of: (id, reports = since(q, from)) => totalReturn(reports, q.moves, { id, cpi: live.cpi }) };
}
/** Everything your holdings made: price, exchange rate, dividends, less tax and inflation, for one of them or all. */
function returnCard(q) {
  if (q.all.length < 2) return null;
  const o = S.ret, { from, reports, of } = returnOver(q), all = movers(reports, q.moves), id = all.some(r => r.id === o.id) ? o.id : null, r = of(id), res = resultOf(r, o), known = live.cpi.at(-1).t;
  const tick = (key, label) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o[key], onchange: e => { o[key] = e.target.checked; renderView(); } }), label);
  const lines = [['Price', r.price], ['Exchange rate', r.fx, 'the shekel against the currency it trades in'], o.div && ['Dividends', r.gross], o.div && o.tax && ['Tax kept from dividends', -r.kept, 'as in the reports'], o.tax && ['Tax on the gain', -r.tax, `estimate: ${TAX} of it, sold or not, losses counted against gains`], o.real && ['Inflation', -r.inflation, 'what your money had to grow by to buy the same']].filter(Boolean);
  const widest = Math.max(1, ...lines.map(l => Math.abs(l[1]))), options = [...all].sort((a, b) => (b.value - a.value) || a.name.localeCompare(b.name));
  const steps = reports.map((x, i) => (i ? of(id, reports.slice(0, i + 1)) : null)), plainWay = { div: true, tax: false, real: false }, extra = o.tax || o.real || !o.div;
  const columns = reports.map(x => ({ key: x.t, label: x.live ? `Now, ${day(x.t)}` : day(x.t), tick: x.live ? 'Now' : day(x.t).split(' ').slice(1).join(' ') }));
  const series = [{ id: 'yours', name: ['Return', o.div ? 'with dividends' : 'without dividends', o.tax && 'after tax', o.real && 'after inflation'].filter(Boolean).join(', '), color: slot(1), width: 2.5, values: steps.map(s => (s ? resultOf(s, o).total : 0)) }, ...(extra ? [{ id: 'plain', name: 'Everything, before tax and inflation', color: slot(0), values: steps.map(s => (s ? resultOf(s, plainWay).total : 0)) }] : [])];
  return card(`inv-return-${q.no}`, 'Total return', `${day(reports[0].t)} to ${q.live ? 'now' : day(reports.at(-1).t)}, in shekels`, {
    tools: [h('label', { class: 'inline' }, h('span', { class: 'muted' }, 'Of '), h('select', { class: 'field', 'aria-label': 'Holding', onchange: e => { o.id = e.target.value || null; renderView(); } }, h('option', { value: '' }, 'All holdings'), options.map(m => h('option', { value: m.id, selected: m.id === id }, `${m.name}${m.gone ? ' (sold)' : ''}`)))),
      h('label', { class: 'inline' }, h('span', { class: 'muted' }, 'Since '), h('select', { class: 'field', 'aria-label': 'Since', onchange: e => { o.from = +e.target.value; renderView(); } }, q.all.slice(0, -1).map(x => h('option', { value: x.result.t, selected: x === from }, nameOfReport(q, x)))))],
    chart: () => h('div', {},
      h('div', { class: 'ticks', role: 'group', 'aria-label': 'What to count' }, tick('div', 'Dividends'), tick('tax', `After tax (${TAX})`), tick('real', 'After inflation')),
      !r.known.length ? h('p', { class: 'muted' }, 'Not known: the quantity changed and no transaction says why. A report may be missing, or the shares were split.') : [
        h('div', { class: 'two return' }, h('div', {},
          h('div', { class: 'kpi' }, h('div', { class: `v ${tone(res.total)}` }, signed(res.total), res.share !== null && h('span', {}, ` ${pct(res.share)}`)), h('div', { class: 'd' }, res.year !== null ? `${pct(res.year)} a year` : res.share !== null ? 'over the whole time, not a year' : '')),
          h('table', { class: 'agree' }, h('tbody', {}, lines.map(([name, v, why]) => h('tr', { class: 'row' }, h('td', { class: 'grow' }, name, why && h('div', { class: 'muted' }, why)), h('td', { class: 'mini' }, h('span', { class: 'mid' }, Math.abs(v) >= 0.5 && h('i', { class: v < 0 ? 'neg' : 'pos', style: { width: `${Math.abs(v) / widest * 50}%` } }))), num(signed(v), tone(v))))),
            h('tbody', {}, h('tr', { class: 'total' }, h('td', {}, 'Total'), h('td', { class: 'mini' }), num(signed(res.total)))))),
        h('div', {}, legend(series, { lines: true }), plot({ name: 'Total return over time', kind: 'lines', columns, series, fmt: v => signed(v), axis, height: 250 }))),
        h('p', { class: 'muted' }, [r.lost.length && `Left out, because a change in quantity is not explained: ${r.lost.map(m => m.name).join(', ')}.`, q.live && o.div && 'Dividends since the newest report are not known yet.', o.real && (known < reports.at(-1).t ? `Inflation is known up to ${day(known)}; after that it is taken as none.` : null), o.tax && 'The bank works the tax out exactly, from what you paid when you bought.'].filter(Boolean).join(' '))]),
    table: () => h('div', {}, table([['Holding'], ['Price', 1], ['Exchange rate', 1], ['Dividends', 1], ['Tax', 1], ['Inflation', 1], ['Total', 1], ['Return', 1]], all.map(m => ({ m, r: of(m.id) })).map(x => ({ ...x, res: x.r.known.length ? resultOf(x.r, o) : null })).sort((a, b) => (b.res?.total ?? -Infinity) - (a.res?.total ?? -Infinity)).map(({ m, r: k, res: e }) => h('tr', { class: 'row' }, h('td', { class: 'grow' }, stockLink(q.no, m.id, m.name), m.gone && h('span', { class: 'muted' }, ' sold')),
      ...(!e ? [h('td', { colspan: '5' }), num('not known', 'muted'), h('td')] : [num(signed(k.price)), num(signed(k.fx)), num(o.div ? signed(k.gross) : '–'), num(o.tax ? signed(-k.tax - (o.div ? k.kept : 0)) : '–'), num(o.real ? signed(-k.inflation) : '–'), num(signed(e.total), tone(e.total)), num(e.share === null ? '' : pct(e.share), tone(e.total))])))),
      h('p', { class: 'muted' }, 'The same choices as in the chart. Tax is worked out for each holding alone here, so it can add up to more than for all of them together.')),
  });
}

/** The account's worth in each report, by holding. */
function overReports(q) {
  const reports = q.all.map(x => x.result), names = new Map([['cash', 'Cash']]), totals = new Map(), at = reports.map(r => tally(r.rows, x => { const id = x.cash ? 'cash' : idOf(x); if (!x.cash && (!x.due || !names.has(id))) names.set(id, x.name || x.no); return id; }));
  for (const m of at) for (const [id, v] of m) totals.set(id, Math.max(totals.get(id) ?? 0, v));
  const color = paint('holding', slices('holding', tally(q.now.rows, r => (r.cash ? 'cash' : idOf(r))), id => id).map(p => p.id).filter(id => id !== '~rest' && id !== 'other')), top = [...totals.keys()].filter(id => color(id) !== slot(0)).sort((a, b) => totals.get(b) - totals.get(a)), rest = [...totals.keys()].filter(id => !top.includes(id));
  const series = top.map(id => ({ id, name: names.get(id), color: color(id), values: at.map(m => Math.max(0, m.get(id) ?? 0)) }));
  if (rest.length) series.push({ id: '~rest', name: rest.length === 1 ? names.get(rest[0]) : `${rest.length} others`, color: slot(0), values: at.map(m => Math.max(0, sum(rest.map(id => m.get(id) ?? 0)))) });
  const columns = reports.map(r => ({ key: r.t, label: r.live ? `Now, ${day(r.t)}` : day(r.t), tick: r.live ? 'Now' : day(r.t).split(' ').slice(1).join(' ') }));
  const first = reports[0].t - 31 * 864e5, flows = k => sum(q.moves.filter(m => m.kind === k).map(m => Math.abs(putIn([m], first, Infinity)))), [came, went] = [flows('deposit'), flows('withdraw')];
  const put = came || went ? `In these reports you put in ${ils(came)} from your main account and took back ${ils(went)}. Neither counts as a gain.` : null;
  return card(`inv-worth-${q.no}`, 'Worth over time', `In each report${q.live ? ' and now' : ''}, by holding`, {
    chart: () => h('div', {}, legend(series), plot({ name: 'Worth of the investment account', columns, series, fmt: ils, axis }), put && h('p', { class: 'muted' }, put)),
    table: () => h('div', {}, table([['Report'], ['Worth', 1], ['Change', 1], ['You put in', 1], ['Made by holdings', 1], ['The rest', 1]], worths(reports, q.moves, worth).map(s => h('tr', { class: 'row' }, h('td', {}, q.live && s.t === q.now.t ? `Now, ${day(s.t)}` : day(s.t)), num(ils(s.worth)), num(s.change === null ? '' : signed(s.change)), num(s.put === null ? '' : signed(s.put)), num(s.change === null ? '' : s.made === null ? 'not known' : signed(s.made)), num(s.made === null ? '' : signed(s.change - s.put - s.made)))).reverse()),
      h('p', { class: 'muted' }, 'You put in: from your main account, less what went back to it. The rest is dividends, interest, fees and tax.')),
  });
}

/** Dividends month by month, and who paid them. */
function dividendCards(q, d) {
  const net = d.gross.map((g, i) => g - d.tax[i]), series = [{ id: 'net', name: 'After tax', color: slot(1), values: net.map(v => Math.max(0, v)) }, { id: 'tax', name: 'Tax kept', color: slot(2), values: d.tax.map(v => Math.max(0, v)) }];
  const who = new Map(d.payers.map(p => [p.name, p.gross]));
  return h('div', { class: 'two' },
    card(`inv-div-${q.no}`, 'Dividends by month', `${ils(sum(d.gross))} in all, ${ils(sum(net))} after tax. In shekels, at the rate of each day`, {
      chart: () => h('div', {}, legend(series), plot({ name: 'Dividends by month', columns: d.columns, series, fmt: v => ils(v, 2), axis, height: 240, shade: d.gaps.size ? d.columns.map(c => d.gaps.has(c.key)) : undefined })),
      table: () => table([['Month'], ['Dividends', 1], ['Tax kept', 1], ['After tax', 1]], d.columns.map((c, i) => h('tr', { class: 'row' }, h('td', {}, c.label, d.gaps.has(c.key) && h('span', { class: 'muted' }, ' no report')), num(ils(d.gross[i], 2)), num(ils(d.tax[i], 2)), num(ils(net[i], 2)))).reverse()),
    }),
    card(`inv-payers-${q.no}`, 'Who paid', 'Before tax, in all the reports', {
      chart: () => pie({ name: 'Who paid the dividends', parts: slices('payer', who, id => id), fmt: ils }),
      table: () => table([['Security'], ['Times', 1], ['Dividends', 1], ['Tax kept', 1]], d.payers.map(p => h('tr', { class: 'row' }, h('td', { class: 'grow' }, bdi(p.name)), num(String(p.times)), num(ils(p.gross, 2)), num(ils(p.tax, 2))))),
    }));
}

/** Every line of the reports, with what it is and whose it is: both can be put right here. */
function linesCard(q) {
  if (!q.moves.length) return null;
  const o = S.lines, reports = q.list.map(x => x.result), whose = payersOf(reports), open = q.moves.filter(m => isOpen(m, whose)), all = o.all ?? !open.length, list = all ? q.moves : open;
  const names = new Map(reports.flatMap(r => r.rows.filter(x => !x.due && !x.cash && x.no).map(x => [idOf(x), x.name || x.no]))), options = [...names].sort((a, b) => a[1].localeCompare(b[1]));
  const set = (m, what, to, said) => {
    const paid = x => ['dividend', 'withheld'].includes(x.kind), by = !o.alike ? 'one' : what === 'of' && paid(m) ? 'payer' : 'like', key = keysOf(m.was ?? m)[by];
    const same = o.alike ? q.moves.filter(x => keysOf(x.was ?? x)[by] === key && (by !== 'payer' || paid(x))) : [m], n = same.length;
    changeAccounts(c => {
      const lines = c.lines ??= {}, put = k => { const v = { ...lines[k] }; if (to) v[what] = to; else delete v[what]; if (Object.keys(v).length) lines[k] = v; else delete lines[k]; };
      put(key);
      // A choice for all of them replaces those made one by one; undoing one line undoes what covers it.
      if (o.alike) for (const x of same) { const k = keysOf(x.was ?? x); for (const old of [k.one, k.like]) if (old !== key && lines[old]) { delete lines[old][what]; if (!Object.keys(lines[old]).length) delete lines[old]; } }
    }, `${n === 1 ? 'This line is' : `${n} lines like it are`} ${said}`);
  };
  const pick = (label, value, opts, change) => h('select', { class: 'field', 'aria-label': label, onchange: e => change(e.target.value, e.target.selectedOptions[0].textContent) }, opts.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
  return card(`inv-lines-${q.no}`, 'Transactions', open.length ? `${count(open.length, 'line')} of ${q.moves.length} ${open.length === 1 ? 'needs' : 'need'} a look: not recognised, or a dividend of no holding` : `${count(q.moves.length, 'line')}, all of them understood`, {
    tools: [seg('Lines shown', [[false, `Need a look (${open.length})`], [true, 'All']], all, v => { o.all = v; o.show = 50; })],
    chart: () => h('div', { class: 'lines' },
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o.alike, onchange: e => { o.alike = e.target.checked; } }), 'Change every line like it too, in later reports as well'),
      list.length ? table([['Date'], ['In the report'], ['Quantity', 1], ['Money', 1], ['What it is'], ['Holding']], list.slice(0, o.show).map(m => {
        const raw = m.was ?? m, cash = moneyOf(m), mine = m.placed && idOf(m) === idOf(raw) && !names.has(idOf(m)) ? NO_HOLDING : ['buy', 'sell'].includes(m.kind) ? idOf(m) : whose(m).id, has = mine === NO_HOLDING || names.has(mine);
        return h('tr', { class: 'row' }, h('td', { class: 'when' }, day(m.date)), h('td', { class: 'grow' }, bdi(raw.name || raw.no || '–'), h('div', { class: 'muted' }, bdi(raw.type))), num(isMoney(m) ? '' : plain(Math.abs(m.quantity), 0)), num(cash ? money(cash.v, 2, cash.currency ?? 'ILS') : ''),
          h('td', {}, pick(`What the line of ${day(m.date)} is`, m.sorted || m.kind !== 'other' ? m.kind : '', [...(m.sorted ? [['', 'Work it out']] : m.kind === 'other' ? [['', 'Choose…']] : []), ...LINE_KINDS.map(k => [k, KIND[k] ?? 'Something else'])], (v, t) => set(m, 'kind', v, v ? `now “${t}”.` : 'sorted automatically.'))),
          h('td', {}, ['interest', 'charged', 'deposit', 'withdraw'].includes(m.kind) ? '' : pick(`Holding of the line of ${day(m.date)}`, has ? mine : '', [...(m.placed ? [['', 'Work it out']] : has ? [] : [['', 'Choose…']]), ...options, [NO_HOLDING, 'None of these']], (v, t) => set(m, 'of', v, !v ? 'placed automatically.' : v === NO_HOLDING ? 'of no holding here.' : `now under ${t}.`))));
      })) : h('p', { class: 'muted' }, 'Nothing needs a look.'),
      list.length > o.show && h('button', { type: 'button', class: 'btn more', onclick: () => { o.show += 100; renderView(); } }, `Show more (${list.length - o.show} left)`)),
  });
}

/** How well each report was read. */
function fine(q) {
  return h('section', { class: 'card', 'aria-label': 'Details' },
    h('details', {}, h('summary', {}, 'How well the reports were read'), [...q.list].reverse().map(x => { const bad = checksOf(x.result).filter(c => !c.good); return h('p', { class: 'muted' }, `${bad.length ? '✗' : '✓'} ${day(x.result.t)}: ${bad.length ? bad.map(c => c.text).join('; ') : 'everything that can be checked is right'}`); })));
}

export function investmentsView() {
  const all = investments();
  if (!all.length) return [h('section', { class: 'card' }, h('h2', {}, 'No investment reports yet'), h('p', {}, 'Add your broker’s monthly reports (PDF), as many as you have. You will see what each holding is doing, what the account is made of, and your dividends.'), h('button', { type: 'button', class: 'btn primary more', onclick: () => $('file').click() }, 'Add reports'))];
  refreshLive();
  return all.flatMap(one => {
    const q = withLive(one), reports = q.list.map(x => x.result), found = dividends(reports, q.moves), gaps = new Set(missing(reports).map(b => b.key)), d = found && { ...found, gaps, months: found.columns.filter(c => !gaps.has(c.key)).length };
    return [livePanel(q), ...notices(q), figures(q, d), madeOf(q), holdings(q), returnCard(q), q.all.length > 1 && overReports(q), d && dividendCards(q, d), linesCard(q), fine(q)].filter(Boolean);
  });
}

/** One line in the Accounts tab that leads here. */
export const investmentLines = () => investments().map(q => h('div', { class: 'notice' }, `Investment account${q.no ? ` ${q.no}` : ''}: ${ils(worth(q.now))} in the report of ${day(q.now.t)}.`, h('button', { type: 'button', class: 'link', onclick: () => go('investments') }, 'See investments')));
