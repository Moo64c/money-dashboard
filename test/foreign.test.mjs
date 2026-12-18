import test from 'node:test';
import assert from 'node:assert/strict';
import { foreignBanks, homeCurrency, prepare } from '../public/js/cards.js';
import { enrich, txKey } from '../public/js/enrich.js';
import { findAccounts, periodOf, valueOn } from '../public/js/accounts.js';
import { foreignAccounts, foreignPlaces, heldOn, ownMoves, rateOn } from '../public/js/foreign.js';
import { CATEGORIES } from '../public/js/lexicon.js';
import { reconcile } from '../public/js/reconcile.js';
import { detectLayout, extract, mergeFiles } from '../public/js/table.js';

// The layout is Leumi's foreign-currency export. Every number in it is invented.
const day = (y, m, d) => Date.UTC(y, m - 1, d), serial = t => t / 864e5 + 25569;
const build = (current, deposits) => {
  // Oldest first here; the file lists the newest first. Balances are worked out, so they always follow.
  const run = (rows, start) => { let b = start; return rows.map(([t, desc, amount]) => { b = Math.round((b + amount) * 100) / 100; return [serial(t), desc, '', '900', amount < 0 ? -amount : '', amount > 0 ? amount : '', b]; }).reverse(); };
  return { name: 'x', rows: [[''], ['בנק לאומי - תנועות בחשבון מט"ח', '', ''], ['חשבון:', 'עו"ש בלבד ', 'תקופה '], ['\u200f דולר ארה"ב ...\u200f XXX/XXX XXX\u200e דולר ארה"ב ', 'עו"ש ופיקדונות ', '20 תנועות אחרונות '], ['נכון לתאריך:', 46000, '', 'מטבע:', 'דולר ארה"ב', '', 'יתרת עו"ש:', 1],
    ['תנועות בעו"ש', '', ''], ['', ''], ['תאריך ', 'תיאור', 'תאור מורחב', 'אסמכתא', 'חובה', 'זכות', 'יתרה'], ...run(current, 100), ['', ''],
    ...(deposits ? [['תנועות בפיקדונות', '', ''], ['', ''], ['תאריך ', 'תיאור', 'תאור מורחב', 'אסמכתא/פיקדון', 'חובה', 'זכות', 'יתרה'], ...run(deposits, 0), ['', '']] : [])] };
};
const current = [[day(2025, 1, 10), 'משוטף לשוטף', 3000], [day(2025, 1, 10), 'משוטף לשוטף', -3000], [day(2025, 1, 12), 'העברת כספים', 20000], [day(2025, 1, 13), 'משוטף לפקדון', -20000], [day(2025, 1, 13), 'תיקון ריבית', 12.5],
  [day(2026, 1, 13), 'פרעון פקדון', 20800], [day(2026, 2, 2), 'העברת כספים', -15000], [day(2026, 3, 2), 'עמלת מט"ח', -10]];
const deposits = [[day(2025, 1, 13), 'משוטף לפקדון', 20000], [day(2025, 1, 13), 'ריבית במט"ח', -12.5], [day(2025, 1, 13), 'מפקדון לשוטף', 12.5], [day(2026, 1, 13), 'ריבית מט"ח', 800], [day(2026, 1, 13), 'פרעון פקדון', -20800]];
const sheetOf = (sheet, file) => { const layout = detectLayout(sheet); return { file, sheet, layout, result: extract(sheet, layout, file) }; };
const shekels = (rows, start = 5000) => { let b = start; return { name: 'y', rows: [['תאריך', 'תיאור', 'אסמכתה', 'חובה', 'זכות', 'יתרה בש"ח'], ...rows.map(([t, desc, amount]) => { b = Math.round((b + amount) * 100) / 100; return [serial(t), desc, '1', amount < 0 ? -amount : '', amount > 0 ? amount : '', b]; })] }; };
const home = [[day(2026, 1, 1), 'שופרסל', -300], [day(2026, 2, 3), 'המרת מט"ח', 54000], [day(2026, 2, 3), 'זיכוי', 7000], [day(2026, 3, 5), 'שופרסל', -200]];
const usd = () => sheetOf(build(current, deposits), 'usd'), ils = () => sheetOf(shekels(home), 'ils');
const work = (sheets, mine) => { const main = mergeFiles(prepare(sheets)).tx, rows = mergeFiles(foreignBanks(sheets)).tx; return { main, rows, ...foreignAccounts(rows, main, homeCurrency(sheets), mine) }; };

