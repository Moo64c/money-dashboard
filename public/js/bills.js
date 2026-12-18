// Treasury bills (Israel's makam, and the like). A bill pays no interest: it is bought below its face value and pays the
// face value back within a year, so the only gain is the difference. The bank often words the purchase and the
// maturity differently, so a maturity is matched to its purchase by amount, time and series rather than by text.
import { norm } from './text.js';

const DAY = 864e5, LONGEST = 380 * DAY, TOP_RATE = 0.08; // a bill lasts up to a year; no bill is expected to yield more a year
const text = x => ` ${norm(`${x.desc} ${x.details} ${x.memo}`)} `;
const BILL = new RegExp(`(?:^| )[בלהמוש]?(?:${norm('מק"מ')}|${norm('מ.ק.מ')}|${norm('מלווה קצר מועד')})(?= |\\d)|treasury bill| t bills? | tbills? `);
const COST = [' מס ', 'עמלה', 'עמלת', 'עמלות', 'דמי ', ' tax ', ' fee '].map(w => (w.startsWith(' ') ? ' ' : '') + norm(w) + (w.endsWith(' ') ? ' ' : ''));
const REDEEMED = ['פדיון', 'פידיון', 'פירעון', 'פרעון', 'נפרע', 'redemption', 'matured', 'maturity'].map(norm);
const GENERIC = ['ניירות ערך', 'נייר ערך', 'ני"ע'].map(norm);
const NOT_BILL = ['מניות', 'מניית', 'מניה', 'קרן', 'קרנות', 'תעודת סל', 'תעודות סל', 'פקדון', 'פיקדון', 'חסכון', 'חיסכון', 'גמל', 'השתלמות', 'פנסיה', 'הלוואה', 'דיבידנד', 'nasdaq', 'stock', 'fund', 'deposit', 'loan', 'dividend'].map(norm);

/** Does the text name a treasury bill? Tax and fees on one are costs, not money in it. */
export const isBill = x => { const t = text(x); return BILL.test(t) && !COST.some(w => t.includes(w)); };
/** Money back that may be a bill although its text does not say so: a redemption, or securities in general. */
const maybeBack = x => { const t = text(x); return [...REDEEMED, ...GENERIC].some(w => t.includes(w)) && ![...NOT_BILL, ...COST].some(w => t.includes(w)); };
const maybeBought = x => { const t = text(x); return GENERIC.some(w => t.includes(w)) && ![...NOT_BILL, ...COST].some(w => t.includes(w)); };
/** The series or security number the text gives: 816 in "makam 816", or a longer number. */
const series = x => new RegExp(`(?:${norm('מק"מ')}|${norm('מ.ק.מ')}) ?(\\d{3,4})(?!\\d)`).exec(text(x))?.[1] ?? / (\d{6,9}) /.exec(text(x))?.[1] ?? null;

/** Purchases (one, or several in a row) that a payment back can be the maturity of, or null. lots: oldest first. */
function match(lots, x) {
  const s = series(x), ok = lots.filter(l => l.x.t < x.t && x.t - l.x.t <= LONGEST && !(s && l.series && s !== l.series));
  const fits = set => { const cost = set.reduce((n, l) => n + l.left, 0), most = set.reduce((n, l) => n + l.left * (1 + TOP_RATE * (x.t - l.x.t) / (365 * DAY)), 0); return x.abs >= cost * 0.998 && x.abs <= most * 1.002; };
  const named = s ? ok.filter(l => l.series === s) : [];
  if (named.length && fits(named)) return named;
  for (let n = 1; n <= Math.min(ok.length, 12); n++) for (let i = 0; i + n <= ok.length; i++) { const set = ok.slice(i, i + n); if (fits(set)) return set; }
  return null;
}

/**
 * rows: every row that could be a bill. at(x): its account; fixed(x): you put it there. home: the account for bills.
 * Returns {place: Map row -> account, closes: Map maturity row -> the purchases it pays back}.
 */
export function followBills(rows, { at, fixed, home }) {
  const place = new Map(), closes = new Map(), open = [], plain = [], where = x => place.get(x) ?? at(x);
  const drop = (list, set) => { for (const l of set) list.splice(list.indexOf(l), 1); };
  for (const x of [...rows].sort((p, q) => p.t - q.t || p.id - q.id)) {
    const bill = isBill(x);
    if (x.out) { if (bill) open.push({ x, left: x.abs, series: series(x) }); else if (maybeBought(x)) plain.push({ x, left: x.abs, series: series(x) }); continue; }
    if (!bill && !maybeBack(x)) continue;
    const mine = list => (fixed(x) ? list.filter(l => where(l.x) === at(x)) : list);
    let set = match(mine(open), x);
    if (set) drop(open, set);
    else if (bill && (set = match(mine(plain), x))) { // the purchase only said "securities": the maturity tells what it was
      drop(plain, set);
      if (!fixed(x)) for (const l of set) if (!fixed(l.x)) place.set(l.x, home);
    }
    if (set) { closes.set(x, set.map(l => l.x)); if (!fixed(x)) place.set(x, where(set[0].x)); continue; }
    if (bill && x.cat !== 'returns') { let left = x.abs; for (const l of mine(open)) { const n = Math.min(l.left, left); l.left -= n; left -= n; if (l.left < 0.005) drop(open, [l]); if (left < 0.005) break; } } // sold in part
  }
  return { place, closes };
}
