// The uploaded files, kept in this browser (IndexedDB) until "Clear". They never leave this computer.
const others = typeof BroadcastChannel === 'function' ? new BroadcastChannel('files') : null;

const wait = r => new Promise((yes, no) => { r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); });
async function within(mode, work) {
  const open = indexedDB.open('spending', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('files');
  const db = await wait(open);
  try {
    const t = db.transaction('files', mode), done = new Promise((yes, no) => { t.oncomplete = yes; t.onabort = t.onerror = () => no(t.error); });
    const [result] = await Promise.all([wait(work(t.objectStore('files'))), done]);
    return result;
  } finally { db.close(); }
}

// One at a time and in order, so a save that is still running can never land after "Clear".
let last = Promise.resolve();
const queue = job => (last = last.catch(() => {}).then(job));

export const load = () => queue(() => within('readonly', s => s.get('sheets'))).then(x => x ?? []);
export const save = sheets => queue(() => within('readwrite', s => s.put(sheets, 'sheets'))).then(() => { others?.postMessage('changed'); navigator.storage?.persist?.().catch(() => {}); });
export const clear = () => queue(() => within('readwrite', s => s.clear())).then(() => others?.postMessage('changed'));
/** Another tab of this browser added, changed or cleared the files. */
export const onChange = run => { if (others) others.onmessage = run; };
