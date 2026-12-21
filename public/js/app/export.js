// The Export window: a PDF or an Excel file, and what goes in it.
import { day, sum } from '../analyze.js';
import { download, h, toast } from '../dom.js';
import { resultOf } from '../portfolio.js';
import { workbook } from '../xlsx-write.js';
import { slice } from './filter.js';
import { withLive } from './live.js';
import { buildReport, filterWords } from './pdf.js';
import { investments, worth } from './reports.js';
import { $, S, iso } from './state.js';
import * as T from './tables.js';
import { picture } from './views/accounts.js';
import { returnOver } from './views/investments.js';

// [id, name, only in this format]
const PARTS = {
  'Spending and income': [['check', 'Worth checking', 'pdf'], ['split', 'Spending by category'], ['income', 'Income by category'], ['months', 'Month by month'], ['top', 'Biggest payees and payments', 'pdf'], ['recurring', 'Recurring payments'], ['ledger', 'Every transaction'], ['index', 'Payees']],
  Accounts: [['where', 'Where the money is'], ['statements', 'Card statements'], ['each', 'A sheet for each account and card', 'excel']],
  Investments: [['inv-holdings', 'Holdings'], ['inv-made', 'What it is made of'], ['inv-return', 'Total return'], ['inv-worth', 'Worth over time'], ['inv-dividends', 'Dividends'], ['inv-moves', 'Investment transactions']],
};
const wants = id => !S.out.off.has(id);

