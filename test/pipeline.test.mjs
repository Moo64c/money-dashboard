import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { readWorkbook } from '../public/js/readers.js';
import { detectLayout, extract, mergeFiles, parseAmount, parseDate, decimalMark } from '../public/js/table.js';
import { enrich, parseParty } from '../public/js/enrich.js';

const bytes = (s, enc = 'utf8') => { const b = Buffer.from(s, enc); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const load = async (name, data) => { const [s] = await readWorkbook(name, data); const l = detectLayout(s); return { l, ...extract(s, l, name) }; };
const one = (desc, amount = -50, extra = {}) => enrich([{ t: Date.UTC(2026, 0, 5), amount, desc, details: '', memo: '', type: '', bankCategory: '', ref: '', balance: null, ...extra }]).tx[0];

test('amounts and dates', () => {
  assert.equal(parseAmount('\u200e₪ 7,500.00'), 7500);
  assert.equal(parseAmount('(1,234.50)'), -1234.5);
  assert.equal(parseAmount('12.50-'), -12.5);
  assert.equal(parseAmount('1.234,56 €', decimalMark(['1.234,56 €'])), 1234.56);
  assert.equal(parseAmount('١٢٣'), 123);
  assert.equal(parseDate(46203), Date.UTC(2026, 5, 30));
  for (const s of ['30.06.2026', '30/06/26', '2026-06-30', '30 June 2026', 'Jun 30, 2026', '30 ביוני 2026', '2026年6月30日', '30 juin 2026', '30 июня 2026', '20260630'])
    assert.equal(parseDate(s), Date.UTC(2026, 5, 30), s);
  assert.equal(parseDate('06/30/2026', { order: 'mdy' }), Date.UTC(2026, 5, 30));
  assert.equal(parseDate('31/02/2026'), null);
});

test('counterparty and purpose come out of the free text', () => {
  assert.deepEqual(parseParty('העברה ל: ישראלה ישראלי 12-345-XXXX תאריך סיום: 31.12.2030 שכר דירה'), { name: 'ישראלה ישראלי', purpose: 'שכר דירה' });
  assert.deepEqual(parseParty('העברה מאת: אקמה שיווק והפצה 98-765-XXXX משכורת'), { name: 'אקמה שיווק והפצה', purpose: 'משכורת' });
  assert.equal(parseParty('Transfer to John Smith 12345678 rent').name, 'John Smith');
});

test('German CSV: semicolons, decimal commas, signed amounts', async () => {
  const r = await load('umsatz.csv', bytes('Konto;DE12\n\nBuchungstag;Valuta;Auftraggeber/Empfänger;Verwendungszweck;Betrag;Saldo\n03.02.2026;03.02.2026;REWE SAGT DANKE 4411;Kartenzahlung;-45,90;954,10\n02.02.2026;02.02.2026;Max Muster GmbH;Gehalt Januar;1.000,00;1.000,00\n'));
  assert.deepEqual(r.tx.map(x => x.amount), [-45.9, 1000]);
  assert.equal(r.check.ok, 1);
  assert.deepEqual(enrich(r.tx).tx.map(x => x.cat), ['groceries', 'salary']);
});

test('Hebrew card statement in windows-1255 with positive charges', async () => {
  const he = s => Uint8Array.from([...s].map(c => { const k = c.charCodeAt(0); return k >= 0x5d0 && k <= 0x5ea ? k - 0x5d0 + 0xe0 : k; })).buffer;
  const r = await load('card.csv', he('תאריך עסקה,שם בית עסק,סכום עסקה,סכום חיוב\n05/01/2026,שופרסל דיל רמת גן,120.50,120.50\n06/01/2026,נטפליקס,54.90,54.90\n'));
  assert.deepEqual(r.tx.map(x => x.amount), [-120.5, -54.9]);
  assert.deepEqual(enrich(r.tx).tx.map(x => [x.payee.name, x.cat]), [['Shufersal', 'groceries'], ['Netflix', 'subscriptions']]);
});

test('HTML table saved as .xls, and a file with no header at all', async () => {
  const h = await load('x.xls', bytes('<html><table><tr><th>Date</th><th>Description</th><th>Debit</th><th>Credit</th></tr><tr><td>01/02/2026</td><td>UBER TRIP</td><td>12.00</td><td></td></tr></table>'));
  assert.equal(h.tx[0].amount, -12);
  const n = await load('n.csv', bytes('2026-01-03,Tesco Stores 3321,-10.50,89.50\n2026-01-02,Shell Garage,-20.25,100.00\n2026-01-01,Opening gift,20.25,120.25\n'));
  assert.deepEqual(n.tx.map(x => x.amount), [-10.5, -20.25, 20.25]);
});

test('categories across languages', () => {
  const cases = { 'חברת החשמל לישראל': 'utilities', 'עיריית תל אביב ארנונה': 'taxes', 'Аптека Ригла': 'health', 'Пятёрочка 1234': 'groceries', 'صيدلية النهدي': 'health', 'スターバックス 渋谷店': 'dining', '星巴克咖啡': 'dining', '스타벅스 강남': 'dining', 'ESSELUNGA MILANO': 'groceries', 'Loyer février': 'housing', 'Stadtwerke München': 'utilities', 'ร้านอาหารไทย': 'dining', 'ALQUILER PISO': 'housing', 'SPOTIFY P2A3B4': 'subscriptions', 'משיכה מכספומט': 'cash', 'ועד בית': 'household', 'ישראכרט': 'cards', 'Przelew czynsz': 'housing', 'Eczane Merkez': 'health', 'עמלת פעולה': 'fees', 'qwrt zxcv': 'other' };
  for (const [d, cat] of Object.entries(cases)) assert.equal(one(d).cat, cat, d);
});

test('a person whose name looks like a brand stays a person', () => {
  const x = one('העברה', -300, { details: 'העברה ל: הראל כהן 12-345-67890' });
  assert.equal(x.cat, 'people');
  assert.equal(x.payee.name, 'הראל כהן');
});

test('spellings, store numbers and cut-off names group together', () => {
  const names = ['SHUFERSAL DEAL 112', 'שופרסל שלי', 'Kaffee Zentral Berlin', 'KAFFEE ZENTRAL 0034', 'אקמה שיווק והפ-י', 'אקמה שיווק והפצה', 'Maria Lopez', 'Mario Lopes'];
  const { payees } = enrich(names.map(desc => ({ t: 0, amount: -1, desc, details: '', memo: '', type: '', bankCategory: '', ref: '', balance: null })));
  assert.equal(payees.size, 5, [...payees.values()].map(p => p.name).join(' | '));
});

test('one labelled payment explains its unlabelled siblings; own rules win', () => {
  const row = (m, details) => ({ t: Date.UTC(2026, m, 1), amount: -5400, desc: 'הוראת קבע', details, memo: '', type: '', bankCategory: '', ref: '', balance: null });
  const raw = [row(0, 'העברה ל: ישראלה ישראלי 12-345-XXXX שכר דירה'), row(1, 'העברה ל: ישראלה ישראלי 12-345-XXXX')];
  const a = enrich(raw);
  assert.deepEqual(a.tx.map(x => [x.cat, x.conf]), [['housing', 'sure'], ['housing', 'group']]);
  const b = enrich(raw, { payees: [{ keys: [...a.tx[0].payee.keys], out: 'people', name: 'Landlord' }], single: {} });
  assert.deepEqual(b.tx.map(x => [x.cat, x.payee.name]), [['people', 'Landlord'], ['people', 'Landlord']]);
});

test('overlapping exports are counted once, real repeats are kept', () => {
  const x = { t: 1, amount: -5, ref: '1', desc: 'coffee', balance: null };
  const r = mergeFiles([[x, x], [x, x, { ...x, t: 2 }]]);
  assert.equal(r.tx.length, 3);
  assert.equal(r.duplicates, 2);
});

test('the comment decides, the movement name is only a fallback', () => {
  const cases = [
    // movement, details, comment, category, amount
    ['קניה באינטרנט', '', 'קניית נייר ערך', 'savings'], ['קניה באינטרנט', 'נייר ערך 1081124', '', 'savings'], ['קניה-אינטרנט', 'קניית ני"ע', '', 'savings'],
    ['internet buy', '', 'נייר ערך', 'savings'], ['קניה באינטרנט', '', 'קנייה של מניית בנק הפועלים', 'savings'], ['internet buy', '', 'bought 10 units of S&P', 'savings'], ['Internet buy', 'buy stock TEVA', '', 'savings'], ['מכירה באינטרנט', 'נייר ערך', '', 'drawn', 900],
    ['העברה באינטרנט', '', 'העברה לחיסכון', 'savings'], ['העברה באינטרנט', 'הפקדה לפיקדון', '', 'savings'], ['transfer via mobile', 'to savings', '', 'savings'],
    ['קניה באינטרנט', '', 'ביטוח נסיעות', 'insurance'], ['בזק', '', 'מתנה לאמא', 'donations'], ['שופרסל', '', 'תרופות', 'health'], ['משיכה', '', 'שכר דירה', 'housing'],
    ['העברה בטלפון', '', '', 'people'], ['קניה באינטרנט', '', '', 'other'],
    // company names inside an investment comment
    ['קניה באינטרנט', '', 'קניית מניות של אפל', 'savings'], ['internet buy', '', 'Amazon stock', 'savings'], ['קניה באינטרנט', 'נייר ערך NETFLIX', '', 'savings'],
    ['קניה באינטרנט', '', 'עמלת קניית ני"ע', 'fees'], ['זיכוי', '', 'דיבידנד מניות אפל', 'returns', 40],
    // still phone and internet bills
    ['תשלום אינטרנט', '', '', 'telecom'], ['בזק אינטרנט', '', '', 'telecom'], ['הוראת קבע', '', 'אינטרנט', 'telecom'],
    // how it was paid is not what it was for
    ['שופרסל', 'כרטיס אשראי', '', 'groceries'], ['רמי לוי', 'כולל מע"מ', '', 'groceries'], ['משיכה מכספומט', 'סניף 800', '', 'cash'],
  ];
  for (const [desc, details, memo, cat, amount = -500] of cases) assert.equal(one(desc, amount, { details, memo }).cat, cat, [desc, details, memo].join(' | '));
  assert.equal(one('קניה באינטרנט', -5, { details: 'נייר ערך 1081124' }).payee.name, 'נייר ערך');
});

test('the model reads the comment first and only fills gaps', () => {
  const answers = { 'מתנה לחתונה של רועי': { cat: 'donations', p: 0.9 }, 'אולי משהו': { cat: 'health', p: 0.3 }, 'Zorba Kitchenette': { cat: 'dining', p: 0.7 }, 'מס אישור': { cat: 'taxes', p: 0.5 } };
  const read = t => answers[t] ?? null;
  const go = (desc, memo, amount = -50) => enrich([{ t: 0, amount, desc, details: '', memo, type: '', bankCategory: '', ref: '', balance: null }], undefined, read).tx[0];
  assert.deepEqual([go('שופרסל', 'מתנה לחתונה של רועי').cat, go('שופרסל', 'אולי משהו').cat], ['donations', 'groceries']);
  assert.deepEqual([go('קניה באינטרנט', 'אולי משהו').cat, go('Zorba Kitchenette', '').cat, go('Zorba Kitchenette', '').conf], ['other', 'dining', 'guess']);
  assert.equal(go('קניה באינטרנט', 'קניית נייר ערך').cat, 'savings');
  assert.equal(go('העברה', 'מתנה לחתונה של רועי', 50).cat, 'received');
});

test('a bare bank name is a mortgage, Leumi Mastercard is a card bill', () => {
  const cases = [['דיסקונט', '', 'housing'], ['דיסקונט-י', '', 'housing'], ['בנק דיסקונט לישראל בע"מ', '', 'housing'], ['הוראת קבע', 'דיסקונט', 'housing'], ['דיסקונט', 'הלוואה 123456', 'housing'],
    ['ל.מאסטרקרד', '', 'cards'], ['ל.מאסטרקרד-י', '', 'cards'], ['לאומי מאסטרקארד', '', 'cards'], ['ל.ויזה', 'חיוב חודשי', 'cards'],
    ['ויזה דיסקונט', '', 'cards'], ['דיסקונט מאסטרקרד', '', 'cards'], ['סופר דיסקונט', '', 'groceries'], ['דיסקונט', 'מתנה', 'donations'], ['העברה', 'העברה ל: נועה ברק 11-345-XXXX בנק דיסקונט', 'people']];
  for (const [desc, details, cat] of cases) assert.equal(one(desc, -500, { details }).cat, cat, `${desc} | ${details}`);
  assert.equal(one('ל.מאסטרקרד').payee.name, 'Leumi Mastercard');
  assert.notEqual(one('דיסקונט', 900).cat, 'housing');
});

test('your own text rules: above automatic, below payee and single choices', () => {
  const row = (desc, amount, memo = '') => ({ t: 1, amount, desc, details: '', memo, type: '', bankCategory: '', ref: '', balance: null });
  const raw = [row('שופרסל', -10), row('Zorba 12', -20, 'פרויקט גן'), row('שופרסל', 30)];
  const words = [{ text: 'שופרסל', cat: 'pets' }, { text: 'פרויקט', cat: 'education' }];
  assert.deepEqual(enrich(raw, { payees: [], single: {}, words }).tx.map(x => [x.cat, x.conf]), [['pets', 'set'], ['education', 'set'], ['refunds', 'guess']]);
  const { tx } = enrich(raw);
  assert.equal(enrich(raw, { payees: [{ keys: [...tx[0].payee.keys], out: 'health' }], single: {}, words }).tx[0].cat, 'health');
});

test('your own categories work like the built-in ones and can be removed', async () => {
  const { CATEGORIES, useOwnCategories } = await import('../public/js/lexicon.js');
  const before = Object.keys(CATEGORIES), raw = [{ t: 1, amount: -10, desc: 'שופרסל', details: '', memo: '', type: '', bankCategory: '', ref: '', balance: null }];
  const rules = { payees: [], single: {}, words: [{ text: 'שופרסל', cat: 'my-1' }] };
  useOwnCategories({ 'my-1': { name: 'קפה', group: 'food' }, 'my-2': { name: 'Nest egg', group: 'savings' } });
  const x = enrich(raw, rules).tx[0];
  assert.deepEqual([x.cat, x.group, CATEGORIES['my-2'].notSpending], ['my-1', 'food', true]);
  useOwnCategories({});
  assert.deepEqual(Object.keys(CATEGORIES), before);
  assert.equal(enrich(raw, rules).tx[0].cat, 'groceries');
});

test('savings coming back are not income', () => {
  const at = (desc, amount, day, details = '') => ({ t: day * 864e5, amount, desc, details, memo: '', type: '', bankCategory: '', ref: String(day), balance: null });
  const cats = (rows, rules = {}) => enrich(rows, { payees: [], single: {}, words: [], ...rules }).tx.map(x => x.cat);
  assert.deepEqual(cats([at('פירעון פיקדון וריבית', 50120, 1), at('ריבית פיקדון', 120, 2), at('זיכוי הלוואה', 9000, 3), at('משכורת', 9000, 4)]), ['drawn', 'returns', 'borrowed', 'salary']);
  // A payee or a text marked as savings counts in both directions.
  const acme = [at('אקמה ניהול', -5000, 1), at('אקמה ניהול', 5300, 90)], [key] = enrich(acme).tx[0].payee.keys;
  assert.deepEqual(cats(acme), ['other', 'otherIncome']);
  assert.deepEqual(cats(acme, { payees: [{ keys: [key], out: 'savings' }] }), ['savings', 'drawn']);
  assert.deepEqual(cats(acme, { words: [{ text: 'אקמה', cat: 'savings' }] }), ['savings', 'drawn']);
  assert.deepEqual(cats(acme, { payees: [{ keys: [key], out: 'savings', in: 'salary' }] }), ['savings', 'salary']);
  // The same sum returning, but not a person who happens to send the same amount.
  assert.deepEqual(cats([at('העברה לפיקדון', -30000, 1), at('זיכוי מיוחד', 30000, 60), at('זיכוי מיוחד', 30000, 61)]), ['savings', 'drawn', 'refunds']);
  assert.equal(cats([at('העברה לפיקדון', -3000, 1), at('העברה', 3000, 60, 'העברה מאת: דנה לוי')])[1], 'received');
});

const SAMPLE = process.env.SAMPLE;
test('a real Leumi export, if one is given', { skip: !SAMPLE || !existsSync(SAMPLE) }, async () => {
  const b = readFileSync(SAMPLE);
  const r = await load('sample.xlsx', b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  assert.equal(r.l.header, 9);
  assert.equal(r.currency, 'ILS');
  // Says nothing about what is in the file: that stays with whoever owns it.
  assert.ok(r.tx.length > 0);
  assert.deepEqual([r.skipped.length, r.check.ok], [0, r.check.total]);
});
