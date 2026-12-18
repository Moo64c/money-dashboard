// The Income tab: each source on its own row, when it usually comes, whether this month's came, and what changed.
import { DAY, MONTHS, SCALES, day, groupBy, sum } from '../../analyze.js';
import { sparkline } from '../../charts.js';
import { h } from '../../dom.js';
import { incomeSources, thisMonth } from '../../income.js';
import { CATEGORIES } from '../../lexicon.js';
import { earning, matches, setFilter } from '../filter.js';
import { nothing, renderView } from '../frame.js';
import { S, count, money } from '../state.js';
import { card, payeeLink } from '../ui.js';

const nth = d => `${d}${[11, 12, 13].includes(d) ? 'th' : ['th', 'st', 'nd', 'rd'][d % 10] ?? 'th'}`;
const short = t => { const d = new Date(t); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
const amount = n => money(n, n < 1000 ? 2 : 0);
const MONTH = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const SHOWN = 8; // sources per category before "and N more"

/** How often, and on which day. */
const rhythm = s => (s.regular ? `${s.regular.cadence}${s.day ? `, around the ${nth(s.day)}` : ''}` : s.rows.length === 1 ? 'Once' : 'Now and then');
const pct = c => `${Math.round(Math.abs(c.to / c.from - 1) * 100)}%`;
/** What is worth noticing about a source, as a short tag. */
function status(s, end) {
  if (s.state === 'late') return h('span', { class: 'tag', title: `Usually around ${day(s.next)}` }, `${Math.round((end - s.next) / DAY)} days late`);
  if (s.state === 'stopped') return h('span', { class: 'tag' }, 'Stopped');
  if (s.state === 'new' || (s.regular && s.since >= end - 92 * DAY)) return h('span', { class: 'tag good' }, 'New');
  if (s.change && s.change.at >= end - 365 * DAY) return h('span', { class: s.change.to > s.change.from ? 'down' : 'up', title: `From ${amount(s.change.from)} to ${amount(s.change.to)}, since ${day(s.change.at)}` }, `${s.change.to > s.change.from ? '↑' : '↓'} ${pct(s.change)}`);
  return null;
}

export function incomeView(v) {
  // Late and stopped are measured from the last day of the bank file: card statements say nothing about income.
  const bank = S.tx.reduce((m, x) => (x.isCard ? m : Math.max(m, x.t)), -Infinity), end = Math.min(v.to, Number.isFinite(bank) ? bank : v.to);
  const sources = incomeSources(S.tx.filter(x => x.t <= v.to && matches(x) && earning(x)), { from: v.from, to: v.to, end });
  if (!sources.length) return nothing();
  // A source there from the first month of the files is not new, only older than the files.
  const first = S.tx.reduce((m, x) => (x.isCard ? m : Math.min(m, x.t)), Infinity), fresh = s => s.since > first + 35 * DAY;
  const total = sum(v.income.map(x => x.abs)), live = sources.filter(s => s.regular && s.state !== 'stopped');
  const usual = sum(live.map(s => s.regular.perMonth));
  const now = thisMonth(sources, end), running = SCALES.month.next(now.start) - DAY > end + 2 * DAY;
  const came = sum(now.came.map(q => q.got)), still = sum([...now.due, ...now.late].map(s => s.regular.typical));
  const kpi = (label, value, sub, cls) => h('div', { class: `kpi ${cls || ''}` }, h('div', { class: 'muted' }, label), h('div', { class: 'v' }, value), h('div', { class: 'd' }, sub));

  const month = running && (now.came.length + now.due.length + now.late.length > 0) && card('now', `${MONTH.format(now.start)} so far`, `Regular income that came, is still to come, or is late, as of ${day(end)}${end < v.to ? ', the last day of the bank file' : ''}`, {
    chart: () => h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Source'), h('th', {}, ''), h('th', {}, 'When'), h('th', { class: 'num' }, 'Amount'))),
      h('tbody', {},
        now.late.map(s => h('tr', { class: 'row' }, h('td', { class: 'grow' }, payeeLink(s.payee)), h('td', {}, h('span', { class: 'tag' }, 'Late')), h('td', {}, `Usually around ${short(s.next)}, ${count(Math.round((end - s.next) / DAY), 'day')} ago`), h('td', { class: 'num muted' }, `about ${amount(s.regular.typical)}`))),
        now.due.map(s => h('tr', { class: 'row' }, h('td', { class: 'grow' }, payeeLink(s.payee)), h('td', { class: 'muted' }, 'To come'), h('td', {}, `Around ${short(s.next)}`), h('td', { class: 'num muted' }, `about ${amount(s.regular.typical)}`))),
        now.came.map(({ s, got, on }) => h('tr', { class: 'row' }, h('td', { class: 'grow' }, payeeLink(s.payee)), h('td', { class: 'good' }, 'Came'), h('td', {}, short(on)), h('td', { class: 'num' }, amount(got))))))),
  });

  // One block per category, largest first; inside, one row per source.
  const blocks = [...groupBy(sources, s => s.cat)].map(([cat, list]) => ({ cat, list, total: sum(list.map(s => s.total)) })).sort((a, b) => b.total - a.total);
  const head = h('thead', {}, h('tr', {}, h('th', {}, 'Source'), h('th', {}, 'Usually'), h('th', { class: 'num' }, 'Usual amount'), h('th', { class: 'num' }, 'Last'), h('th', {}, 'Last 12 months'), h('th', {}, ''), h('th', { class: 'num' }, 'In this period')));
  const row = s => h('tr', { class: 'row' }, h('td', { class: 'grow' }, payeeLink(s.payee)), h('td', { class: 'when' }, rhythm(s)),
    h('td', { class: 'num' }, s.regular ? `${s.regular.fixed ? '' : 'about '}${amount(s.regular.typical)}` : ''), h('td', { class: 'num' }, day(s.last)),
    h('td', {}, sparkline(s.history, `Monthly income from ${s.payee.name}, the last 12 months`)), h('td', {}, status(s, end)), h('td', { class: 'num' }, money(s.total)));
  const table = h('div', { class: 'scroll' }, h('table', { class: 'sources' }, head, blocks.map(b => {
    const open = S.open === `income|${b.cat}`, rest = b.list.slice(SHOWN);
    return h('tbody', {}, h('tr', { class: 'g' }, h('td', { colspan: '6' }, h('button', { type: 'button', class: 'link', title: 'See only this category', onclick: () => setFilter({ cats: [b.cat] }) }, CATEGORIES[b.cat].name), h('span', { class: 'muted' }, ` · ${count(b.list.length, 'source')} · ${Math.round(b.total / total * 100) || 0}%`)), h('td', { class: 'num' }, money(b.total))),
      (open ? b.list : b.list.slice(0, SHOWN)).map(row),
      rest.length > 0 && h('tr', {}, h('td', { colspan: '7' }, h('button', { type: 'button', class: 'link muted', onclick: () => { S.open = open ? null : `income|${b.cat}`; renderView(); } }, open ? 'Show fewer' : `and ${count(rest.length, 'more source')}, ${money(sum(rest.map(s => s.total)))}`))));
  })));

  // What changed in the period: raises and cuts, new sources, stopped ones.
  const events = [
    ...sources.filter(s => s.change && s.change.at >= v.from).map(s => ({ t: s.change.at, s, tone: s.change.to > s.change.from ? 'down' : 'up', icon: s.change.to > s.change.from ? '↑' : '↓', text: `${s.change.to > s.change.from ? 'Up' : 'Down'} ${pct(s.change)}, from ${amount(s.change.from)} to ${amount(s.change.to)}` })),
    ...sources.filter(s => s.since >= v.from && fresh(s) && (s.regular || s.state === 'new')).map(s => ({ t: s.since, s, tone: 'down', icon: '+', text: s.regular ? `New: ${s.regular.cadence.toLowerCase()}, about ${amount(s.regular.typical)}` : `New: first paid ${amount(s.rows[0].abs)}` })),
    ...sources.filter(s => s.state === 'stopped' && s.last >= v.from).map(s => ({ t: s.last, s, tone: 'up', icon: '×', text: `Stopped: the last of ${amount(s.regular.typical)} came on ${day(s.last)}` })),
  ].sort((a, b) => b.t - a.t);

  return [
    h('div', { class: 'kpis' },
      kpi('Income', money(total), `${day(v.from)} to ${day(v.to)}`, 'hero'),
      kpi('Per month', money(total / v.months), `from ${count(sources.filter(s => s.period.length).length, 'source')}`),
      kpi('Regular, a month', money(usual), `${count(live.length, 'source')} that repeat${live.length === 1 ? 's' : ''}`),
      running && kpi(`${MONTHS[new Date(now.start).getUTCMonth()]} so far`, money(came), still ? `${money(still)} more is usual by the end` : 'Everything usual has come'),
      kpi('Changes', String(events.length), events.length ? 'raises, cuts, new or stopped' : 'nothing changed in this period')),
    month,
    card('sources', 'Where it comes from', 'Each payer on its own row, with when it usually comes and its last 12 months. Click a name to see its payments.', { chart: () => table }),
    card('changes', 'What changed', 'Raises and cuts that held, new sources and stopped ones, in this period', {
      chart: () => (events.length ? h('ul', { class: 'insights' }, events.map(e => h('li', {}, h('span', { class: `ic ${e.tone}`, 'aria-hidden': true }, e.icon), h('div', {}, payeeLink(e.s.payee), h('p', {}, `${day(e.t)}. ${e.text}.`))))) : h('p', { class: 'muted' }, 'No raises, cuts, new sources or stopped payments in this period.')),
    }),
  ];
}
