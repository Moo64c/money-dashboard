// The Explore tab.
import { SCALES, buckets, likelyEnd, markPartial, sum } from '../../analyze.js';
import { legend, pie, plot } from '../../charts.js';
import { bdi, h } from '../../dom.js';
import { renderView } from '../frame.js';
import { S, axis, count, money } from '../state.js';
import { card, goTo, matrixTable, seriesFrom, toggleSeries } from '../ui.js';

export function explore(v) {
  const x = S.x, inc = S.dir === 'in', list = inc ? v.income : v.spend;
  const split = inc && x.split === 'group' ? 'category' : x.split;
  const bs = markPartial(buckets(x.scale, v.from, v.to), v.from, v.to, x.scale), series = seriesFrom(list, split, x.scale, bs), shown = series.filter(k => !S.hidden.has(k.id));
  const pickers = [['Split by', 'split', [...(inc ? [] : [['group', 'Group']]), ['category', 'Category'], ['payee', 'Payee'], ['method', 'Payment type'], ['regular', 'Repeating or not'], ...(S.statements.length ? [['card', 'Card or account']] : []), ['none', 'Nothing']]], ['Across', 'scale', Object.entries(SCALES).map(([k, s]) => [k, s.name])], ['As', 'as', [['stack', 'Stacked columns'], ['share', 'Share of total'], ['lines', 'Lines'], ['pie', 'Pie']]]].filter(p => !(p[1] === 'scale' && x.as === 'pie'));
  const isTable = S.tables.has('ex');
  return [card('ex', `${inc ? 'Income' : 'Spending'}${split === 'none' ? '' : ` by ${{ group: 'group', category: 'category', payee: 'payee', method: 'payment type', card: 'card', regular: 'repeating or not' }[split]}`}`, `${money(sum(list.map(k => k.abs)))} in ${count(list.length, 'payment')}`, {
    tools: pickers.map(([label, key, opts]) => h('label', { class: 'muted' }, `${label} `, h('select', { class: 'field', onchange: e => { x[key] = e.target.value; S.hidden.clear(); renderView(); } }, opts.map(([id, n]) => h('option', { value: id, selected: id === (key === 'split' ? split : x[key]) }, n))))),
    chart: () => (list.length ? x.as === 'pie' ? pie({ name: 'Explore', parts: seriesFrom(list, split, x.scale, bs, true), fmt: money, onPick: goTo(split) }) : h('div', {}, split !== 'none' && legend(series, { hidden: S.hidden, toggle: toggleSeries, lines: x.as === 'lines' }), plot({ name: 'Explore', kind: x.as, columns: bs, series: shown, fmt: money, axis, height: 380, likely: S.hidden.size || x.as === 'lines' ? null : likelyEnd(list, bs) })) : h('p', { class: 'muted' }, 'Nothing matches these filters.')),
    table: () => matrixTable(SCALES[x.scale].name, bs, shown),
  }), !isTable && x.as !== 'pie' && series.length > 1 && h('section', { class: 'card' }, h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Name'), ['Share', 'Per month', 'Total'].map(t => h('th', { class: 'num' }, t)))), h('tbody', {}, [...series].sort((a, b) => b.total - a.total).map(k => h('tr', { class: 'row' }, h('td', {}, h('span', { class: 'sw', style: { background: k.color } }), ' ', bdi(k.name)), h('td', { class: 'num' }, `${(k.total / sum(series.map(z => z.total)) * 100).toFixed(1)}%`), h('td', { class: 'num' }, money(k.total / v.months)), h('td', { class: 'num' }, money(k.total))))))))];
}