test('the file: dollars by its own label, two tables, each with a balance that follows', () => {
  const { result: r } = usd();
  assert.deepEqual([r.currency, r.kind, r.tx.length, r.skipped.length, r.check.ok === r.check.total, r.check.total], ['USD', 'bank', 13, 0, true, 11]);
  assert.deepEqual([r.tx.filter(x => x.place === 'deposit').length, r.tx[0].ref], [5, '900']);
  assert.equal(ils().result.tx.some(x => x.place), false);
});

test('shekels stay the main currency whichever file comes first, and the dollars stay out of the main rows', () => {
  for (const sheets of [[usd(), ils()], [ils(), usd()]]) {
    const { main, rows } = work(sheets);
    assert.deepEqual([homeCurrency(sheets), main.length, rows.length, rows[0].currency], ['ILS', 4, 13, 'USD']);
  }
  const alone = [usd()];
  assert.deepEqual([homeCurrency(alone), prepare(alone).flat().length, foreignBanks(alone).flat().length], ['USD', 8, 0]); // its deposits table would repeat its own rows
});

test('what is in the account and its deposits on any day, by the bank, and what the deposits made', () => {
  const [a] = work([usd(), ils()]).accounts;
  assert.deepEqual([heldOn(a.current, day(2025, 6, 1)), a.depositOn(day(2025, 6, 1)), a.depositOn(day(2024, 1, 1)), a.depositOn(day(2026, 6, 1))], [112.5, 20000, 0, 0]);
  assert.equal(a.on(day(2026, 6, 1)), 5902.5);
  assert.deepEqual(a.interest.map(x => x.amount), [800]); // the correction and its reversal cancel out
  assert.ok(Math.abs(a.rate.year - 0.04) < 0.0001, String(a.rate.year));
});

test('a conversion between the accounts gives the rate, and is neither income nor spending', () => {
  const { main, accounts, rates, pairs, joining } = work([usd(), ils()]);
  assert.deepEqual([[...pairs.keys()].map(x => x.desc), rates.USD.map(r => r.rate)], [['המרת מט"ח'], [3.6]]);
  assert.deepEqual(joining.map(x => [x.desc, x.fx.amount, x.amount]), [['העברת כספים', 20000, 72000], ['העברת כספים', -15000, -54000], ['עמלת מט"ח', -10, -36], ['ריבית מט"ח', 800, 2880]]);
  const { tx } = enrich([...main.map(x => (pairs.has(x) ? { ...x, conversion: {} } : x)), ...joining]);
  ownMoves(tx, CATEGORIES);
  assert.deepEqual(tx.filter(x => x.fx || x.conversion).map(x => [x.cat, x.conf]), [['own', 'sure'], ['own', 'guess'], ['own', 'sure'], ['fees', 'sure'], ['returns', 'sure']]);
  const bank = tx.filter(x => !x.fx), r = reconcile({ tx, banks: [{ rows: bank }], accounts: [], statements: [], from: day(2026, 1, 1), to: day(2026, 12, 1) });
  assert.deepEqual([Math.round(r.abroad), Math.round(r.off), Math.round(r.cards), r.stray.length], [2844, 0, 0, 0]);
  assert.equal(accounts.length, 1);
});

test('without a conversion nothing is guessed, and a rate you enter is used; the nearest one wins', () => {
  const plain = () => sheetOf(shekels([home[0], home[3]]), 'ils');
  const none = work([usd(), plain()]);
  assert.deepEqual([none.rates, none.joining.length, none.accounts[0].on(day(2026, 6, 1))], [{}, 0, 5902.5]);
  const mine = work([usd(), plain()], { USD: [{ t: day(2025, 1, 1), value: 3.5 }, { t: day(2026, 3, 1), value: 4 }] });
  assert.deepEqual(mine.joining.map(x => x.amount), [70000, -60000, -40, 3200]);
  assert.equal(rateOn([], 0), null);
});

test('a better rate does not lose a category you chose for a payment', () => {
  const key = value => txKey(enrich(work([usd(), ils()], { USD: [{ t: day(2026, 3, 2), value }] }).joining).tx.find(x => x.desc.startsWith('עמלת')));
  assert.equal(key(3.5), key(3.7));
});

test('a file with no deposits table: what went in and has not come back', () => {
  const [a] = work([sheetOf(build(current.slice(0, 5)), 'usd'), ils()]).accounts;
  assert.deepEqual([a.exact, a.depositOn(day(2025, 6, 1))], [false, 20000]);
});

