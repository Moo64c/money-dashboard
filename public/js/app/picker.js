// Choosing a category, and making or changing your own.
import { bdi, h } from '../dom.js';
import { CATEGORIES, GROUPS, inWords, outWords, slotOf } from '../lexicon.js';
import { clean, norm } from '../text.js';
import { recompute, setRules } from './data.js';
import { $, S } from './state.js';
import { slot } from './ui.js';

/** [group id, its categories] for one side of the account, or for both. */
export function categoriesFor(dir) {
  return Object.keys(GROUPS).map(g => [g, Object.entries(CATEGORIES).filter(([id, c]) => c.group === g && (dir === 'both' || (g === 'income') === (dir === 'in') || id === 'own'))]).filter(x => x[1].length);
}
export const catDot = id => h('i', { class: 'sw', style: { background: slot(slotOf(id)) } });
export const dot = group => h('i', { class: 'sw', style: { background: slot(GROUPS[group].slot) } });

/** The button that shows a category and opens the picker. `one` offers changing a single payment instead of all. */
export function catButton({ cat, label = 'Choose…', why, dir, one, change }) {
  const c = CATEGORIES[cat];
  return h('button', { type: 'button', class: `catpick ${c ? '' : 'none'}`, 'aria-haspopup': 'dialog', 'aria-label': c ? `Category: ${c.name}` : label, title: why ? `Why: ${why}` : null, onclick: e => openPicker(e.currentTarget, { cat, dir, one, change }) }, c && catDot(cat), h('span', {}, c ? bdi(c.name) : label));
}
export const categorySelect = (x, dir, change, one) => catButton({ cat: x.cat, why: x.why, dir, change, one });

const lastPicker = { anchor: null, closed: -1e9 };
/** Every category at once, by group and colour. Typing narrows it down; Enter takes the first. */
function openPicker(anchor, { cat, dir, one, change }) {
  const box = $('picker');
  if (lastPicker.anchor === anchor && performance.now() - lastPicker.closed < 300) return; // this click just closed it
  lastPicker.anchor = anchor;
  const buttons = () => [...document.querySelectorAll('#view .catpick')], place = buttons().indexOf(anchor);
  let only = false;
  // The page is drawn again after a change. Keep the keyboard where it was, which in a to-do list is the next one.
  const finish = id => { change(id, only); const all = buttons(); all[Math.min(place, all.length - 1)]?.focus({ preventScroll: true }); };
  const take = id => { box.hidePopover(); if (id !== cat || anchor.closest('.unsure')) finish(id); else anchor.focus({ preventScroll: true }); };
  const create = () => { const word = clean(search.value); box.hidePopover(); editCategory(null, dir, finish, word); };
  const groups = categoriesFor(dir), all = groups.flatMap(g => g[1]);
  const pill = ([id, c], first) => h('button', { type: 'button', class: `pill ${first ? 'first' : ''}`, 'aria-pressed': String(id === cat), onclick: () => take(id) }, catDot(id), bdi(c.name));
  const find = word => {
    const q = norm(word), meant = [outWords, inWords].map(w => w.best(word)?.value.cat);
    const rank = ([id, c]) => { const n = norm(c.name); return n.startsWith(q) ? 0 : n.includes(q) ? 1 : meant.includes(id) ? 2 : norm(GROUPS[c.group].name).includes(q) ? 3 : 9; };
    return all.map(x => [rank(x), x]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  };
  const list = h('div', { class: 'list' });
  const draw = () => {
    const hits = norm(search.value) ? find(search.value) : null;
    list.classList.toggle('found', Boolean(hits));
    list.replaceChildren(...(hits ? hits.map((x, i) => pill(x, i === 0)) : groups.map(([g, cats]) => h('div', { class: 'group', role: 'group', 'aria-label': GROUPS[g].name }, h('div', { class: 'gname' }, GROUPS[g].name), h('div', { class: 'pills' }, cats.map(x => pill(x)))))));
    if (hits && !hits.length) list.append(h('p', { class: 'muted' }, 'No category like that yet.'));
    make.replaceChildren(clean(search.value) ? h('span', {}, 'New category: ', bdi(clean(search.value))) : 'New category…');
  };
  const search = h('input', { type: 'search', class: 'field', dir: 'auto', placeholder: 'Type to find, or pick one', 'aria-label': 'Find a category', oninput: draw,
    onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); const hit = norm(search.value) && find(search.value)[0]; if (hit) take(hit[0]); else if (clean(search.value)) create(); } } });
  const make = h('button', { type: 'button', class: 'link', onclick: create });
  const scope = one && h('div', { class: 'seg', role: 'group', 'aria-label': 'Apply to' }, [[false, `All ${one} payments`], [true, 'Only this one']].map(([v, name]) => h('button', { type: 'button', 'aria-pressed': String(v === only), onclick: e => { only = v; for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); } }, name)));
  draw();
  box.replaceChildren(h('div', { class: 'head' }, search, scope), list, h('footer', {}, make));
  box.onkeydown = e => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key], at = document.activeElement;
    if (!step || (at === search && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const pills = [...box.querySelectorAll('.pill')], i = pills.indexOf(at);
    (i < 0 ? pills[0] : pills[i + step] || (step < 0 ? search : pills[i]))?.focus();
  };
  box.onbeforetoggle = e => { if (e.newState === 'closed') lastPicker.closed = performance.now(); };
  box.style.maxHeight = '';
  box.showPopover();
  // Below the button or above it, whichever has room, so the row being changed stays in sight.
  const a = anchor.getBoundingClientRect(), w = box.offsetWidth, below = innerHeight - a.bottom - 14, above = a.top - 14;
  const under = box.offsetHeight <= below || below >= above, room = Math.max(below, above);
  if (box.offsetHeight > room) box.style.maxHeight = `${Math.max(240, room)}px`;
  const top = under ? a.bottom + 6 : a.top - 6 - box.offsetHeight;
  box.style.left = `${scrollX + Math.max(8, Math.min(a.left, document.documentElement.clientWidth - w - 8))}px`;
  box.style.top = `${scrollY + top}px`;
  search.focus({ preventScroll: true });
}

