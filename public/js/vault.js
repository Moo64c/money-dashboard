// Encryption for everything the dashboard keeps: your files in this browser, and your category choices.
// A random AES-256 key encrypts the data. Your password, stretched by PBKDF2 (SHA-256, a million rounds),
// encrypts that key, so changing the password does not mean encrypting everything again.
// Nothing here is ever sent anywhere; without the password the saved data is unreadable, also to us.

const KIND = 'spending-dashboard-locked', ROUNDS = 1_000_000, utf8 = new TextEncoder(), subtle = crypto.subtle;
const random = n => crypto.getRandomValues(new Uint8Array(n));
const from64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
function to64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); }
const squeeze = async (bytes, way) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(way)).arrayBuffer());

/** Something this module sealed. */
export const isLocked = x => x?.kind === KIND && x.v === 1 && typeof x.key?.key === 'string';
/** Two seals made with the same password and key. */
export const sameLock = (a, b) => a?.key === b?.key && a?.salt === b?.salt;

async function stretch(password, { salt, rounds }) {
  if (!Number.isInteger(rounds) || rounds < 100_000 || rounds > 50_000_000) throw new Error('This is not a lock made by this dashboard.');
  const base = await subtle.importKey('raw', utf8.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: from64(salt), iterations: rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
}
async function lockWith(key, password) {
  const lock = { v: 1, rounds: ROUNDS, salt: to64(random(16)), iv: to64(random(12)) };
  lock.key = to64(new Uint8Array(await subtle.wrapKey('raw', key, await stretch(password, lock), { name: 'AES-GCM', iv: from64(lock.iv) })));
  return lock;
}
async function openLock(lock, password, extractable) {
  try { return await subtle.unwrapKey('raw', from64(lock.key), await stretch(password, lock), { name: 'AES-GCM', iv: from64(lock.iv) }, 'AES-GCM', extractable, ['encrypt', 'decrypt']); } catch (e) { if (e.name === 'OperationError') return null; throw e; }
}

/** A new key, locked with this password. The key itself can never be read out of the browser. */
export async function create(password) {
  const key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const lock = await lockWith(key, password);
  return { key: await subtle.importKey('raw', await subtle.exportKey('raw', key), 'AES-GCM', false, ['encrypt', 'decrypt']), lock };
}
/** The key in a lock, or null when the password is wrong. */
export const unlock = async (lock, password) => openLock(lock, password, false);
/** The same key under a new password. */
export async function rekey(lock, password, next) {
  const key = await openLock(lock, password, true);
  return key && lockWith(key, next);
}

/** The key in use since the password was given. */
let session = null;
export const use = s => { session = s; };
export const ready = () => Boolean(session);

/** `what` is part of what is checked, so one sealed thing cannot be passed off as another. */
export async function seal(what, value, s = session) {
  if (!s) throw new Error('Locked');
  const iv = random(12), packed = await squeeze(utf8.encode(JSON.stringify(value)), new CompressionStream('gzip'));
  const data = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8.encode(`${KIND}/${what}`) }, s.key, packed));
  return { kind: KIND, v: 1, what, key: s.lock, iv: to64(iv), data: to64(data) };
}
/** What was sealed; throws when this key did not seal it or it was changed since. */
export async function open(what, box, key = session?.key) {
  if (!isLocked(box) || box.what !== what) throw new Error('This is not something this dashboard sealed.');
  const packed = await subtle.decrypt({ name: 'AES-GCM', iv: from64(box.iv), additionalData: utf8.encode(`${KIND}/${what}`) }, key, from64(box.data));
  return JSON.parse(new TextDecoder().decode(await squeeze(new Uint8Array(packed), new DecompressionStream('gzip'))));
}
