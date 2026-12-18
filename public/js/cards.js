// Card statements next to a bank account: which bank debit does each statement explain?
// The itemised payments count, the debit they explain does not, and whatever a statement does not
// explain stays visible as a card bill. Nothing is hidden without a statement to show for it.
import { clean, norm } from './text.js';
import { CATEGORIES, brands } from './lexicon.js';
import { placeInstallments } from './table.js';

const DAY = 864e5;
const total = rows => rows.reduce((s, x) => s - x.amount, 0);
const cents = n => Math.round(n * 100);

const NETWORKS = [['mastercard', /מא?סטר ?קא?רד|master ?card/], ['visa', /ויזה|visa/], ['amex', /אמריקנ אקספרס|amex|american express/], ['diners', /דיינרס|diners/], ['isracard', /ישראכרט|isracard/]];
const networkOf = text => NETWORKS.find(([, re]) => re.test(norm(text)))?.[0] ?? null;

function cardName(x) {
  const brand = brands.find(x.cardText || '').find(h => h.value.cat === 'cards')?.value.brand;
  const n = networkOf(x.cardText || ''), name = brand || (n ? n[0].toUpperCase() + n.slice(1) : 'Card');
  return x.card ? `${name} ${x.card}` : clean(x.file.replace(/\.\w+$/, ''));
}

const currencyOf = s => s.layout.currency ?? s.result.currency ?? null;
/** The currency everything is added up in: shekels when a bank file has them, or else the one with the most rows. A bank file that does not say is the main account. */
export function homeCurrency(sheets) {
  const banks = sheets.filter(s => s.result.kind === 'bank' && s.result.tx.length), rows = new Map();
  for (const s of banks) rows.set(currencyOf(s), (rows.get(currencyOf(s)) || 0) + s.result.tx.length);
  if (rows.has('ILS') || rows.has(null)) return rows.has('ILS') ? 'ILS' : null;
  return [...rows].sort((a, b) => b[1] - a[1])[0]?.[0] ?? sheets.map(currencyOf).find(Boolean) ?? null;
}
/** Marks each bank file that is in another currency than the main one, when there is a main one. */
function markAbroad(sheets) {
  const home = homeCurrency(sheets), known = sheets.some(s => s.result.kind === 'bank' && s.result.tx.length && currencyOf(s) === home);
  for (const s of sheets) {
    const own = currencyOf(s);
    s.abroad = s.result.kind === 'bank' && s.result.tx.length && own && own !== home && known ? own : null;
  }
}
/** Bank files in another currency, as rows of accounts of their own (foreign.js). */
export function foreignBanks(sheets) {
  markAbroad(sheets);
  return sheets.map(s => (s.abroad ? s.result.tx.map(x => ({ ...x, currency: s.abroad, no: s.result.account ?? '', newestFirst: s.result.check.newestFirst })) : []));
}

/** sheets: [{file, result, layout}]. Marks card rows and returns every sheet's rows, ready to merge. */
export function prepare(sheets) {
  markAbroad(sheets);
  const filled = sheets.filter(s => s.result.tx.length), bank = filled.some(s => s.result.kind === 'bank');
  const currency = bank ? homeCurrency(sheets) : null;
  return sheets.map(s => {
    s.isCard = s.result.kind === 'card' || (s.result.kind === 'unknown' && bank);
    const own = s.layout.currency ?? s.result.currency;
    // Adding dollars to shekels would make every total wrong, so another currency stays out and is reported.
    s.foreign = s.isCard && currency && own && own !== currency && ('charged' in s.layout.cols || s.layout.currency) ? own : null;
    if (s.foreign || s.abroad) return [];
    const rows = s.result.tx.filter(x => x.place !== 'deposit').map(x => ({ ...x })); // the deposits table repeats the account's own rows
    if (!s.isCard) return rows;
    for (const x of rows) { x.isCard = true; x.account = x.card || s.file; x.cardName = cardName(x); }
    placeInstallments(rows);
    return rows;
  });
}

