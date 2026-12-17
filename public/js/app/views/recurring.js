// The Recurring tab.
import { day, sum } from '../../analyze.js';
import { h } from '../../dom.js';
import { CATEGORIES } from '../../lexicon.js';
import { matchesRecurring, spending } from '../filter.js';
import { S, money } from '../state.js';
import { card, payeeLink } from '../ui.js';

export function recurringView(v) {
  const all = S.recurring.filter(matchesRecurring), live = all.filter(r => r.active), gone = all.filter(r => !r.active).sort((a, b) => b.last - a.last);
  const bills = live.filter(r => spending({ out: true, cat: r.cat, t: r.last }));
  const typical = sum(v.spend.map(x => x.abs)) / v.months, per = sum(bills.map(r => r.perMonth));
  const table = (rows, stopped) => h('div', { class: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, 'Payee'), h('th', {}, 'Category'), h('th', {}, 'How often'), h('th', { class: 'num' }, 'Amount'), h('th', {}, 'Price change'), h('th', { class: 'num' }, stopped ? 'Last paid' : 'Next expected'), h('th', { class: 'num' }, stopped ? 'Paid in total' : 'Per year'))),
    h('tbody', {}, rows.map(r => h('tr', { class: 'row' }, h('td', { class: 'grow' }, payeeLink(r.payee)), h('td', {}, CATEGORIES[r.cat].name), h('td', {}, r.cadence),
      h('td', { class: 'num' }, `${r.fixed ? '' : 'about '}${money(r.typical, r.typical < 1000 ? 2 : 0)}`),
      h('td', {}, r.change ? h('span', { class: r.change.to > r.change.from ? 'up' : 'down' }, `${r.change.to > r.change.from ? '↑' : '↓'} from ${money(r.change.from, r.change.from < 1000 ? 2 : 0)}`) : ''),
      h('td', { class: 'num' }, day(stopped ? r.last : r.next)), h('td', { class: 'num' }, money(stopped ? sum(r.values) : r.perMonth * 12)))))));
  return [
    card('rec', 'Repeating payments', live.length ? `${money(per)} a month, ${money(per * 12)} a year${typical ? `. That is ${Math.round(per / typical * 100)}% of your average month` : ''}${bills.length < live.length ? '. Savings transfers are listed but not added up' : ''}` : null, { chart: () => (live.length ? table(live) : h('p', { class: 'muted' }, 'No repeating payments found in this selection.')) }),
    gone.length > 0 && card('gone', 'Stopped or finished', 'These used to repeat, but the last expected payment never came', { chart: () => table(gone, true) }),
  ];
}
