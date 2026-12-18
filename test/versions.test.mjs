import test from 'node:test';
import assert from 'node:assert/strict';
import { readWorkbook } from '../public/js/readers.js';
import { detectLayout, extract } from '../public/js/table.js';
import { newerCopy, unchanged } from '../public/js/versions.js';

// All names and numbers are invented.
const buf = s => { const b = Buffer.from(s); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const load = async (file, text) => { const [sheet] = await readWorkbook(file, buf(text)); const layout = detectLayout(sheet); return { file, sheet, layout, result: extract(sheet, layout, file) }; };
const bank = (account, rows) => `מספר חשבון: ${account}\n\nתאריך,תיאור,אסמכתה,חובה,זכות,יתרה\n` + (() => { let bal = 9000; return rows.map(([d, t, out, inn = '']) => { bal += (inn || 0) - (out || 0); return `${d},${t},1,${out},${inn},${bal.toFixed(2)}`; }).join('\n'); })();
const page = (card, month, rows, pending = []) => `<html><body><table><tr><td>פרוט עסקאות לכרטיס לאומי ${card} לתקופה: ${month}</td></tr></table>
<table><tr><th>תאריך העסקה</th><th>שם בית העסק</th><th>סכום העסקה</th><th>סכום חיוב</th></tr>${rows.map(([d, n, a]) => `<tr><td>${d}</td><td>${n}</td><td>${a}</td><td>${a}</td></tr>`).join('')}</table>
${pending.length ? `<table><tr><td>עסקאות שטרם נקלטו</td></tr><tr><th>תאריך העסקה</th><th>שם בית העסק</th><th>סכום העסקה</th><th>סכום חיוב</th></tr>${pending.map(([d, n, a]) => `<tr><td>${d}</td><td>${n}</td><td>${a}</td><td>${a}</td></tr>`).join('')}</table>` : ''}</body></html>`;

const early = [['01/03/2026', 'שופרסל', 100], ['05/03/2026', 'חברת החשמל', 250], ['10/03/2026', 'משכורת', '', 8000]];

test('a longer download of the same account replaces the shorter one', async () => {
  const old = await load('a.csv', bank('12-345-678901', early));
  const next = await load('b.csv', bank('12-345-678901', [...early, ['20/03/2026', 'פז', 180], ['28/03/2026', 'סופר יודה', 60]]));
  assert.equal(old.result.account, '12345678901');
  const d = newerCopy(old, next);
  assert.deepEqual([d.same, d.added.length, d.gone.length, d.changed.length], [3, 2, 0, 0]);
  assert.equal(newerCopy(next, old), null, 'the older file never replaces the newer one');
  assert.ok(unchanged(newerCopy(old, await load('c.csv', bank('12-345-678901', early)))));
});

test('another account, or another period, is not a newer copy', async () => {
  const old = await load('a.csv', bank('12-345-678901', early));
  assert.equal(newerCopy(old, await load('b.csv', bank('12-345-999999', [...early, ['20/03/2026', 'פז', 180]]))), null);
  assert.equal(newerCopy(old, await load('b.csv', bank('12-345-678901', [['01/04/2026', 'שופרסל', 100], ['05/04/2026', 'פז', 90]]))), null);
});

test('a card statement downloaded again after the month closed: pending rows vanish or change', async () => {
  const old = await load('m.xls', page('מסטרקארד 1111', 'מרץ 2026', [['01/03/26', 'שופרסל', '100.00'], ['04/03/26', 'נטפליקס', '54.90']], [['20/03/26', 'מלון ים', '900.00'], ['22/03/26', 'קפה נחת', '30.00']]));
  const next = await load('m2.xls', page('מסטרקארד 1111', 'מרץ 2026', [['01/03/26', 'שופרסל', '100.00'], ['04/03/26', 'נטפליקס', '54.90'], ['21/03/26', 'מלון ים', '850.00'], ['25/03/26', 'סופר', '75.00']]));
  const d = newerCopy(old, next);
  assert.deepEqual([d.same, d.added.length, d.changed.length, d.gone.length], [2, 1, 1, 1]);
  assert.deepEqual([d.changed[0].before.amount, d.changed[0].after.amount], [-900, -850]);
  assert.equal(d.gone[0].desc, 'קפה נחת');
  // The same card in another month, or another card in the same month, is another statement.
  assert.equal(newerCopy(old, await load('a.xls', page('מסטרקארד 1111', 'אפריל 2026', [['01/03/26', 'שופרסל', '100.00'], ['04/03/26', 'נטפליקס', '54.90'], ['22/03/26', 'קפה נחת', '30.00'], ['20/03/26', 'מלון ים', '900.00']]))), null);
  assert.equal(newerCopy(old, await load('v.xls', page('ויזה 2222', 'מרץ 2026', [['01/03/26', 'שופרסל', '100.00'], ['04/03/26', 'נטפליקס', '54.90'], ['22/03/26', 'קפה נחת', '30.00'], ['20/03/26', 'מלון ים', '900.00']]))), null);
});