const placesOf = (sheets, choices = {}, mine) => {
  const group = id => CATEGORIES[id].group, moved = x => Boolean(choices.moved?.[txKey(x)]);
  const main = mergeFiles(prepare(sheets)).tx, rows = mergeFiles(foreignBanks(sheets)).tx, f = foreignAccounts(rows, main, homeCurrency(sheets), mine, moved);
  const { tx } = enrich([...main.map(x => (f.pairs.has(x) ? { ...x, conversion: {} } : x)), ...f.joining], { payees: [], single: {}, ...choices.rules });
  ownMoves(tx, CATEGORIES);
  const home = findAccounts(tx.filter(x => !x.fx && !(x.conversion && x.cat === 'own')), { choices, keyOf: txKey, groupOf: group, start: 0 }).accounts;
  return { tx, f, home, ...foreignPlaces(tx, { accounts: f.accounts, rates: f.rates, home, choices, groupOf: group, keyOf: txKey }) };
};
const trade = [[day(2025, 1, 5), 'עמלת מט"ח', -10], [day(2025, 6, 2), 'העברת כספים', -5000], [day(2026, 1, 2), 'העברת כספים', 5600]];
const traded = () => sheetOf(build(trade), 'usd'), rate = { USD: [{ t: day(2025, 6, 1), value: 3.5 }, { t: day(2026, 1, 1), value: 4 }] };
const invest = [[day(2026, 1, 1), 'קניית ני"ע', -300], [day(2026, 3, 5), 'שופרסל', -200]];

test('a transfer out of the dollar account makes an account in dollars, worth shekels at the rate of the day', () => {
  const { accounts: [a, ...rest], home } = placesOf([traded(), sheetOf(shekels(invest), 'ils')], {}, rate);
  assert.deepEqual([rest.length, a.currency, a.id.endsWith('@USD'), a.rows.map(x => x.amount)], [0, 'USD', true, [-5000, 5600]]);
  const t = day(2025, 7, 1);
  assert.deepEqual([valueOn(a, t, true), valueOn(a, t), periodOf(a, t - 60 * 864e5, t).put, periodOf(a, t - 60 * 864e5, t, true).put], [5000, 17500, 17500, 5000]);
  assert.equal(home.length, 1); // the shekel side is left alone
});

test('it can go to an account known from shekels, which then holds dollars too; what it made is a gain', () => {
  const sheets = () => [traded(), sheetOf(shekels(invest), 'ils')], plain = placesOf(sheets(), {}, rate), into = plain.home[0];
  const moved = Object.fromEntries(plain.accounts[0].rows.map(x => [txKey(x), `${into.id}@USD`]));
  const { accounts: [a], tx, extra } = placesOf(sheets(), { moved }, rate);
  assert.deepEqual([a.id, a.name, a.kind, Math.round(a.gain)], [`${into.id}@USD`, into.name, 'securities', 600]);
  assert.deepEqual(extra.map(x => [x.cat, x.amount, x.fx.amount]), [['returns', 2400, 600]]);
  assert.deepEqual([plain, { tx }].map(q => q.tx.find(x => x.fx?.row.amount === -5000).conf), ['guess', 'sure']); // the bank does not say where to, until you do
  const back = tx.find(x => x.fx?.row.amount === 5600);
  assert.deepEqual([back.amount, back.fx.amount, moved[txKey(back)]], [20000, 5000, a.id]); // still found under the key it was saved by
  // Balances are in dollars, and merging the shekel account takes its dollars along.
  const other = placesOf(sheets(), { moved, balances: { [a.id]: [{ t: day(2026, 2, 1), value: 900 }] }, merged: { [into.id]: 'u:broker' }, names: { 'u:broker': 'Broker' } }, rate).accounts[0];
  assert.deepEqual([other.id, other.name], ['u:broker@USD', 'Broker']);
  assert.equal(valueOn(placesOf(sheets(), { moved, balances: { [a.id]: [{ t: day(2026, 2, 1), value: 900 }] } }, rate).accounts[0], day(2026, 3, 1)), 3600);
});

test('a transfer taken for a conversion is not one once you move it', () => {
  const sheets = () => [usd(), ils()], before = placesOf(sheets()), x = before.tx.find(q => q.fx?.paired);
  const after = placesOf(sheets(), { moved: { [txKey(x)]: 'u:broker@USD' }, names: { 'u:broker@USD': 'Broker' }, rules: { single: { [txKey(x)]: 'own' } } }, { USD: [{ t: day(2026, 1, 1), value: 3.6 }] });
  assert.deepEqual([before.f.pairs.size, after.f.pairs.size], [1, 0]);
  assert.deepEqual(after.accounts.find(a => a.id === 'u:broker@USD').rows.map(r => r.amount), [-15000]);
});
