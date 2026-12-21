import test from 'node:test';
import assert from 'node:assert/strict';
import { SECTORS, aboutOf, tickers } from '../public/js/sectors.js';

test('a holding is known by its ticker, however the report writes it', () => {
  for (const name of ['NVIDIA(NVDA)', 'NVIDIA (NVDA US)', 'NVDA US', 'Nvidia Corp', 'NVIDIA(NVDA']) assert.deepEqual(aboutOf(name), { sector: 'tech', type: 'stock' }, name);
  assert.deepEqual(aboutOf('VANGUARD TOTAL(VTI)'), { sector: 'broad', type: 'fund' });
  assert.deepEqual(aboutOf('REALTY(O US)'), { sector: 'property', type: 'stock' });
  assert.deepEqual(tickers('ACME LONG NAME(US)'), []);
});

test('one nobody knows is not guessed, and your choice wins', () => {
  assert.deepEqual(aboutOf('ACME LONG NAME(US)'), { sector: null, type: null });
  assert.deepEqual(aboutOf('ACME LONG NAME(US)', 'health'), { sector: 'health', type: 'stock' });
  assert.deepEqual(aboutOf('NVIDIA(NVDA)', 'energy'), { sector: 'energy', type: 'stock' });
  assert.deepEqual(aboutOf('NVIDIA(NVDA)', 'nonsense').sector, 'tech');
  assert.ok(Object.keys(SECTORS).length > 10);
});