const inUse = (group, word) => word && norm(word) && Object.entries(CATEGORIES).find(([, c]) => norm(c.name) === norm(word) && (c.group === 'income') === (group === 'income'));
/** Make a category (id = null) or change one. done(id) runs after it is saved. */
export function editCategory(id, dir, done = () => {}, word = '') {
  const d = $('dialog'), old = id && CATEGORIES[id], side = old ? (old.group === 'income' ? 'in' : 'out') : dir;
  const groups = Object.entries(GROUPS).filter(([g]) => g !== 'other' && (side === 'both' || (g === 'income') === (side === 'in')));
  const name = h('input', { class: 'field', dir: 'auto', maxLength: 40, value: old?.name ?? word, 'aria-label': 'Name' });
  const radio = groups.map(([g, v]) => h('label', { class: 'pill' }, h('input', { type: 'radio', name: 'group', value: g, checked: g === old?.group || groups.length === 1, onchange: () => { chosen = true; explain(); } }), dot(g), v.name));
  const group = h('div', { class: 'pills', role: 'radiogroup', 'aria-label': 'Group' }, radio);
  const inGroup = () => group.querySelector('input:checked')?.value;
  const note = h('p', { class: 'muted', role: 'status' });
  let chosen = Boolean(old);
  const explain = () => { note.textContent = inGroup() === 'savings' ? 'Savings are not counted as spending.' : ''; };
  // "Coffee" most likely belongs with food. Only a suggestion, until a group is picked by hand.
  const suggest = () => { const g = !chosen && CATEGORIES[outWords.best(name.value)?.value.cat]?.group, r = g && group.querySelector(`[value="${g}"]`); if (r) { r.checked = true; explain(); } };
  name.addEventListener('input', suggest);
  suggest();
  const submit = e => {
    e.preventDefault();
    const title = clean(name.value), twin = inUse(inGroup(), title);
    if (!title) { note.textContent = 'Give it a name.'; name.focus(); return; }
    if (!inGroup()) { note.textContent = 'Choose a group.'; group.querySelector('input').focus(); return; }
    if (twin && twin[0] !== id) { note.textContent = `There is already a category called ${twin[1].name}.`; name.focus(); return; }
    const key = id || `my-${Date.now().toString(36)}`;
    d.close();
    setRules({ ...S.rules, cats: { ...S.rules.cats, [key]: { name: title, group: inGroup() } } });
    if (S.raw.length) recompute();
    done(key);
  };
  d.onclose = null;
  d.replaceChildren(h('form', { class: 'newcat', onsubmit: submit }, h('h2', {}, old ? 'Change category' : 'New category'),
    h('label', {}, 'Name', name), h('div', {}, h('div', { class: 'gname' }, 'Group'), group), note,
    h('footer', {}, h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel'), h('button', { class: 'btn primary' }, old ? 'Save' : 'Create'))));
  if (!d.open) d.showModal();
  name.focus();
}
