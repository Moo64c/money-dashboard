import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The screens need a browser, so no other test loads them: one stray bracket there would leave the page empty.
test('every script of the page can be read', async () => {
  const root = fileURLToPath(new URL('../public/js/', import.meta.url)), files = readdirSync(root, { recursive: true }).filter(f => f.endsWith('.js'));
  const bad = await Promise.all(files.map(f => new Promise(done => execFile(process.execPath, ['--input-type=module', '--check'], (e, _, err) => done(e && `${f}: ${err.slice(0, 300)}`)).stdin.end(readFileSync(root + f)))));
  assert.ok(files.length > 30);
  assert.deepEqual(bad.filter(Boolean), []);
});