/** A purchase listed as "not charged yet" in one file and as charged in another is one purchase. */
export function settle(tx) {
  const done = new Map();
  for (const x of tx) if (x.isCard && !x.pending) { const k = `${x.account}|${cents(x.amount)}`; (done.get(k) || done.set(k, []).get(k)).push(x); }
  const used = new Set();
  return tx.filter(x => {
    if (!x.pending) return true;
    const twin = done.get(`${x.account}|${cents(x.amount)}`)?.find(y => !used.has(y) && Math.abs(y.t - x.t) <= 7 * DAY && norm(y.desc).slice(0, 4) === norm(x.desc).slice(0, 4));
    if (twin) used.add(twin);
    return !twin;
  });
}

/** Combination of up to four items that adds up to the target exactly (in cents). */
function adding(items, value, target) {
  const list = items.slice(0, 14);
  const go = (from, left, size) => {
    if (left === 0 && size > 1) return [];
    if (size === 4) return null;
    for (let i = from; i < list.length; i++) { const r = go(i + 1, left - value(list[i]), size + 1); if (r) return [list[i], ...r]; }
    return null;
  };
  return go(0, target, 0);
}

export const billKey = x => [x.t, x.amount, x.ref, norm(x.desc)].join('|');

/**
 * tx: enriched rows. links: {statementKey: billKey | 'none'} chosen by hand.
 * Returns {tx, statements, bills}. Explained debits get listed = true.
 */
