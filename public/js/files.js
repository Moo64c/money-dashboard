// The uploaded files, kept in this browser until "Clear", encrypted (vault.js). They never leave this computer.
import * as idb from './idb.js';
import * as vault from './vault.js';

const others = typeof BroadcastChannel === 'function' ? new BroadcastChannel('files') : null;

// One at a time and in order, so a save that is still running can never land after "Clear".
let last = Promise.resolve();
const queue = job => (last = last.catch(() => {}).then(job));

/** As kept: sealed, or a plain list from before there was a password. */
export const read = () => queue(() => idb.get('sheets'));
export const load = () => read().then(x => (vault.isLocked(x) ? vault.open('files', x) : x ?? []));
export const save = sheets => queue(async () => idb.put('sheets', await vault.seal('files', sheets))).then(() => { others?.postMessage('changed'); navigator.storage?.persist?.().catch(() => {}); });
export const clear = () => queue(() => idb.remove('sheets')).then(() => others?.postMessage('changed'));
/** Another tab of this browser added, changed or cleared the files. */
export const onChange = run => { if (others) others.onmessage = run; };
