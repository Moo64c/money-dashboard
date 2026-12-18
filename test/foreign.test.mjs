import test from 'node:test';
import assert from 'node:assert/strict';
import { foreignBanks, homeCurrency, prepare } from '../public/js/cards.js';
import { enrich, txKey } from '../public/js/enrich.js';
import { foreignAccounts, heldOn, ownMoves, rateOn } from '../public/js/foreign.js';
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
