// The Cards tab.
import { SCALES, buckets, day, groupBy, sum } from '../../analyze.js';
import { billKey } from '../../cards.js';
import { legend, plot } from '../../charts.js';
import { bdi, h, toast } from '../../dom.js';
import { recompute, setRules } from '../data.js';
import { setFilter } from '../filter.js';
import { renderView } from '../frame.js';
import { $, S, axis, count, money } from '../state.js';
import { card, matrixTable, seg, seriesFrom, showMore, toggleSeries } from '../ui.js';
import { txTable } from './transactions.js';

export function cardsView(v) {
  const spent = v.spend.filter(x => x.isCard), bs = buckets('month', v.from, v.to), out = [];
  const billDay = q => (q.charge ? (q.charge.from === q.charge.to ? day(q.charge.to) : SCALES.month.label(q.charge.from)) : `after ${day(q.last)}`);
  const list = [...S.statements].sort((a, b) => b.when - a.when || a.name.localeCompare(b.name)), lost = list.filter(q => q.state === 'missing');
  if (spent.length) {
    const series = seriesFrom(spent, 'card', 'month', bs), shown = series.filter(x => !S.hidden.has(x.id));
    out.push(card('cc', 'Spending by card', null, {
      chart: () => h('div', {}, legend(series, { hidden: S.hidden, toggle: toggleSeries }), plot({ name: 'Spending by card', columns: bs, series: shown, fmt: money, axis })), table: () => matrixTable('Month', bs, shown),
    }), h('section', { class: 'card' }, h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Card'), ['Payments', 'Average payment', 'Per month', 'Total'].map(t => h('th', { class: 'num' }, t)))),
      h('tbody', {}, [...groupBy(spent, x => x.account)].map(([id, r]) => [id, r, sum(r.map(x => x.abs))]).sort((a, b) => b[2] - a[2]).map(([id, r, t]) => h('tr', { class: 'row' }, h('td', {}, h('button', { type: 'button', class: 'link', title: 'See these payments', onclick: () => { S.tab = 'tx'; setFilter({ q: S.cardNames.get(id) }); } }, bdi(S.cardNames.get(id)))), h('td', { class: 'num' }, r.length.toLocaleString('en')), h('td', { class: 'num' }, money(t / r.length)), h('td', { class: 'num' }, money(t / v.months)), h('td', { class: 'num' }, money(t)))))))));
  }
  const tell = q => ({
    matched: () => `Matches ${q.bills.length > 1 ? `${q.bills.length} bills` : `the bill of ${day(q.bills[0].t)}`}${q.how === 'together' ? ', paid together with another card' : ''}`,
    near: () => [`Bill of ${day(q.bills[0].t)}. `, q.diff > 0 ? 'The unlisted part still counts, as a card bill.' : 'Everything listed counts, so your spending is higher than the charge.', q.clue && h('div', {}, 'Same amount as ', bdi(q.clue.payee.name), `, ${day(q.clue.bought ?? q.clue.t)}${q.diff > 0 ? ', listed in another statement' : ''}`)],
    missing: () => 'No bill with this amount found, so it may be counted twice', upcoming: () => 'Not charged yet', before: () => 'Charged before your bank file starts',
    alone: () => 'Add your bank file to match it', skipped: () => 'Not paid from this account', credit: () => 'Nothing to pay',
  }[q.state]());
  const pick = (q, value) => { const before = structuredClone(S.rules); if (value) S.rules.links[q.key] = value; else delete S.rules.links[q.key]; setRules(S.rules); recompute(); toast('Match changed.', 'Undo', () => { setRules(before); recompute(); }); };
  if (list.length) {
    const off = list.filter(q => q.state === 'near'), wrong = [...lost, ...off], billed = new Set(list.flatMap(q => q.bills)), linked = list.filter(q => q.bills.length);
    const only = S.cardsShow === 'off' && wrong.length > 0, rows = only ? wrong : [...wrong, ...list.filter(q => !wrong.includes(q))];
    const fig = (label, value, bad) => h('div', { class: bad ? 'bad' : null }, h('div', { class: 'muted' }, label), h('strong', {}, value));
    const gapOf = q => (q.state === 'near' ? h('span', { class: 'tag' }, `${money(Math.abs(q.diff), 2)} ${q.diff > 0 ? 'not listed' : 'not charged'}`) : q.state === 'missing' ? h('span', { class: 'tag' }, 'No bill') : q.bills.length ? h('span', { class: 'muted' }, 'None') : '');
    out.unshift(h('section', { class: 'card', 'aria-label': 'Card statements' },
      h('header', {}, h('div', {}, h('h2', {}, 'Bank bills against statements'), h('p', {}, wrong.length ? `${count(wrong.length, 'statement')} ${wrong.length === 1 ? 'needs' : 'need'} a look. Open one to see its payments.` : linked.length ? 'Everything adds up. A bill is left out of your spending, and its listed payments count instead.' : 'No statement is matched to a bank bill yet.')),
        wrong.length > 0 && h('div', { class: 'tools' }, seg('Show statements', [['all', `All (${list.length})`], ['off', `Differences (${wrong.length})`]], only ? 'off' : 'all', x => { S.cardsShow = x; S.limit = 100; }))),
      linked.length > 0 && h('div', { class: 'figs' }, fig('Charged by the bank', money(sum([...billed].map(b => b.billed)), 2)), fig('Listed in statements', money(sum(linked.map(q => q.total)), 2)),
        off.some(q => q.diff > 0) && fig('Charged, not listed', money(sum(off.map(q => Math.max(0, q.diff))), 2), true), off.some(q => q.diff < 0) && fig('Listed, not charged', money(sum(off.map(q => Math.max(0, -q.diff))), 2), true), !off.length && fig('Difference', 'None')),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Charged', 'Card'].map(t => h('th', {}, t)), ['Payments', 'Statement', 'Bank bill', 'Difference'].map(t => h('th', { class: 'num' }, t)), ['', ''].map(t => h('th', {}, t)))),
        h('tbody', {}, rows.slice(0, S.limit).map(q => { const key = `st:${q.key}`, isOpen = S.open === key; return [h('tr', { class: `row ${wrong.includes(q) ? 'off' : ''}` }, h('td', {}, billDay(q)), h('td', {}, bdi(q.name)),
          h('td', { class: 'num' }, h('button', { type: 'button', class: 'link', 'aria-expanded': String(isOpen), title: 'Show the payments', onclick: () => { S.open = isOpen ? null : key; renderView(); } }, q.rows.length.toLocaleString('en'))), h('td', { class: 'num' }, money(q.total, 2)), h('td', { class: 'num' }, q.billed === null ? '' : money(q.billed, 2)), h('td', { class: 'num' }, gapOf(q)),
          h('td', { class: 'why' }, tell(q)), h('td', {}, (['missing', 'near', 'skipped'].includes(q.state) || q.how === 'yours') && h('select', { class: 'field pickbill', 'aria-label': `Bank bill for ${q.name}, ${billDay(q)}`, onchange: e => pick(q, e.target.value) },
            h('option', { value: '' }, q.how === 'yours' || q.state === 'skipped' ? 'Work it out' : q.bills.length ? 'Change the bill…' : 'Choose a bill…'), q.choices.map(b => h('option', { value: billKey({ ...b, amount: -(b.billed ?? b.abs) }), selected: q.how === 'yours' && q.bills.includes(b) }, `${day(b.t)}, ${b.payee.name}, ${money(b.billed ?? b.abs, 2)}`)), h('option', { value: 'none', selected: q.state === 'skipped' }, 'Not paid from this account')))),
          isOpen && h('tr', { class: 'inner' }, h('td', { colspan: '8' }, txTable([...q.rows].sort((a, b) => b.t - a.t))))]; })))), showMore(rows.length)));
  }
  const bare = [...S.bills].sort((a, b) => b.t - a.t), table = bare.slice(0, 60);
  if (bare.length || S.tx.some(x => !x.isCard)) out.push(h('section', { class: 'card', 'aria-label': 'Bills without a statement' },
    h('header', {}, h('div', {}, h('h2', {}, bare.length ? `${count(bare.length, 'card bill')} without a statement` : 'Every card bill has its statement'), h('p', {}, bare.length ? 'These count as one lump sum until you add the statement for that month.' : list.length ? '' : 'No card bills were found in your bank file.')), bare.length > 0 && h('div', { class: 'tools' }, h('button', { type: 'button', class: 'btn', onclick: () => $('file').click() }, 'Add card statements'))),
    bare.length > 0 && h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Charged'), h('th', {}, 'Bill'), h('th', { class: 'num' }, 'Amount'))), h('tbody', {}, table.map(b => h('tr', { class: 'row' }, h('td', {}, day(b.t)), h('td', {}, bdi(b.payee.name)), h('td', { class: 'num' }, money(b.abs, 2))))))),
    bare.length > 60 && h('p', { class: 'muted' }, `Showing the latest 60 of ${bare.length}.`)));
  return out.length ? out : [h('section', { class: 'card' }, h('p', { class: 'muted' }, 'Nothing here yet. Add your card statements together with your bank file.'))];
}
