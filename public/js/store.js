// Category choices, encrypted (vault.js). Uploaded files never go through here (see files.js).
// In the container they are one small file it keeps; as a plain web page, with no container, this browser keeps them.
import * as idb from './idb.js';
import * as vault from './vault.js';

const PLACE = 'saved/categories.json';
export const inBrowser = document.querySelector('meta[name="keeps"]')?.content === 'browser';
const others = typeof BroadcastChannel === 'function' ? new BroadcastChannel('categories') : null;

/** As kept: sealed, plain from before there was a password, or null. Throws when the container cannot be reached. */
export async function read() {
  if (inBrowser) return (await idb.get('categories')) ?? null;
  const r = await fetch(PLACE, { cache: 'no-store' });
  if (r.status === 204) return null;
  if (!r.ok) throw new Error(`Loading saved categories: ${r.status}`);
  const text = await r.text();
  return text.trim() ? JSON.parse(text) : null;
}
export const load = async () => { const x = await read(); return vault.isLocked(x) ? vault.open('categories', x) : x; };

/** Puts exactly this, sealed or null for nothing. */
export async function write(box) {
  if (inBrowser) await (box ? idb.put('categories', box) : idb.remove('categories'));
  else if (!(await fetch(PLACE, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: box ? JSON.stringify(box) : '' })).ok) throw new Error('Saving categories');
  others?.postMessage('changed');
}

let next = null, busy = false;
/** Saves the latest version; calls done(true | false) after each attempt. */
export async function save(data, done) {
  next = data;
  if (busy) return;
  busy = true;
  while (next !== null) {
    const now = next;
    next = null;
    let ok = false;
    try { await write(await vault.seal('categories', now)); ok = true; } catch (e) { console.error(e); }
    if (next === null) done(ok);
  }
  busy = false;
}
/** Another tab of this browser changed the choices. */
export const onChange = run => { if (others) others.onmessage = run; };