export function openExport() {
  const d = $('dialog'), o = S.out, groups = Object.entries(PARTS).filter(([g]) => (g === 'Investments' ? investments().length : S.tx.length));
  const draw = () => {
    const fits = ([, , only]) => !only || only === o.as, shown = groups.map(([g, list]) => [g, list.filter(fits)]), words = S.tx.length ? filterWords() : [], v = S.tx.length ? slice() : null;
    const box = (checked, some, text, change) => { const i = h('input', { type: 'checkbox', checked, onchange: e => { change(e.target.checked); draw(); } }); i.indeterminate = some; return h('label', { class: 'check' }, i, text); };
    const any = shown.some(([, list]) => list.some(p => wants(p[0])));
    const at = document.activeElement?.closest?.('#dialog label')?.textContent;
    d.replaceChildren(h('form', { class: 'export', onsubmit: e => { e.preventDefault(); d.close(); o.as === 'pdf' ? printPdf() : saveExcel(); } },
      h('h2', {}, 'Export'),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Format' }, [['pdf', 'PDF'], ['excel', 'Excel']].map(([k, name]) => h('button', { type: 'button', 'aria-pressed': String(o.as === k), onclick: () => { o.as = k; draw(); } }, name))),
      h('div', { class: 'parts' }, shown.map(([g, list]) => { const on = list.filter(p => wants(p[0])).length; return h('fieldset', {}, h('legend', {}, box(on === list.length, on > 0 && on < list.length, g, yes => list.forEach(p => (yes ? o.off.delete(p[0]) : o.off.add(p[0]))))), list.map(([id, name]) => box(wants(id), false, name, yes => (yes ? o.off.delete(id) : o.off.add(id))))); })),
      v && h('p', { class: 'muted' }, v.now.length ? `Spending and income follow the filters: ${day(v.from)} to ${day(v.to)}${words.length ? `, ${words.join(', ')}` : ''}.` : 'Nothing matches the filters, so there is no spending or income to export.'),
      h('p', { class: 'muted' }, o.as === 'pdf' ? 'In the print window, choose “Save as PDF”.' : 'A summary page comes first, with a link to every sheet.', ' The file is not encrypted: keep it somewhere safe.'),
      h('footer', {}, h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel'), h('button', { class: 'btn primary', disabled: !any }, o.as === 'pdf' ? 'Make the PDF' : 'Download Excel'))));
    if (at) [...d.querySelectorAll('label')].find(l => l.textContent === at)?.querySelector('input')?.focus();
  };
  d.onclose = null;
  draw();
  if (!d.open) d.showModal();
}
function printPdf() {
  buildReport();
  if (!$('report').childElementCount) { toast('There is nothing to export in these parts.'); return; }
  setTimeout(() => print(), 60);
}

/** The sheets of the Excel file. The first is the summary, whose figures follow the totals on the other sheets. */
export function excelSheets(made = Date.now()) {
  const v = S.tx.length ? slice() : null, sheets = [], put = (name, what, ...tables) => { const list = tables.filter(t => t?.rows.length); if (list.length) sheets.push({ name, what, tables: list }); return list.length ? sheets.length : null; };
  const figures = [], figure = (name, value, total, more) => figures.push([name, { v: value, type: 'money', currency: S.currency ?? undefined, total: total ?? undefined, ...more }]);
  const column = (sheet, table, name) => (sheet ? [sheet, table, sheets[sheet - 1].tables[table].columns.findIndex(c => c.name === name)] : null);
  if (v?.now.length) {
    const spent = sum(v.spend.map(x => x.abs)), got = sum(v.income.map(x => x.abs));
    const months = wants('months') && put('Months', 'Spending by group and income, month by month', T.monthTable(v)), cats = put('Categories', 'Spending and income by category', wants('split') && T.categoryTable(v, v.spend, 'Spending'), wants('income') && T.categoryTable(v, v.income, 'Income'));
    if (wants('index')) put('Payees', 'What was paid to and received from each', T.payeeTable(v));
    if (wants('recurring')) put('Recurring', 'Payments that repeat', T.recurringTable());
    if (wants('ledger')) put('Transactions', 'Every transaction in the filters', T.ledgerTable(v));
    const hasSplit = cats && wants('split') && v.spend.length;
    figure('Spent', spent, months ? column(months, 0, 'Spent') : hasSplit ? column(cats, 0, 'Total') : null);
    figure('Spent a month', spent / v.months);
    figure('Income', got, months ? column(months, 0, 'Income') : null);
    figure('Left over', got - spent, months ? column(months, 0, 'Left') : null);
  }
  if (v) {
    const where = wants('where') && put('Accounts', 'What each account holds', T.accountTable());
    if (S.banks.length || S.accounts.length || S.foreign.length) figure('You have now', picture().total, where ? column(where, 0, 'Value') : null);
    if (wants('statements')) put('Card statements', 'Each statement and its bank bill', T.statementTable(v));
    if (wants('each')) for (const { name, table } of T.accountSheets(v)) put(name, 'Transactions of this account', table);
  }
  const all = investments();
  for (const one of all) {
    const q = withLive(one), tail = all.length > 1 ? ` ${q.no}` : '', money = { currency: 'ILS' };
    const held = wants('inv-holdings') && put(`Holdings${tail}`, 'Every holding in the investment account', T.holdingTable(q));
    figure(`Investments${tail}, ${q.live ? 'at live prices' : `on ${day(q.now.t)}`}`, worth(q.now), held ? column(held, 0, 'Worth') : null, money);
    if (wants('inv-made')) put(`Breakdown${tail}`, 'The investment account by sector, type and currency', T.madeTable(q, 'sector', 'By sector'), T.madeTable(q, 'type', 'By type'), T.madeTable(q, 'currency', 'By currency'));
    if (q.all.length > 1) {
      const { of, from } = returnOver(q);
      figure(`Return after tax since ${day(from.result.t)}`, resultOf(of(null), {}).total, null, money);
      if (wants('inv-return')) put(`Total return${tail}`, 'Price, exchange rate, dividends, tax and inflation for each holding', T.returnTable(q));
      if (wants('inv-worth')) put(`Worth over time${tail}`, 'The investment account in each report', T.overTimeTable(q));
    }
    const d = T.dividendTables(q);
    if (d) { const s = wants('inv-dividends') && put(`Dividends${tail}`, 'By month and by who paid', d.months, d.payers); figure(`Dividends after tax${tail}`, sum(d.d.gross) - sum(d.d.tax), s ? column(s, 0, 'After tax') : null, money); }
    if (wants('inv-moves')) put(`Trades${tail}`, 'Every transaction in the investment reports', T.tradeTable(q));
  }
  const words = v ? filterWords() : [];
  const summary = { name: 'Summary', tables: [
    { title: 'Summary', note: [v && `${day(v.from)} to ${day(v.to)}`, words.length && `only: ${words.join(' · ')}`, `made ${day(made)}`].filter(Boolean).join(' · '), columns: [{ name: 'Figure', type: 'text' }, { name: 'Amount', type: 'money' }], rows: figures },
    { title: 'In this file', columns: [{ name: 'Sheet', type: 'text' }, { name: 'What it has', type: 'text' }, { name: 'Rows', type: 'int' }], rows: sheets.map((s, i) => [{ v: s.name, link: i + 1 }, s.what, sum(s.tables.map(t => t.rows.length))]) }] };
  return [summary, ...sheets];
}
async function saveExcel() {
  try {
    const sheets = excelSheets(), v = S.tx.length ? slice() : null;
    if (sheets.length < 2) { toast('There is nothing to export in these parts.'); return; }
    download(v ? `Spending ${iso(v.from)} to ${iso(v.to)}.xlsx` : `Investments ${iso(Date.now())}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', await workbook(sheets));
    toast(`Excel file made, with ${sheets.length} sheets. It is not encrypted: keep it somewhere safe.`);
  } catch (e) { console.error(e); toast('The Excel file could not be made.'); }
}