export function linkCards(tx, links = {}) {
  const groups = new Map();
  for (const x of tx) if (x.isCard && !x.pending && x.cat !== 'own') {
    const k = `${x.account}|${x.charge?.from ?? x.file}`;
    (groups.get(k) || groups.set(k, []).get(k)).push(x);
  }
  const statements = [...groups.values()].map(rows => {
    const sumOf = total(rows), c = rows[0].charge, last = rows.reduce((m, x) => Math.max(m, x.bought ?? x.t), 0);
    return { key: [rows[0].account, c?.from ?? last, sumOf.toFixed(2)].join('|'), account: rows[0].account, name: rows[0].cardName, file: rows[0].file, rows, total: sumOf, charge: c, last, when: c?.to ?? last, net: networkOf(rows[0].cardText || rows[0].file), bills: [] };
  }).sort((a, b) => a.when - b.when);
  if (!statements.length) return { tx, statements, bills: tx.filter(x => x.cat === 'cards' && x.out && !x.isCard && !x.fx) };

  const bank = tx.filter(x => !x.isCard && !x.fx), from = Math.min(...bank.map(x => x.t)), to = Math.max(...bank.map(x => x.t));
  const isBill = x => x.out && x.cat === 'cards';
  const bills = bank.filter(isBill), textOf = new Map(), taken = new Set(), learned = new Map();
  const text = b => textOf.get(b) ?? textOf.set(b, `${b.desc} ${b.details} ${b.memo} ${b.ref}`).get(b);
  const inWindow = (s, b) => (s.charge ? (s.charge.from === s.charge.to ? Math.abs(b.t - s.charge.from) <= 6 * DAY : b.t >= s.charge.from - 3 * DAY && b.t <= s.charge.to + 5 * DAY) : b.t >= s.last - 2 * DAY && b.t <= s.last + 45 * DAY);
  const gap = (s, b) => Math.abs(b.t - (s.charge?.from ?? s.last + 10 * DAY));
  const hint = (s, b) => {
    const t = text(b), digits = /^\d{4}$/.test(s.account) && new RegExp(`(?<!\\d)${s.account}(?!\\d)`).test(t), n = networkOf(t);
    return digits ? 4 : learned.get(s.account) === b.payeeId ? 2 : n && s.net ? (n === s.net ? 1 : -1) : 0;
  };
  const join = (s, list, how) => { s.how = how; for (const b of [].concat(list)) { s.bills.push(b); taken.add(b); if (how !== 'part') learned.set(s.account, b.payeeId); } };
  const open = () => statements.filter(s => !s.bills.length && !s.skip && s.total > 0), free = () => bills.filter(b => !taken.has(b));

  for (const s of statements) {
    const want = links[s.key];
    if (want === 'none') s.skip = true;
    else if (want) { const b = bank.find(x => x.out && !taken.has(x) && billKey(x) === want); if (b) join(s, b, 'yours'); }
  }
  // The same amount. A debit nobody recognised as a card bill counts too when it matches to the cent.
  const pairs = open().flatMap(s => bank.filter(b => b.out && inWindow(s, b) && (isBill(b) ? Math.abs(b.abs - s.total) <= 1 : s.charge && b.conf !== 'set' && b.conf !== 'sure' && s.total >= 50 && cents(b.abs) === cents(s.total))).map(b => ({ s, b, off: Math.round(Math.abs(b.abs - s.total)), score: hint(s, b) })))
    .sort((p, q) => p.off - q.off || q.score - p.score || gap(p.s, p.b) - gap(q.s, q.b));
  for (const { s, b } of pairs) if (!s.bills.length && !taken.has(b)) join(s, b, 'amount');
  // Several cards in one debit, or one statement paid in several debits.
  for (const b of free()) { const set = adding(open().filter(s => inWindow(s, b)), s => cents(s.total), cents(b.abs)); if (set) for (const s of set) join(s, b, 'together'); }
  for (const s of open()) { const set = adding(free().filter(b => inWindow(s, b) && hint(s, b) >= 0), b => cents(b.abs), cents(s.total)); if (set) join(s, set, 'parts'); }
  // Nearly: the right card and date, but a purchase in another currency or a fee is missing on one side.
  for (const s of open()) {
    const b = free().filter(b => inWindow(s, b)).map(b => ({ b, score: hint(s, b), off: Math.abs(b.abs - s.total) / b.abs })).filter(q => q.score >= 2 || (q.score >= 0 && q.off <= 0.1) || (q.score === 1 && s.charge && q.off <= 0.5)).sort((p, q) => q.score - p.score || p.off - q.off)[0];
    if (b) join(s, b.b, 'near');
  }

  const extra = [];
  for (const b of taken) {
    const mine = statements.filter(s => s.bills.includes(b)), explained = mine.length === 1 && mine[0].bills.length > 1 ? b.abs : Math.min(b.abs, mine.reduce((n, s) => n + s.total, 0));
    const rest = b.abs - explained;
    b.billed = b.abs;
    if (b.cat !== 'cards') { b.cat = 'cards'; b.group = CATEGORIES.cards.group; b.conf = 'sure'; b.why = 'same amount as your card statement'; }
    b.listed = true;
    if (rest > 1) {
      b.moved ??= b.amount; // what the bank moved: the key your choices are saved under (txKey)
      b.abs = explained; b.amount = -explained;
      const left = { ...b, id: b.id + 0.5, abs: rest, amount: -rest, listed: false, rest: true, why: 'the part of this bill your statement does not list' };
      extra.push(left); b.payee.tx.push(left);
    }
  }
  const itemised = statements.flatMap(s => s.rows.map(x => ({ s, x })));
  for (const s of statements) {
    const paid = s.bills.reduce((n, b) => n + b.billed, 0), shared = s.how === 'together';
    s.billed = s.bills.length ? paid : null; s.shared = shared;
    s.diff = s.bills.length && !shared ? paid - s.total : 0;
    // A purchase of exactly the missing amount is the likely reason: one the bank did not charge, or one listed under another month.
    s.clue = Math.abs(s.diff) <= 1 ? null : itemised.find(q => q.x.account === s.account && (s.diff < 0 ? q.s === s : q.s !== s && !q.s.bills.length && Math.abs(q.s.when - s.when) <= 70 * DAY) && q.x.out && cents(q.x.abs) === cents(Math.abs(s.diff)))?.x ?? null;
    s.state = s.bills.length ? (Math.abs(s.diff) <= 1 ? 'matched' : 'near') : s.skip ? 'skipped' : s.total <= 0 ? 'credit' : !bank.length ? 'alone' : (s.charge?.from ?? s.last) > to ? 'upcoming' : (s.charge?.to ?? s.last + 45 * DAY) < from ? 'before' : 'missing';
    s.choices = bank.filter(b => b.out && (s.bills.includes(b) || (!taken.has(b) && (isBill(b) || (b.method === 'other' && ['none', 'guess'].includes(b.conf))) && Math.abs(b.t - (s.charge?.from ?? s.last + 15 * DAY)) <= 45 * DAY))).sort((a, b) => Math.abs((a.billed ?? a.abs) - s.total) - Math.abs((b.billed ?? b.abs) - s.total)).slice(0, 25);
  }
  return { tx: extra.length ? [...tx, ...extra] : tx, statements, bills: free() };
}
