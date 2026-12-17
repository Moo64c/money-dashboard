// Category choices, kept by the container in one small file. Uploaded files never go through here (see files.js).
const PLACE = 'saved/categories.json';
const others = typeof BroadcastChannel === 'function' ? new BroadcastChannel('categories') : null;

/** The saved choices, null when there are none yet. Throws when the container cannot be reached. */
export async function load() {
  const r = await fetch(PLACE, { cache: 'no-store' });
  if (r.status === 204) return null;
  if (!r.ok) throw new Error(`Loading saved categories: ${r.status}`);
  const text = await r.text();
  return text.trim() ? JSON.parse(text) : null;
}

let next = null, busy = false;
/** Saves the latest version; calls done(true | false) after each attempt. */
export async function save(data, done) {
  next = JSON.stringify(data);
  if (busy) return;
  busy = true;
  while (next !== null) {
    const body = next;
    next = null;
    let ok = false;
    try { ok = (await fetch(PLACE, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body })).ok; } catch { /* reported through done */ }
    if (ok) others?.postMessage('changed');
    if (next === null) done(ok);
  }
  busy = false;
}
/** Another tab of this browser changed the choices. */
export const onChange = run => { if (others) others.onmessage = run; };
