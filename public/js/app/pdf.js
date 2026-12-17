// The PDF: the report, printed by the browser.
import { toast } from '../dom.js';
import { CATEGORIES, GROUPS } from '../lexicon.js';
import { report } from '../report.js';
import { earning, matchesRecurring, slice, spending } from './filter.js';
import { $, S, iso, money } from './state.js';
import { groupIds } from './ui.js';

/** What is filtered, in words. The period is always in the report's title. */
function filterWords() {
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
export const TITLE = document.title;
/** Runs for the button and for the browser's own Print command alike. */
export function buildReport() {
  const v = S.tx.length ? slice() : null;
  if (!v?.now.length) { $('report').replaceChildren(); return; }
  document.title = `Spending ${iso(v.from)} to ${iso(v.to)}`; // becomes the file name
  $('report').replaceChildren(...report(v, { money, spending, earning, statements: S.statements, loneBills: S.bills, filters: filterWords(), made: Date.now(),
    recurring: S.recurring.filter(r => r.active && matchesRecurring(r) && spending({ out: true, cat: r.cat, t: r.last })) }));
}
export function exportPdf() {
  if (!slice().now.length) { toast('Nothing matches these filters, so there is nothing to export.'); return; }
  toast('In the print window, choose “Save as PDF”. Long reports take a moment.');
  setTimeout(() => print(), 60);
}
