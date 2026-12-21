import test from 'node:test';
import assert from 'node:assert/strict';
import { accountOf, checkHoldings, readHoldings, readReport, reading, withoutRepeats, wordsOf } from '../public/js/broker.js';
import { readPdf } from '../public/js/pdf-read.js';
import { holdingsReport, maskPages, sums } from '../scripts/mask-report.mjs';

// All names and amounts are invented. Places are those of a real report: right-aligned columns, Hebrew drawn left to
// right, some words letter by letter, and a second layer of wider text that is the same on most pages.
const flip = w => [...w].reverse().join('');
const put = (right, y, text, w = 3.4) => ({ x: right - text.length * w, right, top: y, bottom: y + 13, text });
const letters = (right, y, word) => [...word].map((c, i) => put(right - i * 4, y, c, 4));
const head = y => [[527, 'מספר'], [508, 'נייר'], [487, 'שם'], [475, 'נייר'], [335, 'כמות'], [272, 'שער'], [201, 'עלות'], [143, 'שווי']].map(([r, w]) => put(r, y, flip(w), 3));
const row = (y, no, name, quantity, price, cost, value, share) => [[527, no], [487, name], [335, quantity], [272, price], [201, cost], [143, value], [63, share]].filter(([, t]) => t).map(([r, t]) => put(r, y, t));
const layer = [259, 270, 281].flatMap(y => [put(541, y, '87654321', 5), put(342, y, '77.00', 4.5), put(155, y, '55,555.00', 4.5), put(147, y, '/', 4)]);
const first = [...head(229), ...row(248, '11112222', 'ACME(US)', '100.00', '5000.00', '4,000.00', '5,000.00', '50.00'),
  ...row(259, '33334444', 'ZED(US)', '30.00', '10000.00', '2,500.00', '3,000.00', '30.00'),
  ...row(270, '33334444', 'ZED(US)', flip('דיבידנד/ריבית'), '', '', '50.00', '0.50'),
  ...letters(487, 281, 'דולר'), ...row(281, '99', '', '500.00', '390.00', '0.00', '1,950.00', '19.50'),
  put(143, 292, '10,000.00'), put(199, 292, flip('סה"כ')), put(63, 292, '100.00')];
const pages = [[...first, ...layer], [put(500, 400, 'text'), ...layer], [put(500, 420, 'more'), ...layer], []];
const xml = `<doc>${pages.map(p => `<page width="556" height="839">${p.map(w => `<word xMin="${w.x}" yMin="${w.top}" xMax="${w.right}" yMax="${w.bottom}">${w.text}</word>`).join('')}</page>`).join('')}</doc>`;

test('the layer that repeats is taken out, the report is not', () => {
  const own = withoutRepeats(pages);
  assert.deepEqual(own.map(p => p.length), [first.length, 1, 1, 0]);
  // A 0.00 in the same place on every page is still the report's when its line has other numbers of that width.
  const zero = n => [put(242, 248, '0.00'), put(470, 248, `${n}${n}${n}${n}1`)];
  assert.deepEqual(withoutRepeats([zero(1), zero(2), zero(3)]).map(p => p.length), [2, 2, 2]);
});

test('letters become words again, and words stay apart', () => {
  assert.deepEqual(wordsOf([...letters(487, 10, 'דולר'), ...letters(469, 10, 'קרן')]).map(l => l.map(w => reading(w.text))), [['קרן', 'דולר']]);
  assert.equal(reading(flip('קרן') + '500'), '500קרן');
});

test('holdings are read with their columns, and agree with the total', () => {
  const h = readHoldings(withoutRepeats(pages));
  assert.deepEqual(h.rows.map(r => [r.no, r.name, r.quantity, r.price, r.cost, r.value, r.share, r.due]), [
    ['11112222', 'ACME(US)', 100, 5000, 4000, 5000, 50, false], ['33334444', 'ZED(US)', 30, 10000, 2500, 3000, 30, false],
    ['33334444', 'ZED(US)', null, null, null, 50, 0.5, true], ['99', 'דולר', 500, 390, 0, 1950, 19.5, false]]);
  assert.equal(h.total, 10000);
  const c = checkHoldings(h);
  assert.deepEqual([c.good, c.priced, c.adds, c.sharesGood, c.shares], [3, 3, true, 4, 4]);
});

test('a row that was misread is noticed', () => {
  const h = readHoldings(withoutRepeats(pages));
  h.rows[1].value = 3500;
  const c = checkHoldings(h);
  assert.deepEqual([c.good, c.adds, c.odd.map(r => r.name)], [2, false, ['ZED(US)']]);
  assert.equal(readHoldings([[put(100, 10, 'hello')]]), null);
});

