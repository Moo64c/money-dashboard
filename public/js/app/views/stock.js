// The window of one holding: its price with your trades on it, how it stands now, and everything you did with it.
import { DAY, day, sum } from '../../analyze.js';
import { priceChart } from '../../charts.js';
import { bdi, h, hideTip } from '../../dom.js';
import { GAINS_TAX, inShekels, payersOf } from '../../portfolio.js';
import { SECTORS } from '../../sectors.js';
import { fits, lastYear, paidWhile, priceOn, storyOf } from '../../stock.js';
import { allowOutside, canAsk, runLocally } from '../outside.js';
import { historyOf, isLive, symbolFor, withLive } from '../live.js';
import { idOfRow, investments, worth } from '../reports.js';
import { $, S, count, money } from '../state.js';
import { KIND, aboutRow, ils, num, pct, signed, tone } from './investments.js';

const BUY = { color: 'var(--good)', shape: 'up' }, SELL = { color: 'var(--bad)', shape: 'down' }, PAID = { color: 'var(--s4)', shape: 'dot' };
const SPANS = [['mine', 'Since your first report'], ['6m', '6 months', 183], ['1y', '1 year', 365], ['5y', '5 years', 5 * 366]];
const plain = v => Math.abs(v).toLocaleString('en', { maximumFractionDigits: 2 });

/** The name of a holding, as a button that opens its window. */
export const stockLink = (no, id, name) => h('button', { type: 'button', class: 'link', title: 'Its price, and what you did with it', onclick: () => openStock(no, id) }, bdi(name));

let showing = 0;
export function openStock(no, id) {
  const d = $('dialog'), mine = ++showing;
  let asked = null, got = null;
  const draw = () => {
    hideTip();
    const q = withLive(investments().find(x => x.no === no)), real = q.list.map(x => x.result), row = storyOf(id, real, q.moves).row, symbol = row && symbolFor(row);
    if (!row) return;
    if (isLive() && symbol && asked !== symbol) {
      asked = symbol; got = null;
      historyOf(symbol).then(r => { got = r; if (showing === mine && d.open) draw(); });
    }
    const focus = [...d.querySelectorAll('button')].findIndex(b => b === document.activeElement);
    d.replaceChildren(body(q, id, symbol, got, draw, () => d.close()));
    if (focus >= 0) d.querySelectorAll('button')[focus]?.focus();
  };
  d.onclose = () => { d.onclose = null; showing++; hideTip(); };
  draw();
  if (!d.open) d.showModal();
  d.scrollTop = 0;
}

