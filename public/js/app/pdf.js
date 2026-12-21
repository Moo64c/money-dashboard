// The PDF: the report, printed by the browser. What goes in it is chosen in export.js and kept in S.out.
import { day, sum } from '../analyze.js';
import { pie } from '../charts.js';
import { bdi, h } from '../dom.js';
import { CATEGORIES, GROUPS } from '../lexicon.js';
import { report } from '../report.js';
import { earning, slice, spending } from './filter.js';
import { withLive } from './live.js';
import { investments, worth } from './reports.js';
import { $, S, iso, money } from './state.js';
import * as T from './tables.js';
import { groupIds } from './ui.js';
import { partsBy } from './views/investments.js';

/** What is filtered, in words. The period is always in the report's title. */
export function filterWords() {
  const f = S.f, words = [];
  if (f.cats) { const left = new Set(f.cats); for (const g of Object.keys(GROUPS)) { const ids = groupIds(g); if (ids.length && ids.every(id => left.has(id))) { words.push(GROUPS[g].name); ids.forEach(id => left.delete(id)); } } for (const id of left) words.push(CATEGORIES[id].name); }
  if (f.payee) words.push(S.payees.get(f.payee)?.name ?? f.payee);
  if (f.q) words.push(`containing “${f.q}”`);
  if (f.min !== '') words.push(`from ${money(+f.min)}`);
  if (f.max !== '') words.push(`up to ${money(+f.max)}`);
  if (f.savings) words.push('savings counted as spending');
  if (f.returned) words.push('returned savings and loans counted as income');
  if (f.cards) words.push('card bills counted as well as their purchases');
  return words;
}

/** A table of tables.js on paper. */
function printed(t, chart) {
  if (!t?.rows.length) return null;
  const keep = t.columns.map((c, i) => [c, i]).filter(([c]) => !c.wide), right = c => c.type !== 'text' && c.type !== 'date';
  const show = (cell, c) => {
    const own = cell !== null && typeof cell === 'object' ? cell : { v: cell }, v = own.v;
    if (c.type === 'text') return bdi(String(v ?? ''));
    if (!Number.isFinite(v)) return '';
    return c.type === 'date' ? day(v) : c.type === 'pct' ? `${(v * 100).toFixed(1)}%` : c.type === 'money' ? money(v, c.digits ?? 0, own.currency ?? c.currency ?? null) : v.toLocaleString('en', { maximumFractionDigits: 4 });
  };
  const line = (cells, cls) => h('tr', { class: cls ?? (cells[0]?.bold === true ? 'sum' : null) }, keep.map(([c, i]) => h('td', { class: right(c) ? 'num' : c.type === 'date' ? 'when' : null }, show(cells[i], c))));
  const total = t.columns.some(c => c.sum) && t.rows.length > 1 && t.columns.map((c, i) => (i === 0 ? 'Total' : c.sum ? sum(t.rows.map(r => (r[i] !== null && typeof r[i] === 'object' ? r[i].v : r[i]) || 0)) : null));
  return h('div', { class: 'rpart' }, h('h3', {}, t.title), t.note && h('p', { class: 'note' }, t.note), chart, h('table', {}, h('thead', {}, h('tr', {}, keep.map(([c]) => h('th', { class: right(c) ? 'num' : null }, c.name)))), h('tbody', {}, t.rows.map(r => line(r)), total && line(total, 'sum'))));
}
const section = (title, note, ...body) => { const parts = body.flat().filter(Boolean); return parts.length > 0 && h('section', { class: 'new' }, h('h2', {}, title), note && h('p', { class: 'note' }, note), parts); };

function bars(d) {
  const tallest = Math.max(1, ...d.gross), n = d.columns.length;
  return h('div', {}, h('div', { class: 'rchart low' }, d.columns.map((c, i) => h('div', {}, h('div', { class: 'col' }, h('i', { style: { height: `${Math.max(0, d.tax[i]) / tallest * 100}%`, background: 'var(--s2)' } }), h('i', { style: { height: `${Math.max(0, d.gross[i] - d.tax[i]) / tallest * 100}%`, background: 'var(--s1)' } })), h('span', {}, n <= 14 || i % Math.ceil(n / 12) === 0 ? c.tick : '\u00a0')))),
    h('p', { class: 'note' }, h('i', { class: 'sw', style: { background: 'var(--s1)' } }), ' After tax  ', h('i', { class: 'sw', style: { background: 'var(--s2)' } }), ' Tax kept'));
}

export const TITLE = document.title;
/** Runs for the Export window and for the browser's own Print command alike. */
export function buildReport() {
  const want = id => !S.out.off.has(id), v = S.tx.length ? slice() : null, made = Date.now(), parts = [], cash = n => money(n, 0, 'ILS');
  const spent = v?.now.length && ['check', 'split', 'income', 'months', 'top', 'recurring', 'ledger', 'index'].some(want);
  if (spent) parts.push(...report(v, { money, spending, earning, want, statements: S.statements, loneBills: S.bills, filters: filterWords(), made, recurring: T.activeRecurring() }));
  if (v) parts.push(section('Accounts', null, want('where') && printed(T.accountTable()), want('statements') && printed(T.statementTable(v))));
  for (const one of investments()) {
    const q = withLive(one), d = T.dividendTables(q), made2 = want('inv-made') && h('div', { class: 'rpies' }, [['holding', 'By holding'], ['sector', 'By sector']].map(([way, name]) => h('div', {}, h('h3', {}, name), pie({ name, parts: partsBy(q, way), fmt: cash }))));
    parts.push(section(`Investments${one.no ? `, account ${one.no}` : ''}`, `Worth ${cash(worth(q.now))} ${q.live ? `at live prices, ${day(q.now.t)}` : `on ${day(q.now.t)}`}.`, made2, want('inv-holdings') && printed(T.holdingTable(q)), want('inv-return') && printed(T.returnTable(q)), want('inv-worth') && q.all.length > 1 && printed(T.overTimeTable(q)), want('inv-dividends') && d && [printed(d.months, bars(d.d)), printed(d.payers)], want('inv-moves') && printed(T.tradeTable(q))));
  }
  const all = parts.filter(Boolean);
  if (all.length && !spent) all.unshift(h('header', {}, h('h1', {}, 'Accounts and investments'), h('p', { class: 'note' }, `Made ${day(made)}`)));
  if (all.length) document.title = v ? `Spending ${iso(v.from)} to ${iso(v.to)}` : `Investments ${iso(made)}`; // becomes the file name
  $('report').replaceChildren(...all);
}