test('the masked report tells how the checks went, and no amount, name or number', () => {
  const r = maskPages(xml), own = withoutRepeats(pages), all = `${r.text}\n${holdingsReport(own)}\n${sums(own).join('\n')}`;
  assert.equal(r.repeated, 36);
  assert.match(all, /value: 3 of 3 rows\.\nRows add up to the total: yes/);
  assert.match(all, /272 x 335 \/ 100 = 143: 3 lines/);
  for (const secret of ['ACME', 'ZED', '5,000', '10,000', '11112222', '1,950', '390']) assert.ok(!all.includes(secret), secret);
});

/* Trades, dividends and tax, on a second page. */
const cells = (y, list) => list.filter(([, t]) => t).map(([right, t]) => put(right, y, t));
const header = y => [[527, 'יום'], [470, "מס'"], [437, 'שם'], [369, 'סוג'], [321, 'כמות'], [286, 'שער'], [242, 'סכום'], [201, 'עמלה'], [168, 'מטבע'], [137, 'מס'], [99, 'כמות'], [51, 'תאריך']].map(([r, w]) => put(r, y, flip(w), 3));
const move = (y, { no, name = '', type, quantity, price, amount = '0.00', after, day = '15/03/25' }) => cells(y, [[527, day], [470, no], [437, name], [369, flip(type)], [321, quantity], [286, price], [242, amount], [201, '0.00'], [99, after], [51, day]]);
const top = [put(229, 33, flip('לחשבון')), put(199, 33, '654321'), put(418, 178, flip('ליום:')), put(404, 178, '31/03/2025')];
const abroad = [...top, ...head(229), ...row(248, '11112222', 'ACME(US)', '10.00', '5000.00', '1,800.00', '2,000.00', '50.00'),
  ...row(259, '00099999', flip('דולר'), '500.00', '400.00', '0.00', '2,000.00', '50.00'), put(143, 270, '4,000.00'), put(199, 270, flip('סה"כ'))];
const trades = [...header(134),
  ...move(164, { no: '11112222', name: 'ACME(US)', type: 'ק/חו"ל', quantity: '10.00', price: '4900.00', after: '10.00' }), put(321, 174, '491.00'), put(369, 174, 'USD'), put(437, 174, flip('חיוב')), put(424, 174, flip('במט"ח')),
  ...move(185, { no: '99999', name: `US ACME ${flip('דיב/')}`, type: 'הפ/דיב', quantity: '20.00', price: '395.00', after: '520.00' }),
  ...move(195, { no: '99999', name: `US ACME ${flip('מסח/')}`, type: 'מש/מסח', quantity: '-5.00', price: '395.00', after: '515.00' }),
  ...move(206, { no: '7654321', name: flip('מס תשלום'), type: 'קניה', quantity: '120.00', price: '100.00', amount: '-120.00', after: '0.00' }),
  ...move(217, { no: '55556666', name: '', type: 'מ/חו"ל', quantity: '-3.00', price: '1000.00', after: '0.00' }).filter(w => w.right !== 369), put(398, 217, `${flip('מ/חו"ל')}ZED'S`, 4.2), put(437, 217, 'LONG(US)'),
  put(437, 228, 'NAME'), put(321, 238, '30.00'), put(369, 238, 'USD'), put(437, 238, flip('זיכוי'))];

test('prices abroad are changed at the rate in the report', () => {
  const r = readReport([abroad, trades]);
  assert.deepEqual(r.rows.map(x => [x.currency, x.cash]), [['USD', false], ['USD', true]]);
  assert.deepEqual([r.checks.holdings.good, r.checks.holdings.priced, r.checks.holdings.adds], [2, 2, true]);
  assert.equal(r.t, Date.UTC(2025, 2, 31));
  assert.equal(accountOf([abroad]), '654321');
});

test('trades, dividends, the tax kept from them, and tax paid', () => {
  const { moves, checks } = readReport([abroad, trades]);
  assert.deepEqual(moves.map(m => [m.kind, m.quantity, m.currency, m.leg?.amount ?? null]), [['buy', 10, 'USD', -491], ['dividend', 20, 'USD', null], ['withheld', -5, 'USD', null], ['tax', 120, 'ILS', null], ['sell', -3, 'USD', 30]]);
  assert.equal(moves[4].name, "ZED'S LONG(US) NAME");
  assert.equal(moves[3].amount, -120);
  assert.deepEqual([checks.moves.paid, checks.moves.trades, checks.moves.endsGood, checks.moves.ends, checks.moves.unknown], [2, 2, 2, 2, 0]);
});

