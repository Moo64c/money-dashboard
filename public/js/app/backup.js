// Exporting category choices to a file, and importing them from one: to move them to another browser or the
// GitHub Pages copy, or to keep a backup. A file can be encrypted with the dashboard's password.
import { download, h, toast } from '../dom.js';
import * as vault from '../vault.js';
import { mergeRules, readRules, recompute, setRules } from './data.js';
import { render } from './frame.js';
import { $, RULES_KIND, S, count, iso } from './state.js';

const sizeOf = r => count(r.payees.length + r.words.length + Object.keys(r.single).length, 'choice');
const pieces = r => [count(r.payees.length, 'payee'), count(r.words.length, 'rule'), count(Object.keys(r.single).length, 'single payment'), count(Object.keys(r.cats).length, 'own category', 'own categories')].join(', ');
const redraw = () => (S.raw.length ? recompute() : render());

export async function exportRules(locked) {
  const data = { kind: RULES_KIND, ...S.rules }, name = `categories-${iso(Date.now())}${locked ? '-encrypted' : ''}.json`;
  download(name, 'application/json', JSON.stringify(locked ? await vault.seal('categories-export', data) : data, null, locked ? 0 : 1));
  toast(locked ? `Exported ${sizeOf(S.rules)}, encrypted with your password.` : `Exported ${sizeOf(S.rules)}. The file is not encrypted: keep it somewhere safe.`);
}

/** A file may not allow outside requests: that is asked for here only. */
const quiet = r => { r.accounts.outside = S.rules.accounts?.outside === true; return r; };

/** What the file holds, opened with the password when it is encrypted. */
async function contents(file) {
  const j = JSON.parse(await file.text());
  if (!vault.isLocked(j)) return quiet(readRules(j));
  const what = j.what === 'categories' ? 'categories' : 'categories-export';
  // Made with this password, or with the same key (the password since changed): no need to ask.
  if (vault.ready()) { try { return quiet(readRules(await vault.open(what, j))); } catch { /* another key */ } }
  return quiet(readRules(await askPassword(file.name, async pw => { const key = await vault.unlock(j.key, pw); return key && vault.open(what, j, key); })));
}

function askPassword(name, tryIt) {
  return new Promise((resolve, reject) => {
    const d = $('dialog'), input = h('input', { class: 'field', type: 'password', autocomplete: 'off', required: true }), note = h('p', { class: 'muted', role: 'status' });
    let done = false;
    d.onclose = () => { if (!done) reject(new DOMException('Cancelled', 'AbortError')); };
    d.replaceChildren(h('form', { class: 'newcat', onsubmit: async e => {
      e.preventDefault(); note.textContent = 'Opening…';
      const value = await tryIt(input.value).catch(() => null);
      if (!value) { note.textContent = 'That is not the password this file was exported with.'; input.select(); return; }
      done = true; d.close(); resolve(value);
    } }, h('h2', {}, 'Encrypted file'), h('p', {}, `${name} was exported with another password. Type that one to import it.`),
    h('label', {}, 'Password', input), note,
    h('footer', {}, h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel'), h('button', { class: 'btn primary' }, 'Open'))));
    if (!d.open) d.showModal();
    input.focus();
  });
}

/** Asks whether to add the file's choices to mine or replace mine, and does it, with undo. */
export async function importRules(file) {
  let r;
  try { r = await contents(file); } catch (e) {
    if (e.name !== 'AbortError') { console.error(e); toast(`${file.name}: this is not a categories file exported from this dashboard.`); }
    return;
  }
  const empty = !S.rules.payees.length && !S.rules.words.length && !Object.keys(S.rules.single).length && !Object.keys(S.rules.cats).length;
  const apply = (next, text) => { const before = structuredClone(S.rules); $('dialog').close(); setRules(next); redraw(); toast(text, 'Undo', () => { setRules(before); redraw(); }); };
  if (empty) { apply({ ...r }, `Imported ${sizeOf(r)}.`); return; }
  const d = $('dialog');
  d.onclose = null;
  d.replaceChildren(h('div', { class: 'newcat' }, h('h2', {}, 'Import category choices'),
    h('p', {}, h('bdi', {}, file.name), ` has ${pieces(r)}.`),
    h('p', { class: 'muted' }, `You have ${pieces(S.rules)}. Adding keeps yours; where both say something about the same payee, rule or payment, the file wins.`),
    h('footer', {}, h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel'),
      h('button', { type: 'button', class: 'btn', onclick: () => apply({ ...r }, `Replaced your choices with ${sizeOf(r)} from the file.`) }, 'Replace mine'),
      h('button', { type: 'button', class: 'btn primary', onclick: () => apply(mergeRules(S.rules, r), `Added ${sizeOf(r)} from the file.`) }, 'Add to mine'))));
  if (!d.open) d.showModal();
}

/** Opens a file picker for a categories file only. */
export function pickImport() {
  const input = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => { const f = input.files[0]; input.remove(); if (f) importRules(f); } });
  document.body.append(input);
  input.click();
}

/** The buttons, wherever choices are shown. */
export const backupTools = () => [
  h('button', { type: 'button', class: 'btn', onclick: pickImport, title: 'Add choices from a file exported earlier, here or in another browser' }, 'Import'),
  h('button', { type: 'button', class: 'btn', onclick: () => exportRules(false), title: 'A JSON file anyone can read' }, 'Export'),
  !S.guest && h('button', { type: 'button', class: 'btn', onclick: () => exportRules(true), title: 'Opens with your password, in any browser' }, 'Export encrypted'),
];
