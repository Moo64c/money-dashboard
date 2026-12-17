// The first screen: choose a password, or give it. Nothing saved can be read before this.
import { h } from '../dom.js';
import * as files from '../files.js';
import * as store from '../store.js';
import * as vault from '../vault.js';
import { $, RULES_KIND, noRules } from './state.js';

const WHAT = { categories: 'your category choices', files: 'the files saved in this browser' };
const blankRules = () => ({ kind: RULES_KIND, ...noRules() });

/** Resolves once the data can be read: { guest } is true for a visit that saves nothing. */
export function unlock() {
  return new Promise(done => { start(done).catch(e => { console.error(e); screen('Something went wrong', [h('p', {}, 'The saved data could not be opened. Refresh to try again.')]); }); });
}

function screen(title, body, { form, onsubmit } = {}) {
  $('status').replaceChildren(); $('actions').replaceChildren();
  const zone = h(form ? 'form' : 'div', { class: 'zone lock', ...(form ? { onsubmit: e => { e.preventDefault(); onsubmit(); } } : {}) }, h('h2', {}, title), body);
  $('main').replaceChildren(h('div', { class: 'empty' }, zone));
  zone.querySelector('input:not([type="hidden"]):not([autocomplete="username"])')?.focus();
  return zone;
}
const field = (label, auto, more = {}) => h('label', { class: 'pw' }, label, h('input', { class: 'field', type: 'password', autocomplete: auto, required: true, ...more }));
// Lets a password manager tell this dashboard's password from others.
const user = () => h('input', { type: 'text', autocomplete: 'username', value: 'Spending dashboard', hidden: true, readOnly: true, 'aria-hidden': 'true' });
const note = () => h('p', { class: 'note', role: 'alert' });
const busy = (form, on) => form.querySelectorAll('button, input').forEach(x => { x.disabled = on; });
const guest = done => h('button', { type: 'button', class: 'link', onclick: () => done({ guest: true }) }, 'Continue without saving anything');

