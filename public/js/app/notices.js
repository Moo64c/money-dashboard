// Notices above the charts, which can be dismissed.
import { h } from '../dom.js';
import { renderView } from './frame.js';
import { S, count } from './state.js';

/** Notices that were dismissed, in this browser. Each comes back once the files change, because it may then say something new. */
export const HUSHED = 'dismissed-notices';
// A fingerprint of the files, not the numbers themselves: this is kept unencrypted.
const filesNow = () => { let n = 2166136261; for (const c of [S.raw.length, S.statements.length, S.start, S.end].join('|')) n = Math.imul(n ^ c.charCodeAt(0), 16777619); return (n >>> 0).toString(36); };
function hushed() { try { const j = JSON.parse(localStorage.getItem(HUSHED)); return j?.files === filesNow() && Array.isArray(j.ids) ? j.ids : []; } catch { return S.hushed ?? []; } }
function hush(ids) { S.hushed = ids; try { ids.length ? localStorage.setItem(HUSHED, JSON.stringify({ files: filesNow(), ids })) : localStorage.removeItem(HUSHED); } catch { /* private window: until the next refresh */ } renderView(); }
let tucked = [];
export function notice(id, { alert }, ...body) {
  if (hushed().includes(id)) { tucked.push(id); return null; }
  return h('div', { class: `notice ${alert ? 'alert' : ''}` }, body, h('button', { type: 'button', class: 'close', title: 'Dismiss', 'aria-label': 'Dismiss this notice', onclick: () => { hush([...hushed(), id]); document.querySelector('.tucked button')?.focus({ preventScroll: true }); } }, '×'));
}
/** What was dismissed can be brought back, since some of it explains the totals. */
export function tuckedLine() {
  const n = tucked.length; tucked = [];
  return n > 0 && h('p', { class: 'tucked muted' }, `${count(n, 'notice')} dismissed. `, h('button', { type: 'button', class: 'link', onclick: () => hush([]) }, 'Show'));
}
