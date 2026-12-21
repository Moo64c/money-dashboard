import test from 'node:test';
import assert from 'node:assert/strict';
import { mask, maskPages } from '../scripts/mask-report.mjs';

// All names and amounts are invented.
const hidden = n => '\u05D0'.repeat(n);
const flip = w => [...w].reverse().join('');

test('report words stay, names and numbers do not', () => {
  assert.equal(mask('שווי שוק'), 'שווי שוק');
  assert.equal(mask('סה"כ דיבידנד בש"ח'), 'סה"כ דיבידנד בש"ח');
  assert.equal(mask('אורי'), hidden(4));
  assert.equal(mask('Acme ETF IL0012345678'), 'xxxx ETF xx9999999999');
  assert.equal(mask('-12,345.60 ₪ 7.5%'), '-99,999.99 ₪ 9.9%');
  assert.equal(mask('someone@example.com'), 'xxxxxxx@xxxxxxx.xxx');
});

test('a known word glued to an unknown one is hidden', () => {
  assert.equal(mask('תיק' + 'אורי'), hidden(7));
  assert.equal(mask('ETFacme'), 'xxxxxxx');
});

test('Hebrew in left-to-right order is recognised, and names in that order are still hidden', () => {
  assert.equal(mask(flip('דיבידנד')), flip('דיבידנד'));
  assert.equal(mask(flip('אורי')), hidden(4));
});

test('digits of other scripts, accents, invisible characters and broken fonts do not get through', () => {
  assert.equal(mask('\u0661\u0662 \u00BD'), '99 9');
  assert.equal(mask('e\u0301a'), 'xxx');
  assert.equal(mask('\u200F5\uE012'), '<200f>9\u25A1');
});

test('pages keep their layout, and nothing outside the words is copied', () => {
  const word = (x, y, text) => `<word xMin="${x}" yMin="${y}" xMax="${x + 30}" yMax="${y + 10}">${text}</word>`;
  const r = maskPages(`<title>אורי 123</title><page width="595.2" height="842">${word(300, 50.4, 'כמות')}${word(100, 50, '1,250')}${word(100, 70, 'A&amp;B &#1488;')}</page><page width="595" height="842"/>`);
  assert.equal(r.text, '\n== page 1, 595 x 842\ny50 h10 | 100-130:9,999 | 300-330:כמות\ny70 h10 | 100-130:x&x א\n\n== page 2, 595 x 842');
  assert.deepEqual([r.pages, r.words, r.kept, r.hidden], [2, 3, 1, 3]);
});
