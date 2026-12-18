// The Transactions tab, and the table it shares.
import { day, sum } from '../../analyze.js';
import { bdi, download, h } from '../../dom.js';
import { CATEGORIES, GROUPS, METHODS } from '../../lexicon.js';
import { changeFrom, reach } from '../choices.js';
import { categorySelect } from '../picker.js';
import { S, count, iso, money } from '../state.js';
import { card, payeeLink, showMore, sortable, sorted, unsure } from '../ui.js';

export function txTable(rows, sort) {
  const cols = [['t', 'Date'], ['name', 'Payee'], ['cat', 'Category'], ['method', 'Paid by'], ['amount', 'Amount', 1]];
  return h('div', { class: 'scroll' }, h('table', {}, sort ? sortable('tx', cols) : h('thead', {}, h('tr', {}, cols.map(([, n, num]) => h('th', { class: num && 'num' }, n)))),
    h('tbody', {}, rows.map(x => h('tr', { class: `row ${unsure(x) ? 'unsure' : ''}` }, h('td', { class: 'num', style: { 'text-align': 'left' } }, day(x.t)),
      h('td', { class: 'grow' }, payeeLink(x.payee), h('div', { class: 'sub' }, bdi([x.desc === x.payee.name ? '' : x.desc, x.details, x.memo].filter(Boolean).join(' · '), 'full'))),
      h('td', {}, categorySelect(x, x.out ? 'out' : 'in', (cat, only) => changeFrom(x, cat, only), reach(x))), h('td', {}, x.method === 'other' ? '' : METHODS[x.method].name),
      h('td', { class: `num ${x.out ? '' : 'down'}` }, `${x.out ? '' : '+'}${money(x.abs, 2)}`, (x.fx || x.conversion) && h('div', { class: 'sub' }, money(Math.abs((x.fx || x.conversion).amount), 2, (x.fx || x.conversion).currency))))))));
}

export function transactions(v) {
  const rows = sorted(S.txAll ? v.now : v.now.filter(x => x.out === (S.dir === 'out')), 'tx', (x, k) => ({ name: x.payee.name, cat: CATEGORIES[x.cat].name, method: METHODS[x.method].name }[k] ?? x[k]));
  const save = () => {
    const safe = c => { const t = String(c); return `"${(/^[=+@\t]|^-(?!\d)/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`; };
    download(`transactions-${iso(v.from)}-to-${iso(v.to)}.csv`, 'text/csv', '\ufeff' + [['Date', 'Payee', 'Category', 'Group', 'Paid by', 'Amount', 'Description', 'Details', 'Note', 'Reference'], ...rows.map(x => [iso(x.t), x.payee.name, CATEGORIES[x.cat].name, GROUPS[x.group].name, METHODS[x.method].name, x.amount, x.desc, x.details, x.memo, x.ref])].map(r => r.map(safe).join(',')).join('\r\n'));
  };
  return [card('tx', count(rows.length, 'transaction'), `${money(sum(rows.filter(x => x.out).map(x => x.abs)))} out, ${money(sum(rows.filter(x => !x.out).map(x => x.abs)))} in. Pick another category to change it. Dashed ones are guesses; hover one to see why.`, {
    tools: [h('button', { type: 'button', class: 'btn', onclick: save }, 'Download CSV')],
    chart: () => h('div', {}, txTable(rows.slice(0, S.limit), true), showMore(rows.length)),
  })];
}