function body(q, id, symbol, got, draw, close) {
  const real = q.list.map(x => x.result), all = q.all.map(x => x.result), first = storyOf(id, real, q.moves), known = r => storyOf(id, all, q.moves, r);
  const history = got?.history && fits(got.history, first.reported) ? got.history : null, story = known(history?.splits);
  const { row, gone, trades, paid, average, gains } = story, now = q.now.rows.find(r => !r.due && !r.cash && idOfRow(r) === id), name = row.name || id, code = row.currency;
  const cost = (v, c = code) => (c ? money(v / 100, 2, c) : plain(v)), points = history?.points ?? [...first.reported, ...(q.live && now?.price ? [{ t: q.now.t, price: now.price }] : [])], end = points.at(-1);
  const change = now?.day ?? (history ? end.price / history.points.at(-2).price - 1 : null), sector = SECTORS[aboutRow(row).sector], year = history && lastYear(history);
  const kpi = (label, value, sub, tint = '') => h('div', { class: 'kpi' }, h('div', { class: 'muted' }, label), h('div', { class: `v ${tint}` }, value), h('div', { class: 'd' }, sub));

  const net = sum(paid.map(m => (m.kind === 'dividend' ? 1 : -1) * Math.abs(inShekels(m)))), gross = sum(paid.filter(m => m.kind === 'dividend').map(inShekels)), sold = trades.findLast(m => m.kind === 'sell');
  const tiles = h('div', { class: 'kpis' },
    end && kpi(history || !gone ? 'Price' : 'Last known price', cost(end.price), [Number.isFinite(change) && `${pct(change)} on the last day`, !history && !Number.isFinite(now?.day) && `in the report of ${day(first.reported.at(-1)?.t ?? real.at(-1).t)}`].filter(Boolean).join(', ') || null, ''),
    gone ? kpi('You hold', 'None', sold ? `sold ${day(sold.t)}` : 'no longer in the reports') : kpi('You hold', ils(now.value), `${count(now.quantity, 'share')}, ${(now.value / worth(q.now) * 100).toFixed(1)}% of the account`),
    average !== null && kpi('Average price you paid', cost(average), [end && `today’s price is ${Math.abs(end.price / average * 100 - 100).toFixed(1)}% ${end.price >= average ? 'higher' : 'lower'}`, !story.whole && `older shares counted at their price on ${day(real[0].t)}`].filter(Boolean).join(', ')),
    gains && !gone && kpi('Unrealized gain', signed(gains.unrealized.gain), [gains.unrealized.cost > 0.5 && pct(gains.unrealized.gain / gains.unrealized.cost), `${signed(gains.unrealized.gain - gains.unrealized.tax)} after tax`].filter(Boolean).join(', '), tone(gains.unrealized.gain)),
    gains?.realized.shares > 0 && kpi('Realized gain', signed(gains.realized.gain), [gains.realized.cost > 0.5 && pct(gains.realized.gain / gains.realized.cost), `${signed(gains.realized.gain - gains.realized.tax)} after tax`].filter(Boolean).join(', '), tone(gains.realized.gain)),
    year && kpi(year.whole ? 'Range of the last year' : 'Range so far', `${cost(year.low)} – ${cost(year.high)}`, `now ${Math.round(year.place * 100)}% of the way up${year.yield > 0 ? `, pays ${(year.yield * 100).toFixed(1)}% a year in dividends` : ''}`));

  // Dividends that should be here and are not are said, with the names that could not be placed.
  const due = history && !paid.some(m => m.kind === 'dividend') ? paidWhile(history, first, real[0].t, real.at(-1).t) : 0, whose = payersOf(real), strangers = due ? [...new Set(q.moves.filter(m => m.kind === 'dividend' && !m.placed && !whose(m).id).map(m => whose(m).name))] : [];
  const missed = due ? `Yahoo lists ${count(due, 'dividend')} while you held it, but none in the reports is matched to it.${strangers.length ? ` Not matched to any holding: ${strangers.join(', ')}. You can say whose they are under Transactions in the Investments tab.` : ''}` : null;
  const begin = Math.min(real[0].t, ...trades.map(m => m.t)), spans = history ? SPANS : SPANS.slice(0, 1), span = spans.find(s => s[0] === S.stock) ?? spans[0];
  const from = span[0] === 'mine' ? begin - 30 * DAY : end.t - span[2] * DAY, shown = points.filter(p => p.t >= from), to = shown.at(-1)?.t;
  const near = (m, price) => ({ t: m.t ?? m.date, price });
  const marks = [
    ...trades.filter(m => m.at).map(m => ({ ...near(m, m.at), ...(m.kind === 'buy' ? BUY : SELL), name: `${KIND[m.kind]} ${plain(m.quantity)}`, value: `at ${cost(m.price, m.currency)}`, more: m.made && [{ name: story.whole ? 'Your average then' : 'Average cost then', value: cost(m.made.average, m.currency) }, { name: m.made.gain < 0 ? 'Realized loss' : 'Realized gain', value: onSale(m) }] })),
    ...paid.filter(m => m.kind === 'dividend').map(m => ({ ...near(m, between(points, m.date)), ...PAID, name: 'Dividend', value: money(m.quantity, 2, m.currency ?? 'ILS') })),
  ].filter(m => m.price && m.t >= from && m.t <= to + 3 * DAY);
  const has = x => marks.some(m => m.shape === x.shape), key = [['Price', { color: 'var(--s1)', line: true }], has(BUY) && ['Bought', BUY], has(SELL) && ['Sold', SELL], has(PAID) && ['Dividend', PAID], average !== null && ['Average price you paid', { color: 'var(--ink-2)', line: true }]].filter(Boolean);
  const grew = shown.length > 1 ? shown.at(-1).price / shown[0].price - 1 : null;
  const why = history ? null : !canAsk ? 'This is the price in each report. For the price of every day, run the dashboard on your own computer.' : !isLive() ? 'This is the price in each report. The price of every day needs requests outside the dashboard, which are off.'
    : !symbol ? `This is the price in each report. ${gone ? 'Its ticker is not known.' : 'For the price of every day, type its ticker above the figures in the Investments tab.'}` : !got ? 'Getting the price of every day…'
      : got.history ? `Yahoo’s ${symbol} is far from the prices in your reports, so it is probably another security. This is the price in each report.${gone ? '' : ' You can change the ticker in the Investments tab.'}`
        : got.none ? `Yahoo knows no ${symbol}. This is the price in each report.${gone ? '' : ' You can change the ticker in the Investments tab.'}` : 'The price of every day could not be fetched, so this is the price in each report. Open this again in a minute.';

  const rows = [...trades.map(m => ({ t: m.t, what: KIND[m.kind], quantity: m.quantity, price: m.price, currency: m.currency, amount: m.cost === null ? null : -m.cost, since: m.at && end && end.t > m.t ? end.price / m.at - 1 : null, made: m.made && { text: onSale(m), gain: m.made.gain } })),
    ...paid.map(m => ({ t: m.date, what: KIND[m.kind], amount: m.quantity, currency: m.currency }))].sort((a, b) => b.t - a.t);
  return h('div', { class: 'stock' },
    h('header', {}, h('div', {}, h('h2', {}, bdi(name)), h('p', { class: 'muted' }, [symbol, sector, gone && 'sold'].filter(Boolean).join(' · '))), h('button', { type: 'button', class: 'btn', onclick: close }, 'Close')),
    tiles,
    h('div', { class: 'above' }, h('div', { class: 'seg', role: 'group', 'aria-label': 'Time shown' }, spans.length > 1 && spans.map(([k, label]) => h('button', { type: 'button', 'aria-pressed': String(k === span[0]), onclick: () => { S.stock = k; draw(); } }, label))),
      grew !== null && h('span', { class: 'muted' }, `${pct(grew)} from ${day(shown[0].t)} to ${day(to)}`)),
    shown.length > 1 ? [h('div', { class: 'legend' }, key.map(([t, x]) => h('span', { class: 'k' }, x.line ? h('i', { class: 'ln', style: { background: x.color } }) : h('b', { class: 'mark', style: { color: x.color }, 'aria-hidden': 'true' }, { up: '▲', down: '▼', dot: '●' }[x.shape]), t))),
      priceChart({ name: `Price of ${name}`, points: shown, marks, level: average, fmt: cost, axis: v => (code ? money(v / 100, 0, code) : plain(v)) })]
      : h('p', { class: 'muted' }, 'The reports have only one price for it, which is too little for a graph.'),
    why && h('p', { class: 'muted', role: 'status' }, why, ' ', !canAsk && runLocally(), canAsk && !isLive() && h('button', { type: 'button', class: 'link', onclick: () => allowOutside().then(() => openStock(q.no, id)) }, 'Turn on live prices…')),
    made(q, story, net, gross),
    h('h3', {}, 'What you did with it'),
    rows.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Date', 'What'].map(t => h('th', {}, t)), ['Quantity', 'Price', 'Price since then', 'Realized', 'Money'].map(t => h('th', { class: 'num' }, t)))),
      h('tbody', {}, rows.map(m => h('tr', { class: 'row' }, h('td', { class: 'when' }, day(m.t)), h('td', { class: 'grow' }, m.what), num(m.quantity === undefined ? '' : plain(m.quantity)), num(m.price ? cost(m.price, m.currency) : ''), num(Number.isFinite(m.since) ? pct(m.since) : '', tone(Number.isFinite(m.since) ? m.since * 1000 : null)), num(m.made?.text ?? '', tone(m.made ? m.made.gain * 1000 : null)), num(m.amount === null ? '' : money(m.amount, 2, m.currency ?? 'ILS')))))))
      : h('p', { class: 'muted' }, 'No trades or dividends in the reports you added.'),
    missed && h('p', { class: 'muted' }, missed),
    h('p', { class: 'muted' }, [`From the reports of ${day(real[0].t)} to ${day(real.at(-1).t)}; what came before or after is not here.`, history?.splits.some(x => x.t > begin) && 'The shares were split since, so the graph shows your old prices in the shares of today; the table shows them as they were.', history && history.points[0].t > begin && `The graph goes back to ${day(history.points[0].t)}.`].filter(Boolean).join(' ')));
}

