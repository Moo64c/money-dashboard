import test from 'node:test';
import assert from 'node:assert/strict';
import { accountKey, balanceOn, findAccounts } from '../public/js/accounts.js';
import { CATEGORIES } from '../public/js/lexicon.js';

// All names and amounts are invented.
const at = (m, d = 1) => Date.UTC(2026, m, d);
let n = 0;
const row = (t, amount, cat, desc, extra = {}) => ({ id: n++, t, amount, abs: Math.abs(amount), out: amount < 0, cat, desc, details: '', memo: '', payeeId: extra.payeeId ?? desc, payee: { name: extra.name ?? desc }, nameless: false, ...extra });
const groupOf = cat => CATEGORIES[cat].group;
const run = (tx, choices) => findAccounts(tx, { choices, groupOf, start: at(0), keyOf: x => String(x.id) });
const by = r => Object.fromEntries(r.accounts.map(a => [a.id, a]));

test('a deposit paid back with its interest: the interest is a gain', () => {
  const r = run([row(at(2), -10000, 'savings', 'הפקדה לפקדון'), row(at(5), 10150, 'drawn', 'פירעון פקדון'), row(at(3), -400, 'groceries', 'שופרסל')]);
  const d = by(r)['k:deposit'];
  assert.deepEqual([r.accounts.length, d.kind, d.name, d.put, d.back, d.gain, d.open, d.value], [1, 'deposit', 'Deposits', 10000, 10150, 150, 0, 0]);
  assert.deepEqual(r.gains.map(g => [g.x.desc, g.gain]), [['פירעון פקדון', 150]]);
});

test('an investment account opened during the files: a sale beyond what went in is a gain', () => {
  const buy = m => row(at(m), -1000, 'savings', 'מיטב דש', { brand: 'Meitav' });
  const r = run([2, 3, 4, 5, 6, 7].map(buy).concat(row(at(9), 7000, 'drawn', 'מיטב דש', { brand: 'Meitav' })));
  const a = by(r)['b:meitav'];
  assert.deepEqual([a.name, a.put, a.back, a.gain, a.open], ['מיטב דש', 6000, 7000, 1000, 0]);
});

test('money from before the files is not a gain, and a balance you enter is built on', () => {
  const old = run([row(at(0, 5), 5000, 'drawn', 'משיכה מחסכון')]), s = by(old)['k:savings'];
  assert.deepEqual([s.gain, s.unexplained, s.value], [0, 5000, null]);
  const known = run([row(at(1), -1000, 'savings', 'הפקדה לחסכון'), row(at(4), -1000, 'savings', 'הפקדה לחסכון')], { balances: { 'k:savings': [{ t: at(2), value: 20000 }] } });
  assert.equal(by(known)['k:savings'].value, 21000);
});

test('a loan: what you received is owed, repayments bring it down', () => {
  const r = run([row(at(1), 30000, 'borrowed', 'קבלת הלוואה'), ...[2, 3, 4].map(m => row(at(m), -1000, 'loans', 'החזר הלוואה'))], { balances: { 'k:loan': [{ t: at(3, 15), value: 28000 }] } });
  const l = by(r)['k:loan'];
  assert.deepEqual([r.accounts.length, l.kind, l.put, l.back, l.value], [1, 'loan', 3000, 30000, 27000]);
});

test('your choices: merge, move, rename; and money back from an unknown payee finds its deposit', () => {
  const tx = [row(at(2), -10000, 'savings', 'הפקדה לפקדון'), row(at(5), 10100, 'drawn', 'זיכוי מבנק', { payeeId: 'zz' }), row(at(3), -500, 'savings', 'העברה לאחי', { payeeId: 'bro' })];
  assert.deepEqual(Object.keys(by(run(tx))).sort(), ['k:deposit', 'p:bro']);
  assert.equal(by(run(tx))['k:deposit'].gain, 100);
  const mine = run(tx, { merged: { 'p:bro': 'k:deposit' }, names: { 'k:deposit': 'Big deposit' } });
  assert.deepEqual(mine.accounts.map(a => [a.id, a.name, a.rows.length]), [['k:deposit', 'Big deposit', 3]]);
  const moved = run(tx, { moved: { [String(tx[2].id)]: 'k:securities' }, kinds: { 'k:securities': 'securities' } });
  assert.equal(by(moved)['k:securities'].kind, 'securities');
});

test('account keys and bank balances', () => {
  assert.equal(accountKey(row(0, -100, 'own', 'העברה לחשבוני', { details: 'לחשבון 12-345-678901' })).key, 'no:12-345-678901');
  assert.equal(accountKey(row(0, -100, 'savings', 'קניית ני"ע')).key, 'k:securities');
  assert.equal(balanceOn([{ t: 1, balance: 10 }, { t: 2, balance: 20 }, { t: 3, balance: null }, { t: 5, balance: 50 }], 4), 20);
});

test('an account over time: what went in, came back and was gained, and its value on a day', async () => {
  const { periodOf, valueOn } = await import('../public/js/accounts.js');
  const r = run([row(at(2), -10000, 'savings', 'הפקדה לפקדון'), row(at(5), 10150, 'drawn', 'פירעון פקדון')]);
  const d = r.accounts[0];
  r.gains[0].x.gained = 150; r.gains[0].x.abs -= 150; // as the app splits it
  assert.deepEqual(periodOf(d, at(0), at(11)), { put: 10000, back: 10150, gain: 150, n: 2 });
  assert.deepEqual([valueOn(d, at(1)), valueOn(d, at(3)), valueOn(d, at(6))], [0, 10000, 0]);
  const s = run([row(at(1), -1000, 'savings', 'הפקדה לחסכון'), row(at(4), -1000, 'savings', 'הפקדה לחסכון')], { balances: { 'k:savings': [{ t: at(2), value: 20000 }] } }).accounts[0];
  assert.deepEqual([valueOn(s, at(1, 15)), valueOn(s, at(3)), valueOn(s, at(5))], [20000, 20000, 21000]);
});
