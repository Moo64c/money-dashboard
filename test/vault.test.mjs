import test from 'node:test';
import assert from 'node:assert/strict';
import * as vault from '../public/js/vault.js';

const sheets = [{ file: 'a.xlsx', sheet: { name: 'x', rows: [['תאריך', 'תיאור', 'חובה'], [46203, 'שופרסל', 120.5]] }, layout: { header: 0, cols: { date: 0 } } }];

test('sealed data opens with the password, and only with it', async () => {
  const s = await vault.create('correct horse battery');
  const box = await vault.seal('files', sheets, s);
  assert.equal(vault.isLocked(box), true);
  assert.ok(!JSON.stringify(box).includes('שופרסל') && !JSON.stringify(box).includes('120.5'));
  assert.deepEqual(await vault.open('files', box, s.key), sheets);
  assert.equal(await vault.unlock(box.key, 'wrong password'), null);
  assert.deepEqual(await vault.open('files', box, await vault.unlock(box.key, 'correct horse battery')), sheets);
  // The same thing sealed twice looks different, and the key cannot be read out.
  assert.notEqual((await vault.seal('files', sheets, s)).data, box.data);
  await assert.rejects(crypto.subtle.exportKey('raw', s.key));
});

test('tampering, swapping and someone else’s key are all refused', async () => {
  const s = await vault.create('first password'), other = await vault.create('first password');
  const box = await vault.seal('categories', { payees: [] }, s);
  const flip = { ...box, data: (box.data[0] === 'A' ? 'B' : 'A') + box.data.slice(1) };
  await assert.rejects(vault.open('categories', flip, s.key));
  await assert.rejects(vault.open('files', { ...box, what: 'files' }, s.key));
  await assert.rejects(vault.open('categories', box, other.key));
  await assert.rejects(vault.unlock({ ...box.key, rounds: 10 }, 'first password'));
});

test('a new password keeps the same key, so older data still opens', async () => {
  const s = await vault.create('old password');
  const box = await vault.seal('files', sheets, s);
  const lock = await vault.rekey(s.lock, 'old password', 'new password');
  assert.equal(await vault.rekey(s.lock, 'not it', 'x'), null);
  assert.equal(await vault.unlock(lock, 'old password'), null);
  assert.deepEqual(await vault.open('files', box, await vault.unlock(lock, 'new password')), sheets);
});