async function start(done) {
  let rules, reachable = true;
  try { rules = await store.read(); } catch (e) { console.error(e); reachable = false; }
  const kept = await files.read().catch(() => null);
  const locked = [['categories', rules], ['files', kept]].filter(([, x]) => vault.isLocked(x));
  if (locked.length) return ask(done, locked, { reachable, rules, kept });
  if (!reachable) {
    return screen('The container cannot be reached', [h('p', {}, 'Your category choices are kept by the dashboard’s container, so it has to be running before you choose a password.'),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn primary', onclick: () => location.reload() }, 'Try again'), guest(done))]);
  }
  return choose(done, { rules, kept });
}

/** First visit, or data from before there were passwords: pick one. */
function choose(done, { rules, kept }) {
  const pw = field('Password', 'new-password', { minLength: 8 }), again = field('Again', 'new-password'), msg = note(), had = rules || kept?.length;
  const form = screen('Choose a password', [
    h('p', {}, `It encrypts ${had ? 'what you have saved so far and ' : ''}everything you save from now on: your files and your category choices. You will be asked for it each time you open the dashboard.`),
    h('p', { class: 'muted' }, 'There is no way to recover it. If you forget it, the saved data has to be erased and your bank files added again. A few unrelated words make a strong one that is easy to remember.'),
    user(), pw, again, msg, h('div', { class: 'row' }, h('button', { class: 'btn primary' }, 'Encrypt and continue'), guest(done)),
  ], { form: true, onsubmit: async () => {
    const p = pw.lastChild.value;
    if (p.length < 8) { msg.textContent = 'Use at least 8 characters.'; return; }
    if (p !== again.lastChild.value) { msg.textContent = 'The two passwords are not the same.'; again.lastChild.select(); return; }
    busy(form, true); msg.textContent = 'Encrypting…';
    try {
      vault.use(await vault.create(p));
      // Written right away, so the next visit, or another browser, asks for this password.
      await store.write(await vault.seal('categories', rules || blankRules()));
      if (kept?.length) await files.save(kept);
      done({ guest: false });
    } catch (e) { console.error(e); vault.use(null); busy(form, false); msg.textContent = 'Saving failed, so nothing was changed. Try again.'; }
  } });
}

/** Give the password. Anything it does not open was locked with another one: that one, or erase it. */
function ask(done, locked, { reachable }) {
  const open = new Map(); // what -> { key, lock, value }
  const pw = field('Password', 'current-password'), next = field('New password', 'new-password', { minLength: 8, required: false }), again = field('New password again', 'new-password', { required: false });
  const changing = h('div', { class: 'change', hidden: true }, next, again), msg = note();
  const left = () => locked.filter(([what]) => !open.has(what));
  const erase = async () => {
    const names = left().map(([what]) => WHAT[what]).join(' and ');
    if (!confirm(`Erase ${names}? This cannot be undone. Your bank files can be added again afterwards.`)) return;
    for (const [what] of left()) { await (what === 'files' ? files.clear() : store.write(null)); open.set(what, null); }
    finish();
  };
  const form = screen('Unlock your dashboard', [
    h('p', {}, 'Your files and category choices are encrypted with your password.'),
    user(), pw, changing, msg,
    h('div', { class: 'row' }, h('button', { class: 'btn primary' }, 'Unlock'), h('button', { type: 'button', class: 'link', onclick: e => { changing.hidden = !changing.hidden; e.target.textContent = changing.hidden ? 'Change password' : 'Keep the password'; [next, again].forEach(f => { f.lastChild.required = !changing.hidden; f.lastChild.value = ''; }); } }, 'Change password')),
    h('p', { class: 'muted forgot' }, 'Forgot it? ', h('button', { type: 'button', class: 'link', onclick: erase }, 'Erase the saved data'), ' and start again. ', guest(done)),
  ], { form: true, onsubmit: async () => {
    const p = pw.lastChild.value, change = !changing.hidden && next.lastChild.value;
    if (change && change.length < 8) { msg.textContent = 'Use at least 8 characters for the new password.'; return; }
    if (change && change !== again.lastChild.value) { msg.textContent = 'The two new passwords are not the same.'; return; }
    busy(form, true); msg.textContent = 'Unlocking…';
    try {
      for (const [what, box] of left()) {
        // A password changed in another browser still has the same key underneath.
        let key = null;
        for (const o of open.values()) if (o && !key) key = await vault.open(what, box, o.key).then(() => o.key, () => null);
        key ||= [...open.values()].some(o => o && vault.sameLock(o.lock, box.key)) ? null : await vault.unlock(box.key, p);
        if (key) open.set(what, { key, lock: box.key, value: await vault.open(what, box, key) });
      }
    } catch (e) { console.error(e); msg.textContent = 'The saved data could not be read.'; busy(form, false); return; }
    busy(form, false);
    if (left().length === locked.length) { msg.textContent = 'That is not the password.'; pw.lastChild.select(); return; }
    if (left().length) { msg.textContent = `This password opened ${locked.filter(([w]) => open.get(w)).map(([w]) => WHAT[w]).join(' and ')}, but ${left().map(([w]) => WHAT[w]).join(' and ')} ${left().length > 1 ? 'were' : 'was'} locked with another password. Type that one, or use “Erase” below.`; pw.lastChild.value = ''; return; }
    finish(change ? p : null, change);
  } });

  async function finish(old, change) {
    busy(form, true);
    try {
      const main = open.get('categories') || open.get('files');
      let session = main && { key: main.key, lock: main.lock };
      if (change) session = { key: main.key, lock: await vault.rekey(main.lock, old, change) };
      if (!session) session = await vault.create(await newPassword());
      vault.use(session);
      // Bring everything under the one lock in use. Category choices in the container are only written when it can be reached.
      const c = open.get('categories'), f = open.get('files');
      if (reachable && (change || !c || !vault.sameLock(c.lock, session.lock))) await store.write(await vault.seal('categories', c?.value || (await store.load().catch(() => null)) || blankRules()));
      if (f && (change || !vault.sameLock(f.lock, session.lock))) await files.save(f.value);
      const plain = await files.read();
      if (Array.isArray(plain) && plain.length) await files.save(plain);
      done({ guest: false });
    } catch (e) { console.error(e); busy(form, false); msg.textContent = 'Saving failed. Your password and data are as they were; try again.'; }
  }
  /** Everything was erased: the next password is a new one. */
  function newPassword() {
    return new Promise(resolve => {
      const p1 = field('New password', 'new-password', { minLength: 8 }), p2 = field('Again', 'new-password'), m = note();
      screen('Choose a new password', [h('p', {}, 'The old data is gone. Choose a password for what you save from now on.'), user(), p1, p2, m, h('div', { class: 'row' }, h('button', { class: 'btn primary' }, 'Continue'))],
        { form: true, onsubmit: () => { const p = p1.lastChild.value; if (p.length < 8) m.textContent = 'Use at least 8 characters.'; else if (p !== p2.lastChild.value) m.textContent = 'The two passwords are not the same.'; else { m.textContent = 'Encrypting…'; resolve(p); } } });
    });
  }
}