test('an empty dollar account is still money, not a holding', () => {
  const r = readReport([[...top, ...head(229), ...row(248, '11112222', 'ACME(IL)', '10.00', '5000.00', '1,800.00', '500.00', '100.00'), ...row(259, '00099999', flip('דולר'), '0.00', '', '0.00', '0.00', '0.00'), put(143, 270, '500.00'), put(199, 270, flip('סה"כ'))]]);
  assert.deepEqual(r.rows.map(x => [x.no, x.cash]), [['11112222', false], ['00099999', true]]);
  assert.equal(r.rows[1].currency, 'USD');
});

test('money taken out for tax is tax, and a money line on the next page is still its trade’s', () => {
  const tax = type => readReport([abroad, [...header(134), ...move(164, { no: '7654321', name: 'X', type, quantity: '-12.00', price: '100.00', after: '0.00' })]]).moves[0];
  assert.deepEqual(['מש/מס', 'מס/מש', 'מס\\מש'].map(t => [tax(t).kind, tax(t).currency]), Array(3).fill(['tax', 'ILS']));
  const buy = move(700, { no: '11112222', name: 'ACME(US)', type: 'ק/חו"ל', quantity: '10.00', price: '4900.00', after: '10.00' }), line = [put(321, 144, '491.00'), put(369, 144, 'USD'), put(437, 144, flip('חיוב'))];
  const { moves } = readReport([abroad, [...header(134), ...buy], [...header(134), ...line, ...move(164, { no: '1', name: 'X', type: 'קניה', quantity: '1.00', price: '1.00', after: '1.00' })]]);
  assert.deepEqual(moves.map(m => m.leg), [{ currency: 'USD', amount: -491 }, null]);
});

test('money from the main account and back to it; tax taken out, and shares moved, are not that', () => {
  const r = readReport([abroad, [...header(134),
    ...[['הפקדה/העברה', '500.00'], ['הפקדה', '20.00'], ['העברה', '-30.00'], ['משיכה', '-100.00'], ['משיכה', '100.00']].flatMap(([type, quantity], i) => move(164 + i * 11, { no: '99999', name: 'X', type, quantity, price: '100.00', after: '0.00' })),
    ...move(230, { no: '7654321', name: flip('מס תשלום'), type: 'משיכה', quantity: '-9.00', price: '100.00', after: '0.00' }),
    ...move(241, { no: '11112222', name: 'ACME(US)', type: 'העברה', quantity: '3.00', price: '5000.00', after: '3.00' })]]);
  assert.deepEqual(r.moves.map(m => m.kind), ['deposit', 'deposit', 'withdraw', 'withdraw', 'withdraw', 'tax', 'other']);
  assert.equal(r.checks.moves.unknown, 1);
});

test('a type nobody explained is said to be unknown, and a page that is no report is nothing', () => {
  const r = readReport([abroad, [...header(134), ...move(164, { no: '123', name: 'X', type: 'המרה', quantity: '1.00', price: '1.00', after: '1.00' })]]);
  assert.deepEqual([r.moves[0].kind, r.checks.moves.unknown], ['other', 1]);
  assert.equal(readReport([[put(100, 10, 'hello')]]), null);
});

test('a PDF is opened with its password, and its words are put where they are drawn', async () => {
  const asked = [], page = { getViewport: () => ({ transform: [1, 0, 0, -1, 0, 800] }), cleanup() {}, getTextContent: async () => ({ items: [{ str: 'שער נוכחי', width: 45, transform: [10, 0, 0, 10, 100, 700] }, { str: ' ', width: 3, transform: [10, 0, 0, 10, 0, 0] }] }) };
  const multiply = (m, n) => [m[0] * n[0], 0, 0, m[3] * n[3], m[0] * n[4] + m[4], m[3] * n[5] + m[5]];
  const lib = { PasswordResponses: { INCORRECT_PASSWORD: 2 }, Util: { transform: multiply }, getDocument: () => {
    const task = { destroy() { task.stop(new Error('destroyed')); } };
    task.promise = new Promise((done, stop) => { task.stop = stop; const ask = reason => task.onPassword(pw => (pw === 'right' ? done({ numPages: 1, getPage: async () => page }) : ask(2)), reason); setTimeout(() => ask(1)); });
    return task;
  } };
  const [words] = await readPdf(new Uint8Array(1), async wrong => { asked.push(wrong); return wrong ? 'right' : 'no'; }, lib);
  assert.deepEqual(asked, [false, true]);
  assert.deepEqual(words.map(w => [reading(w.text), w.x, w.right]), [['נוכחי', 100, 125], ['שער', 130, 145]]);
  await assert.rejects(readPdf(new Uint8Array(1), async () => null, lib), /needs its password/);
});