const onSale = m => `${m.made.gain > 0 ? '+' : ''}${money(m.made.gain, 2, m.currency ?? 'ILS')}${m.made.share === null ? '' : ` (${pct(m.made.share)})`}`;

/** What it made you, sold and not sold, with the tax. */
function made(q, { gains, gone, whole, trades, paid, row }, net, gross) {
  if (!gains) return h('p', { class: 'muted' }, 'What it made you is not known: the trades in the reports do not explain the quantity you hold. A report may be missing.');
  const { realized: r, unrealized: u } = gains, rows = [r.shares > 0 && ['Realized', `${plain(r.shares)} shares sold`, r.gain, r.cost, r.tax], !gone && ['Unrealized', `${plain(u.shares)} shares you hold, if you sold them now`, u.gain, u.cost, u.tax], paid.length > 0 && ['Dividends', 'the tax is what was kept from them', gross, null, gross - net]].filter(Boolean);
  const gain = sum(rows.map(x => x[2])), tax = sum(rows.map(x => x[4])), cost = r.cost + u.cost, fx = r.fx + u.fx;
  const line = ([name, why, g, c, t], cls = 'row') => h('tr', { class: cls }, h('td', { class: 'grow' }, name, why && h('div', { class: 'muted' }, why)), num(signed(g), tone(g)), num(c > 0.5 ? pct(g / c) : '', tone(g)), num(t < 0.5 ? ils(0) : ils(-t)), num(signed(g - t), tone(g - t)));
  return h('section', { 'aria-label': 'What it made you' }, h('h3', {}, 'What it made you'),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, ''), ['Gain', 'On what it cost', `Tax (${GAINS_TAX * 100}%)`, 'After tax'].map(t => h('th', { class: 'num' }, t)))), h('tbody', {}, rows.map(x => line(x)), rows.length > 1 && line(['Total', null, gain, cost, tax], 'total')))),
    h('p', { class: 'muted' }, [Math.abs(fx) >= 0.5 && `The exchange rate ${fx > 0 ? 'added' : 'took away'} ${ils(Math.abs(fx))}, which is counted in these gains.`, !whole && `Shares from before the report of ${day(q.list[0].result.t)} count as bought at its price, as what you paid is not in the reports.`, 'Tax on gains is an estimate. The gain is against your average cost with commission; the bank goes by the first shares bought, so the tax on a sale can differ.'].filter(Boolean).join(' ')));
}

/** The price at a day: that of the day, or on the line between two reports. */
function between(points, t) {
  const on = priceOn(points, t), b = points.findIndex(p => p.t >= t);
  if (b <= 0 || (on && points.length > 40)) return on;
  const [p, q] = [points[b - 1], points[b]];
  return p.price + (q.price - p.price) * (t - p.t) / (q.t - p.t);
}
