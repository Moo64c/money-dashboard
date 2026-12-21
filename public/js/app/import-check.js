// How each file was understood, and correcting it.
import { day, sum } from '../analyze.js';
import { bdi, h, toast } from '../dom.js';
import { clean } from '../text.js';
import { combine, keepFiles, readSheet } from './data.js';
import { render } from './frame.js';
import { checksOf } from './reports.js';
import { $, S, count, money } from './state.js';

const ROLE_NAMES = { date: 'Date', description: 'Description', details: 'More details', memo: 'Note', debit: 'Money out', credit: 'Money in', amount: 'Amount (one column)', charged: 'Amount charged', balance: 'Balance', bankCategory: 'Bank’s own category', type: 'Transaction type', ref: 'Reference', chargeDate: 'Date the card was charged', card: 'Card number' };
export function openImport() {
  const d = $('dialog');
  const draw = () => {
    d.replaceChildren(h('h2', {}, 'Check import'), h('p', { class: 'muted' }, 'This is how each file was understood. Change a column if something looks wrong.'),
      ...S.sheets.map((x, i) => {
        const { layout: l, sheet, result: r } = x, width = Math.max(...sheet.rows.slice(0, 300).map(q => q.length), 1);
        const name = c => clean(sheet.rows[l.header]?.[c]) || `Column ${c + 1}`;
        const redo = () => { l.usable = 'date' in l.cols && ['debit', 'credit', 'amount', 'charged'].some(k => k in l.cols); x.edited = true; readSheet(x); dirty = true; draw(); };
        const opts = [['', 'Not in this file'], ...Array.from({ length: Math.min(width, 60) }, (_, c) => [c, name(c)])];
        const many = S.sheets.length > 3, bad = !r.tx.length || r.skipped.length > 0 || r.totals.some(q => Math.abs(q.said - q.got) > 0.05) || x.foreign;
        const kind = x.isCard ? 'card statement' : 'bank account';
        return h(many ? 'details' : 'div', { class: 'file', ...(many ? { open: shown.has(x) || Boolean(bad && i < 40 && !closed.has(x)), ontoggle: e => { e.target.open ? (shown.add(x), closed.delete(x)) : (closed.add(x), shown.delete(x)); } } : {}) }, h(many ? 'summary' : 'h3', {}, bdi(x.file), many && h('span', { class: 'muted' }, ` ${count(r.tx.length, 'transaction')}, ${kind}`)),
          r.totals.length > 0 && h('p', { class: 'muted' }, r.totals.every(q => Math.abs(q.said - q.got) <= 0.05) ? `Adds up to the printed total, ${money(sum(r.totals.map(q => q.said)), 2)}` : `The printed total is ${money(sum(r.totals.map(q => q.said)), 2)}, but the rows add up to ${money(sum(r.totals.map(q => q.got)), 2)}`),
          x.abroad && h('p', { class: 'muted' }, `An account in ${x.abroad}. It has its own lines in the Accounts tab, and joins the totals at an exchange rate.`),
          x.foreign && h('p', { class: 'muted' }, `This statement is in ${x.foreign}, so it is left out. If that is wrong, set the currency code below.`),
          h('p', { class: 'muted' }, [count(r.tx.length, 'transaction'), r.check.total ? `balance follows in ${r.check.ok} of ${r.check.total} rows` : null, r.skipped.length ? `${count(r.skipped.length, 'row')} skipped because the date or amount is missing` : null].filter(Boolean).join(' · ')),
          h('div', { class: 'maps' }, Object.entries(ROLE_NAMES).map(([role, n]) => h('label', {}, n, h('select', { class: 'field', onchange: e => { if (e.target.value === '') delete l.cols[role]; else l.cols[role] = +e.target.value; redo(); } }, opts.map(([v, t]) => h('option', { value: v, selected: String(l.cols[role] ?? '') === String(v) }, t))))),
            h('label', {}, 'This file is', h('select', { class: 'field', onchange: e => { l.kind = e.target.value || undefined; redo(); } }, [['', `Work it out (${kind})`], ['bank', 'A bank account'], ['card', 'A card statement']].map(([v, t]) => h('option', { value: v, selected: v === (l.kind ?? '') }, t)))),
            h('label', {}, 'Positive numbers in the amount column', h('select', { class: 'field', onchange: e => { l.signs = e.target.value; redo(); } }, [['auto', 'Work it out'], ['keep', 'Are money in'], ['flip', 'Are money out']].map(([v, t]) => h('option', { value: v, selected: v === l.signs }, t)))),
            h('label', {}, 'Currency code', h('input', { class: 'field', value: l.currency ?? r.currency ?? '', maxLength: 3, placeholder: 'ILS', onchange: e => { const c = e.target.value.trim().toUpperCase(); try { if (c) new Intl.NumberFormat('en', { style: 'currency', currency: c }); l.currency = c || undefined; redo(); } catch { toast('Use a three-letter code such as ILS, EUR or USD.'); } } }))),
          r.tx.length > 0 && h('div', { class: 'scroll sample' }, h('table', {}, h('thead', {}, h('tr', {}, ['Date', 'Description', 'Details', 'Amount'].map((t, k) => h('th', { class: k === 3 && 'num' }, t)))), h('tbody', {}, r.tx.slice(0, 4).map(q => h('tr', {}, h('td', {}, day(q.t)), h('td', {}, bdi(q.desc)), h('td', {}, bdi(q.details)), h('td', { class: 'num' }, q.amount.toLocaleString('en', { minimumFractionDigits: 2 }))))))),
          r.skipped.length > 0 && h('details', {}, h('summary', { class: 'muted' }, 'Skipped rows'), r.skipped.slice(0, 20).map(q => h('p', { class: 'muted' }, `Row ${q.row}: `, bdi(q.cells.join(' · '))))),
          h('button', { type: 'button', class: 'link more', onclick: () => { S.sheets.splice(i, 1); dirty = true; S.sheets.length || S.reports.length ? draw() : d.close(); } }, 'Remove this file'));
      }),
      ...S.reports.map(x => h('div', { class: 'file' }, h('h3', {}, bdi(x.file)), x.result ? [h('p', { class: 'muted' }, `Investment report of ${day(x.result.t)}`), checksOf(x.result).map(c => h('p', { class: 'muted' }, `${c.good ? '✓' : '✗'} ${c.text}`))] : h('p', { class: 'muted' }, 'This report can no longer be read. Add the PDF again.'),
        h('button', { type: 'button', class: 'link more', onclick: () => { S.reports = S.reports.filter(y => y !== x); dirty = true; S.sheets.length || S.reports.length ? draw() : d.close(); } }, 'Remove this report'))),
      h('footer', {}, h('button', { type: 'button', class: 'btn primary', onclick: () => d.close() }, 'Done')));
  };
  let dirty = false;
  const shown = new Set(), closed = new Set();
  draw();
  d.onclose = () => { if (dirty) { keepFiles(); if (S.sheets.length) { const keep = d.onclose; d.onclose = null; combine(); d.onclose = keep; } else { S.raw = S.tx = []; render(); } } };
  if (!d.open) d.showModal();
}
