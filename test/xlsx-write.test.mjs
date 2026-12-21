import test from 'node:test';
import assert from 'node:assert/strict';
import { sheetNames, workbook } from '../public/js/xlsx-write.js';
import { readWorkbook } from '../public/js/readers.js';

const at = Date.UTC(2025, 4, 9);
test('a workbook it writes can be read back: text stays text, totals are right, odd values are left empty', async () => {
  const money = { name: 'Amount', type: 'money', currency: 'ILS', sum: true };
  const bytes = await workbook([
    { name: 'Summary', tables: [{ title: 'All', columns: [{ name: 'What', type: 'text' }, { name: 'Value', type: 'text' }], rows: [['Spent', { v: 30.5, type: 'money', currency: 'ILS', total: [1, 0, 2] }], [{ v: 'Rows', link: 1 }, { v: 2, type: 'int' }]] }] },
    { name: 'Rows', tables: [{ columns: [{ name: 'Day', type: 'date' }, { name: 'Payee', type: 'text' }, money], rows: [[at, '=1+1 <b>&"\u0001\uD800', 10.5], [at, '\u05D0\u05D0\u05D0', 20], [null, null, NaN]] }] },
  ]);
  const sheets = await readWorkbook('x.xlsx', bytes.buffer), [a, b] = sheets;
  assert.deepEqual(sheets.map(s => s.name), ['Summary', 'Rows']);
  assert.deepEqual(a.rows.filter(r => r.length).map(r => r.map(String)), [['All'], ['What', 'Value'], ['Spent', '30.5'], ['Rows', '2']]);
  assert.deepEqual(b.rows[1].map(String), [String(at / 864e5 + 25569), '=1+1 <b>&"\uFFFD', '10.5']);
  assert.equal(String(b.rows.at(-1)[2]), '30.5');
});

test('sheet names fit what Excel allows', () => {
  assert.deepEqual(sheetNames(['a/b:c', 'A B C', '', 'x'.repeat(40), 'x'.repeat(40), "'q'"]), ['a b c', 'A B C 2', 'Sheet', 'x'.repeat(31), `${'x'.repeat(29)} 2`, 'q']);
});
