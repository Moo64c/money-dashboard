import test from 'node:test';
import assert from 'node:assert/strict';
import { NO_HOLDING, isOpen, keysOf, moneyOf, settled } from '../public/js/lines.js';

// All names and amounts are invented.
const line = (more = {}) => ({ settled: 5, date: 3, no: '99', type: 'x', name: 'ODD', quantity: 30, price: 370, amount: 0, kind: 'other', leg: null, currency: 'USD', ...more });
const nobody = () => ({ id: null });

test('a choice for every line like it reaches other days, and one for a single line wins', () => {
  const a = line(), b = line({ date: 9, settled: 11, quantity: 4 }), choices = { [keysOf(a).like]: { kind: 'dividend', of: '7' }, [keysOf(b).one]: { kind: 'tax' } };
  assert.deepEqual([settled(a, choices), settled(b, choices)].map(m => [m.kind, m.no]), [['dividend', '7'], ['tax', '7']]);
  assert.equal(settled(line({ quantity: -1 }), choices).kind, 'other'); // the other way is another thing
  assert.equal(settled(a, {}), a);
});

test('the holding of a dividend is also that of the tax on it, and of nothing else', () => {
  const d = line({ name: 'דיב/ US QQQM', kind: 'dividend' }), tax = line({ name: 'מסח/ US QQQM', kind: 'withheld', quantity: -7 }), trade = line({ name: 'US QQQM', kind: 'buy' }), choices = { [keysOf(d).payer]: { of: '7' } };
  assert.deepEqual([d, tax, trade, line({ name: 'דיב/ US ZZZ', kind: 'dividend' })].map(m => settled(m, choices).no), ['7', '7', '99', '99']);
});

test('a line changed into a sale takes shares away, and no holding leaves its number alone', () => {
  const a = line(), one = keysOf(a).one;
  assert.deepEqual([settled(a, { [one]: { kind: 'sell' } }).quantity, settled(a, { [one]: { kind: 'withheld' } }).quantity, settled(a, { [one]: { kind: 'buy' } }).quantity], [-30, -30, 30]);
  assert.deepEqual([settled(a, { [one]: { of: NO_HOLDING } }).no, settled(a, { [one]: { of: NO_HOLDING } }).placed], ['99', true]);
});

test('what needs a look: no kind, or a dividend of nobody, until you have said', () => {
  const a = line(), one = keysOf(a).one, d = line({ kind: 'dividend' });
  assert.deepEqual([isOpen(a, nobody), isOpen(d, nobody), isOpen(d, () => ({ id: '7' })), isOpen(line({ kind: 'buy' }), nobody)], [true, true, false, false]);
  assert.equal(isOpen(settled(a, { [one]: { kind: 'other' } }), nobody), false);
  assert.equal(isOpen(settled(d, { [one]: { of: NO_HOLDING } }), nobody), false);
});

test('the money of a line', () => {
  assert.deepEqual([moneyOf(line({ kind: 'dividend' })), moneyOf(line({ kind: 'tax', amount: -120, currency: 'ILS' })), moneyOf(line({ kind: 'buy', leg: { currency: 'USD', amount: -9 } })), moneyOf(line({ kind: 'buy' }))], [{ v: 30, currency: 'USD' }, { v: -120, currency: 'ILS' }, { currency: 'USD', v: -9 }, null].map(x => x && { v: x.v, currency: x.currency }));
});
