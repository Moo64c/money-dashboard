// The Payees tab.
import { DAY, SCALES, buckets, day, groupBy, sum } from '../../analyze.js';
import { sparkline } from '../../charts.js';
import { bdi, h } from '../../dom.js';
import { CATEGORIES } from '../../lexicon.js';
import { renamePayee, setPayeeCategory } from '../choices.js';
import { setFilter } from '../filter.js';
import { renderView } from '../frame.js';
import { categorySelect } from '../picker.js';
import { S, money } from '../state.js';
import { card, showMore, sortable, sorted, unsure } from '../ui.js';
import { txTable } from './transactions.js';

export function payees(v) {
  const list = S.dir === 'out' ? v.spend : v.income;
  const bs = buckets('month', Math.max(v.from, SCALES.month.of(v.to - 335 * DAY)), v.to), at = new Map(bs.map((b, i) => [b.key, i]));
  let rows = [...groupBy(list, x => x.payeeId).values()].map(r => {
    const trend = bs.map(() => 0);
    for (const x of r) { const i = at.get(SCALES.month.of(x.t)); if (i !== undefined) trend[i] += x.abs; }
    const total = sum(r.map(x => x.abs)), cats = groupBy(r, x => x.cat);
    const main = [...cats.values()].sort((a, b) => b.length - a.length)[0][0];
    return { p: r[0].payee, r, trend, total, n: r.length, avg: total / r.length, last: Math.max(...r.map(x => x.t)), main, mixed: cats.size > 1, name: r[0].payee.name, cat: CATEGORIES[main.cat].name, unsure: r.some(unsure) };
  });
  rows = sorted(rows, 'payees', (r, k) => r[k]);
  return [card('payees', S.dir === 'out' ? 'Who you pay' : 'Who pays you', 'Different spellings of the same name are grouped. Change a category and every payment follows.', {
    chart: () => (rows.length ? h('div', {}, h('div', { class: 'scroll' }, h('table', {},
      sortable('payees', [['name', 'Payee'], ['cat', 'Category'], [null, 'Last 12 months'], ['n', 'Payments', 1], ['avg', 'Average', 1], ['last', 'Last', 1], ['total', 'Total', 1]]),
      h('tbody', {}, rows.slice(0, S.limit).map(r => [
        h('tr', { class: `row ${r.unsure ? 'unsure' : ''}` },
          h('td', { class: 'grow' }, h('button', { type: 'button', class: 'link nm', 'aria-expanded': String(S.open === r.p.id), title: r.name, onclick: () => { S.open = S.open === r.p.id ? null : r.p.id; renderView(); } }, bdi(r.name))),
          h('td', {}, categorySelect(r.main, S.dir, cat => setPayeeCategory(r.p, S.dir, cat)), r.mixed && h('span', { class: 'muted', title: 'Some payments have another category' }, ' mixed')),
          h('td', {}, sparkline(r.trend, `Monthly totals for ${r.name}`)),
          h('td', { class: 'num' }, r.n.toLocaleString('en')), h('td', { class: 'num' }, money(r.avg)), h('td', { class: 'num' }, day(r.last)), h('td', { class: 'num' }, money(r.total))),
        S.open === r.p.id && h('tr', { class: 'inner' }, h('td', { colspan: '7' },
          h('form', { class: 'inline', onsubmit: e => { e.preventDefault(); renamePayee(r.p, e.target.elements.nm.value); } },
            h('label', {}, 'Name ', h('input', { class: 'field', name: 'nm', dir: 'auto', value: r.name, list: 'names' })), h('button', { class: 'btn' }, 'Rename'), h('span', { class: 'muted' }, 'Use another payee’s name to merge them.'),
            h('button', { type: 'button', class: 'btn', onclick: () => setFilter({ payee: r.p.id }) }, 'Filter dashboard to this payee')),
          h('datalist', { id: 'names' }, [...S.payees.values()].map(p => h('option', { value: p.name }))),
          txTable(r.r.slice(0, 50)), r.r.length > 50 && h('p', { class: 'muted' }, `Showing the latest 50 of ${r.r.length}.`))),
      ])))), showMore(rows.length)) : h('p', { class: 'muted' }, 'Nothing matches these filters.')),
  })];
}
