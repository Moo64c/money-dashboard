// The Compare years tab.
import { MONTHS, SCALES, buckets, groupBy, markPartial, partLabel, pivot, sum } from '../../analyze.js';
import { legend, plot } from '../../charts.js';
import { h, hideTip, showTip } from '../../dom.js';
import { CATEGORIES } from '../../lexicon.js';
import { setFilter } from '../filter.js';
import { nothing } from '../frame.js';
import { S, axis, count, money } from '../state.js';
import { card, matrixTable, seg } from '../ui.js';

export function years(v) {
  const inc = S.dir === 'in', main = inc ? v.income : v.spend;
  const list = [...new Set(main.map(x => x.y))].sort((a, b) => b - a).slice(0, 4);
  if (!list.length) return nothing();
  // Averages use whole months only: a bill paid on the 2nd of a half-finished month would look like a rise.
  const bs = markPartial(buckets('month', v.from, v.to), v.from, v.to, 'month'), whole = new Set(bs.filter(b => !b.partial).map(b => b.key));
  const wholeIn = y => [...whole].filter(k => new Date(k).getUTCFullYear() === y).length;
  const cols = MONTHS.map((m, i) => ({ key: i, label: m, tick: m }));
  const series = list.map((y, k) => {
    const vals = cols.map((_, m) => (Date.UTC(y, m + 1, 0) < v.from || Date.UTC(y, m, 1) > v.to ? null : 0));
    for (const x of main) if (x.y === y) vals[x.m] += x.abs;
    if (S.yearMode === 'cumulative') { let acc = 0; vals.forEach((n, i) => { if (n !== null) vals[i] = acc += n; }); }
    const soft = new Set(bs.filter(b => b.partial && new Date(b.key).getUTCFullYear() === y).map(b => new Date(b.key).getUTCMonth()));
    return { id: y, name: String(y), color: `var(--y${k + 1})`, width: k ? 2 : 3, values: vals, soft };
  });
  const perMonth = S.yearTable === 'avg';
  const cell = (rows, y) => (perMonth && wholeIn(y) ? sum(rows.filter(x => x.y === y && whole.has(SCALES.month.of(x.t))).map(x => x.abs)) / wholeIn(y) : sum(rows.filter(x => x.y === y).map(x => x.abs)));
  const rows = [...groupBy(main, x => x.cat)].map(([cat, r]) => ({ cat, vals: list.map(y => cell(r, y)) })).sort((a, b) => sum(b.vals) - sum(a.vals));
  const asc = [...list.keys()].reverse();
  const change = vals => { if (list.length < 2) return null; const [a, b] = vals; if (!b) return a ? 'new' : ''; const p = (a - b) / b; return Math.abs(p) < 0.005 ? '0%' : h('span', { class: (p > 0) !== inc ? 'up' : 'down' }, `${p > 0 ? '↑' : '↓'} ${Math.abs(p * 100).toFixed(0)}%`); };
  const partial = list.filter(y => wholeIn(y) < 12).sort().map(y => `${y} has ${count(wholeIn(y), 'full month')}`);

  const heat = rows.map(r => ({ ...r, months: pivot(main.filter(x => x.cat === r.cat), 'month', bs, () => 1).get(1) }));
  return [
    card('yl', 'Year against year', `${S.yearMode === 'cumulative' ? `${inc ? 'Income' : 'Spending'} added up from January` : `${inc ? 'Income' : 'Spending'} in each month`}${bs.at(-1)?.running ? `. Dashed: ${bs.at(-1).label} so far` : ''}`, {
      tools: [seg('Mode', [['cumulative', 'Running total'], ['month', 'Each month']], S.yearMode, x => { S.yearMode = x; })],
      chart: () => h('div', {}, legend(series, { lines: true }), plot({ name: 'Year against year', kind: 'lines', columns: cols, series, fmt: money, axis, endLabels: true })),
      table: () => h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Month'), asc.map(i => h('th', { class: 'num' }, list[i])))), h('tbody', {}, cols.map((c, m) => h('tr', { class: 'row' }, h('td', {}, c.label), asc.map(i => h('td', { class: 'num' }, series[i].values[m] === null ? '' : money(series[i].values[m])))))))),
    }),
    card('yt', 'Categories by year', `${perMonth ? 'Average over full months' : 'Totals'}${partial.length ? `. ${partial.join(', ')}` : ''}`, {
      tools: [seg('Figures', [['avg', 'Per month'], ['total', 'Total']], S.yearTable, x => { S.yearTable = x; })],
      chart: () => h('div', { class: 'scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Category'), asc.map(i => h('th', { class: 'num' }, list[i])), list.length > 1 && h('th', { class: 'num' }, `${list[0]} vs ${list[1]}`))),
        h('tbody', {}, rows.map(r => h('tr', { class: 'row' }, h('td', {}, h('button', { type: 'button', class: 'link', onclick: () => setFilter({ cats: [r.cat] }) }, CATEGORIES[r.cat].name)), asc.map(i => h('td', { class: 'num' }, money(r.vals[i]))), list.length > 1 && h('td', { class: 'num' }, change(r.vals))))),
        h('tfoot', {}, h('tr', {}, h('td', {}, 'All'), asc.map(i => h('td', { class: 'num' }, money(sum(rows.map(r => r.vals[i]))))), list.length > 1 && h('td', { class: 'num' }, change(list.map((_, i) => sum(rows.map(r => r.vals[i])))))))))
    }),
    card('hm', 'Every month at a glance', 'Darkness compares a month with the same category’s own highest month', {
      tools: [h('span', { class: 'scale' }, h('span', {}, 'None'), [0, 1, 2, 3, 4, 5, 6, 7].map(i => h('i', { style: { background: `var(--h${i})` } })), h('span', {}, 'Highest'))],
      chart: () => h('div', { class: 'scroll' }, h('div', { class: 'heat', style: { 'grid-template-columns': `150px repeat(${bs.length}, minmax(12px, 1fr))` } },
        h('span', {}), bs.map((b, i) => h('span', { class: 'hd' }, bs.length <= 12 || /^\d/.test(b.tick) || (i === 0 && !/^\d/.test(bs[1]?.tick + bs[2]?.tick)) ? b.tick : '')),
        heat.map(r => { const top = Math.max(...r.months); return [h('button', { type: 'button', class: 'lab', onclick: () => setFilter({ cats: [r.cat] }) }, CATEGORIES[r.cat].name), r.months.map((x, i) => h('span', { class: `c${bs[i].partial ? ' part' : ''}`, style: { background: `var(--h${x ? Math.max(1, Math.ceil(x / top * 7)) : 0})` }, onpointermove: e => showTip(e.clientX, e.clientY, `${CATEGORIES[r.cat].name}, ${partLabel(bs[i])}`, [{ name: inc ? 'Received' : 'Spent', value: money(x) }]), onpointerleave: hideTip }))]; }))),
      table: () => matrixTable('Month', bs, heat.map(r => ({ name: CATEGORIES[r.cat].name, values: r.months }))),
    }),
  ];
}
