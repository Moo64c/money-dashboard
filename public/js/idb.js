// The browser's own database (IndexedDB), one small key-value store. Holds only what vault.js has sealed.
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
export const get = key => within('readonly', s => s.get(key));
export const put = (key, value) => within('readwrite', s => s.put(value, key));
export const remove = key => within('readwrite', s => s.delete(key));
