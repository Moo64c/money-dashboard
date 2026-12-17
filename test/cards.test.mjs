import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readWorkbook } from '../public/js/readers.js';
import { detectLayout, extract, mergeFiles } from '../public/js/table.js';
import { alike, enrich, groupChecks, ruleMatches } from '../public/js/enrich.js';
import { ledger, rowsOf } from '../public/js/report.js';
import { billKey, linkCards, prepare, settle } from '../public/js/cards.js';

const buf = s => { const b = Buffer.from(s); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const load = async (file, text) => (await readWorkbook(file, typeof text === 'string' ? buf(text) : text)).map(sheet => { const layout = detectLayout(sheet); return { file, sheet, layout, result: extract(sheet, layout, file) }; });
/** All the way from files to linked rows, the way the app does it. */
async function run(files, { rules, links } = {}) {
  const sheets = (await Promise.all(Object.entries(files).map(([f, t]) => load(f, t)))).flat();
  const raw = settle(mergeFiles(prepare(sheets)).tx);
  return { sheets, raw, ...linkCards(enrich(raw, rules).tx, links) };
}
const counted = tx => Math.round(tx.filter(x => x.out && !x.listed).reduce((s, x) => s + x.abs, 0) * 100) / 100;

const bank = rows => 'תאריך,תיאור,אסמכתה,חובה,זכות,יתרה,הערה\n' + (() => { let bal = 50000; return rows.map(([d, t, out, note = '', inn = '']) => { bal += (inn || 0) - (out || 0); return `${d},${t},1,${out},${inn},${bal.toFixed(2)},${note}`; }).join('\n'); })();
// Leumi's card page: an HTML table named .xls, one file per card and month. All names and numbers are invented.
const page = (card, month, rows, extra = '') => `<HTML dir="RTL"><body><table><tr><td>בנק לדוגמה</td></tr><tr><td>פרוט עסקאות לכרטיס לאומי ${card} לתקופה: ${month}</td></tr></table>
<table><tr><td>עסקאות בש"ח במועד החיוב</td></tr><tr><th>תאריך העסקה</th><th>שם בית העסק</th><th>סכום העסקה</th><th>סוג העסקה</th><th>פרטים</th><th>סכום חיוב</th></tr>
${rows.map(([d, n, a, c = a, note = '']) => `<tr><td>${d}</td><td>${n}</td><td>${a}</td><td>עסקה רגילה</td><td>${note}</td><td>${c}</td></tr>`).join('\n')}
<tr><td></td><td></td><td></td><td></td><td>סה"כ:</td><td>${rows.reduce((s, r) => s + parseFloat(r[3] ?? r[2]), 0).toFixed(2)}</td></tr></table>${extra}</body></HTML>`;

test('a card page: month, card number, zero charges, dollars and instalments', async () => {
  const [{ result: r }] = await load('a.xls', page('מסטרקארד 1111', 'דצמבר 2026', [['26/11/26', 'שופרסל', '100.00'], ['21/11/26', 'דמי כרטיס', '18.00', '0.00'], ['11/11/26', 'ACME CLOUD', '$ 15.00', '50.00'], ['06/09/26', 'רהיטים', '1200.00', '300.00', 'עסקה בתשלומים תשלום - 3 מ - 4.']]));
  assert.deepEqual([r.kind, r.currency, r.tx.length, r.skipped.length], ['card', 'ILS', 3, 0]);
  assert.deepEqual(r.totals.map(t => Math.abs(t.said - t.got) < 0.01), [true]);
  assert.deepEqual([r.tx[0].card, r.tx[0].charge], ['1111', { from: Date.UTC(2026, 11, 1), to: Date.UTC(2026, 11, 31) }]);
  const { tx } = await run({ 'a.xls': page('מסטרקארד 1111', 'דצמבר 2026', [['26/11/26', 'שופרסל', '100.00'], ['06/09/26', 'רהיטים', '1200.00', '300.00', 'עסקה בתשלומים תשלום - 3 מ - 4.']]) });
  assert.equal(new Date(tx.find(x => x.part).t).toISOString().slice(0, 10), '2026-11-06'); // third payment, two months on
  assert.notEqual(tx.find(x => x.part).cat, 'loans');
});

test('each statement replaces its own bill, months without one stay', async () => {
  const files = {
    'bank.csv': bank([['02/10/2026', 'ל.מאסטרקרד', 500], ['02/11/2026', 'ל.מאסטרקרד', 300], ['02/11/2026', 'ל.ויזה', 300], ['02/12/2026', 'ל.מאסטרקרד', 450.5], ['02/12/2026', 'ל.ויזה', 900], ['03/12/2026', 'ארנונה', 70]]),
    'm11.xls': page('מסטרקארד 1111', 'נובמבר 2026', [['05/10/26', 'שופרסל', '300.00']]),
    'm12.xls': page('מסטרקארד 1111', 'דצמבר 2026', [['05/11/26', 'שופרסל', '500.50'], ['09/11/26', 'זיכוי רהיטים', '-50.00']]),
    'v11.xls': page('ויזה 2222', 'נובמבר 2026', [['07/10/26', 'וולט', '300.00']]),
  };
  const { statements, bills, tx } = await run(files);
  assert.deepEqual(statements.map(s => [s.name, s.state, s.bills.length]), [['Leumi Mastercard 1111', 'matched', 1], ['Leumi Visa 2222', 'matched', 1], ['Leumi Mastercard 1111', 'matched', 1]]);
  // Two bills of 300 on the same day: each statement takes the one of its own kind.
  assert.deepEqual(statements.slice(0, 2).map(s => s.bills[0].desc), ['ל.מאסטרקרד', 'ל.ויזה']);
  assert.deepEqual(bills.map(b => b.abs), [500, 900]);
  assert.equal(counted(tx), 500 + 300 + 300 + 500.5 + 900 + 70);
});

test('the same instalment in every monthly file is kept, the same file twice is not', async () => {
  const row = k => [['06/09/26', 'רהיטים', '400.00', '100.00', `עסקה בתשלומים תשלום - ${k} מ - 4.`]];
  const files = { 'o.xls': page('ויזה 2222', 'אוקטובר 2026', row(1)), 'n.xls': page('ויזה 2222', 'נובמבר 2026', row(2)), 'd.xls': page('ויזה 2222', 'דצמבר 2026', row(3)), 'd(1).xls': page('ויזה 2222', 'דצמבר 2026', row(3)) };
  const { tx } = await run(files);
  assert.deepEqual(tx.map(x => new Date(x.t).toISOString().slice(0, 7)), ['2026-09', '2026-10', '2026-11']);
});

test('one debit for two cards, one statement in two debits, and a near match', async () => {
  const a = await run({ 'b.csv': bank([['02/12/2026', 'ישראכרט', 700], ['05/12/2026', 'מזון', 5]]), '1.xls': page('ויזה 1111', 'דצמבר 2026', [['05/11/26', 'שופרסל', '300.00']]), '2.xls': page('ויזה 2222', 'דצמבר 2026', [['05/11/26', 'וולט', '400.00']]) });
  assert.deepEqual([a.statements.map(s => s.how), counted(a.tx)], [['together', 'together'], 705]);
  const b = await run({ 'b.csv': bank([['02/12/2026', 'ל.ויזה', 250], ['10/12/2026', 'ל.ויזה', 50], ['15/12/2026', 'מזון', 5]]), '1.xls': page('ויזה 1111', 'דצמבר 2026', [['05/11/26', 'שופרסל', '300.00']]) });
  assert.deepEqual([b.statements[0].bills.length, counted(b.tx)], [2, 305]);
  // The bill is 40 higher: those 40 stay visible as a card bill, so the total is still what left the account.
  const c = await run({ 'b.csv': bank([['02/12/2026', 'ל.ויזה', 340], ['15/12/2026', 'מזון', 5]]), '1.xls': page('ויזה 1111', 'דצמבר 2026', [['05/11/26', 'שופרסל', '300.00']]) });
  assert.deepEqual([c.statements[0].state, c.statements[0].diff, counted(c.tx)], ['near', 40, 345]);
});

test('differences between a bill and its statement are measured and explained', async () => {
  const { statements: [over, under], tx } = await run({
    'bank.csv': bank([['02/11/2026', 'ל.מאסטרקרד', 530], ['02/12/2026', 'ל.מאסטרקרד', 450]]),
    'm11.xls': page('מסטרקארד 1111', 'נובמבר 2026', [['05/10/26', 'שופרסל', '500.00']]),
    'm12.xls': page('מסטרקארד 1111', 'דצמבר 2026', [['05/11/26', 'שופרסל', '450.00'], ['09/11/26', 'וולט', '40.00']]),
  });
  assert.deepEqual([over.state, over.billed, over.total, over.diff, over.clue], ['near', 530, 500, 30, null]);
  assert.deepEqual([under.state, under.billed, under.total, under.diff, under.clue?.abs], ['near', 450, 490, -40, 40]);
  // The unlisted 30 stays as a card bill. What a statement lists always counts.
  assert.deepEqual(tx.filter(x => x.rest).map(x => x.abs), [30]);
  assert.equal(counted(tx), 500 + 30 + 490);
});

test('the PDF list holds every row once, with purchases under their bill', async () => {
  const { statements, tx } = await run({
    'bank.csv': bank([['01/11/2026', 'ארנונה', 70], ['02/11/2026', 'ל.מאסטרקרד', 530], ['02/12/2026', 'ל.מאסטרקרד', 450], ['03/12/2026', 'ל.ויזה', 99]]),
    'm11.xls': page('מסטרקארד 1111', 'נובמבר 2026', [['05/10/26', 'שופרסל', '300.00'], ['07/10/26', 'וולט', '200.00']]),
    'm12.xls': page('מסטרקארד 1111', 'דצמבר 2026', [['05/11/26', 'שופרסל', '450.00']]),
  });
  const all = ledger(tx, statements), seen = all.flatMap(rowsOf);
  assert.equal(seen.length, tx.length); assert.equal(new Set(seen).size, tx.length);
  assert.deepEqual(all.map(b => (b.row ? b.row.abs : [b.bills[0].billed, b.cards[0].rows.length, b.rest.length])), [70, [530, 2, 1], [450, 1, 0], 99]);
  // Filtered to groceries: the bill stays as a heading and says how much of it is left out.
  const food = ledger(tx.filter(x => x.cat === 'groceries'), statements);
  assert.deepEqual(food.map(b => [b.cards[0].rows.map(x => x.abs), b.cards[0].hidden.map(x => x.abs)]), [[[300], [200]], [[450], []]]);
});

test('no guessing: an unrelated bill is not swallowed, and a choice by hand is kept', async () => {
  const files = { 'b.csv': bank([['02/12/2026', 'ישראכרט', 2000], ['20/12/2026', 'מזון', 5]]), '1.xls': page('ויזה 1111', 'דצמבר 2026', [['05/11/26', 'שופרסל', '300.00']]) };
  const a = await run(files);
  assert.deepEqual([a.statements[0].state, a.bills.length, counted(a.tx)], ['missing', 1, 2305]);
  const b = await run(files, { links: { [a.statements[0].key]: billKey(a.bills[0]) } });
  assert.deepEqual([b.statements[0].how, counted(b.tx)], ['yours', 2005]);
  const c = await run(files, { links: { [a.statements[0].key]: 'none' } });
  assert.equal(c.statements[0].state, 'skipped');
});

test('a debit with an unknown name is recognised by its amount', async () => {
  const r = await run({ 'b.csv': bank([['10/12/2026', 'זרובבל 77', 812.35], ['15/12/2026', 'מזון', 5]]), 'c.csv': 'כרטיס ויזה 4321\nמועד חיוב,10/12/2026\nתאריך עסקה,שם בית עסק,סכום חיוב\n05/11/2026,שופרסל,800.00\n06/11/2026,קפה גרג,12.35\n' });
  assert.deepEqual([r.statements[0].state, r.statements[0].bills[0].cat, counted(r.tx)], ['matched', 'cards', 817.35]);
});

test('several tables with different columns in one file, and pending purchases', async () => {
  const abroad = '<table><tr><td>עסקאות בחו"ל</td></tr><tr><th>תאריך העסקה</th><th>תאריך חיוב</th><th>שם בית העסק</th><th>סכום חיוב</th></tr><tr><td>08/11/26</td><td>09/12/26</td><td>HOTEL ROMA</td><td>610.00</td></tr></table><table><tr><td>עסקאות שטרם נקלטו</td></tr><tr><th>תאריך העסקה</th><th>שם בית העסק</th><th>סכום העסקה</th></tr><tr><td>14/12/26</td><td>קפה גרג</td><td>22.00</td></tr></table>';
  const one = page('ויזה 2222', 'דצמבר 2026', [['05/11/26', 'שופרסל', '300.00']], abroad);
  const { tx } = await run({ 'd.xls': one });
  assert.deepEqual(tx.map(x => [x.desc, x.abs, Boolean(x.pending)]), [['שופרסל', 300, false], ['HOTEL ROMA', 610, false], ['קפה גרג', 22, true]]);
  const later = await run({ 'd.xls': one, 'j.xls': page('ויזה 2222', 'ינואר 2027', [['14/12/26', 'קפה גרג', '22.00']]) });
  assert.equal(later.tx.length, 3);
});

test('old binary .xls', async () => {
  const b = readFileSync(new URL('./old-format.xls', import.meta.url));
  const [{ result: r, sheet }] = await load('old.xls', b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  assert.equal(sheet.name, 'Feb');
  assert.deepEqual(r.tx.map(x => [new Date(x.t).getUTCDate(), x.desc, x.amount, x.card]), [[3, 'שופרסל', -120.5, '7788'], [9, 'נטפליקס', -54.9, '7788'], [20, 'Zorba', -80, '7788']]);
  assert.equal(r.tx[0].charge.from, Date.UTC(2026, 2, 10));
});

test('Excel XML named .xls', async () => {
  const c = (v, t = 'String', at = '') => `<Cell${at}><Data ss:Type="${t}">${v}</Data></Cell>`;
  const [{ result: r }] = await load('x.xls', `<?xml version="1.0"?><Workbook xmlns:ss="x"><Worksheet ss:Name="a"><Table><Row>${c('Date')}${c('Description')}${c('Note')}${c('Amount')}</Row><Row>${c('2026-02-01')}${c('Tesco &amp; Co')}${c('-5.5', 'Number', ' ss:Index="4"')}</Row><Row>${c('2026-02-02')}${c('Shell')}${c('')}${c('-7', 'Number')}</Row></Table></Worksheet></Workbook>`);
  assert.deepEqual(r.tx.map(x => [x.desc, x.amount]), [['Tesco & Co', -5.5], ['Shell', -7]]);
});

const check = (amount, memo = '', details = '') => ({ t: Date.UTC(2026, 0, 5), amount, desc: 'שיק', details, memo, type: '', bankCategory: '', ref: '', balance: null });
test('checks: similar comments, same amounts, names, and what wins', () => {
  assert.ok(alike('גן ילדים מרץ', 'לגן ילדים אפריל') && alike('piano lessons', 'Piano lesson') && !alike('גן ילדים', 'שיפוץ מטבח'));
  const raw = [check(-1200, 'גן ילדים מרץ'), check(-1250, 'לגן ילדים אפריל'), check(-800), check(-800), check(-95.5, '', 'מספר שיק 5000123')];
  const { tx } = enrich(raw), groups = groupChecks(tx);
  assert.deepEqual(groups.map(g => [g.kind, g.rows.length]), [['note', 2], ['amount', 2], ['amount', 1]]);
  assert.deepEqual(groupChecks(tx, 'amount').map(g => g.rows.length), [1, 1, 2, 1]);
  assert.equal(groupChecks(tx, 'each').length, 5);
  const words = [{ ...groups[0].rule, cat: 'education' }, { ...groups[1].rule, cat: 'housing', name: 'Dana' }, { min: 90, max: 100, cat: 'health' }];
  const all = { payees: [{ keys: ['check'], out: 'pets' }], single: {}, words };
  assert.deepEqual(enrich(raw, all).tx.map(x => x.cat), ['education', 'education', 'housing', 'housing', 'health']);
  assert.equal(enrich(raw, all).tx[2].payee.name, 'Dana');
  assert.equal(ruleMatches({ text: 'שיק', min: 1000, cat: 'housing' }, tx[2]), false);
  assert.equal(ruleMatches({ ...groups[1].rule, cat: 'housing' }, { ...check(800) }), false); // money in
});

test('chains whose name contains another brand', () => {
  const cat = desc => enrich([{ ...check(-50), desc, isCard: true }]).tx[0].cat;
  assert.deepEqual(['פז גז', 'פז יילו', 'ספאר ישראל', 'אלונית נוחות', 'טרקלין חשמל', 'ביט יוניסף'].map(cat), ['utilities', 'transport', 'groceries', 'groceries', 'shopping', 'donations']);
});
