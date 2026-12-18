// Where the money is. The bank account has a running balance in its file; every other place money moves to and
// from (a deposit, a savings plan, an investment account, a pension fund, another account of yours, a loan) is
// worked out from the transfers themselves, and what is in it is estimated from what went in and came back.
// Whatever came back beyond what went in is a gain, and counts as Interest & investment gains.
import { norm } from './text.js';

const DAY = 864e5;
export const KINDS = {
  deposit: { name: 'Deposit', grows: true },
  savings: { name: 'Savings plan', grows: true },
  securities: { name: 'Investments', grows: true },
  pension: { name: 'Pension or study fund', grows: true },
  own: { name: 'Another account of yours' },
  loan: { name: 'Loan', owed: true },
  other: { name: 'Savings', grows: true },
};
// Phrases, compared after norm() like the text (no quotes, no final letters). A space at either end means a whole word.
const FAMILIES = Object.entries({
  pension: ['קרן השתלמות', 'השתלמות', 'קופת גמל', ' גמל ', 'פנסיה', 'פנסיוני', 'pension', 'provident', '401k', 'altersvorsorge'],
  deposit: ['פקדון', 'פיקדון', 'פקדונות', ' פקמ ', 'term deposit', 'time deposit', 'fixed deposit', 'festgeld'],
  securities: ['ניירות ערך', ' ניע ', ' ני ע ', 'מניות', 'מניית', ' מניה ', 'בורסה', 'תיק השקעות', 'קרן נאמנות', 'קרנות נאמנות', 'תעודת סל', 'תעודות סל', 'nasdaq', 'nyse', ' stock', ' shares ', 'securities', 'brokerage', ' etf ', 'crypto', 'portfolio', ' depot ', 'wertpapier'],
  savings: ['חיסכון', 'חסכון', 'saving', 'sparen', 'sparplan', 'epargne', 'ahorro', 'risparmio'],
  loan: ['הלוואה', 'הלואה', ' loan', 'kredit', 'darlehen'],
}).map(([kind, words]) => [kind, words.map(w => `${w.startsWith(' ') ? ' ' : ''}${norm(w)}${w.endsWith(' ') ? ' ' : ''}`)]);
const ACCOUNT_NO = /(?<![\d-])(\d{2,3}-\d{3}-\d{4,9})(?![\d-])/;
const MOVES = new Set(['savings', 'own', 'drawn', 'loans', 'borrowed']);

/** Is this row money moving between the bank account and another place of yours? */
export const isMove = (x, groupOf) => !x.isCard && (MOVES.has(x.cat) || groupOf(x.cat) === 'savings' || (x.cat === 'returns' && familyOf(x)));
const text = x => norm(`${x.desc} ${x.details} ${x.memo}`);
export function familyOf(x) { const t = ` ${text(x)} `; return FAMILIES.find(([, words]) => words.some(w => t.includes(w)))?.[0] ?? null; }

/**
 * The account a row belongs to, before your own choices: an account number in the text, then a named fund, broker
 * or lender, then the kind of place (the bank's own deposits are one place), and last the payee.
 */
export function accountKey(x) {
  const loan = x.cat === 'loans' || x.cat === 'borrowed', family = loan ? 'loan' : familyOf(x);
  const kind = loan ? 'loan' : x.cat === 'own' ? 'own' : family === 'loan' ? 'other' : family ?? 'other';
  const no = ACCOUNT_NO.exec(`${x.desc} ${x.details} ${x.memo}`)?.[1];
  if (no) return { key: `no:${no}`, kind };
  if (x.brand) return { key: `b:${norm(x.brand)}`, kind };
  if (family) return { key: `k:${family}`, kind };
  return { key: `p:${x.payeeId}`, kind };
}

/**
 * tx: enriched rows. choices: {names, kinds, merged: {id: into}, moved: {txKey: id}, balances: {id: [{t, value}]}}.
 * bank: [{id, name, rows}] each bank file's account, its rows with their running balances, newest last.
 * Returns {accounts, gains: [{x, gain, from}]}: every account with its rows, and the part of each row that is a gain.
 */
export function findAccounts(tx, { choices = {}, keyOf = () => null, groupOf, start }) {
  const merged = choices.merged || {}, find = id => { const seen = new Set(); while (merged[id] && !seen.has(id)) { seen.add(id); id = merged[id]; } return id; };
  const byId = new Map();
  for (const x of tx) {
    if (!isMove(x, groupOf)) continue;
    const auto = accountKey(x), id = find(choices.moved?.[keyOf(x)] ?? auto.key);
    if (!byId.has(id)) byId.set(id, { id, kind: auto.kind, rows: [], kinds: new Map(), names: new Map() });
    const a = byId.get(id);
    a.rows.push(x);
    a.kinds.set(auto.kind, (a.kinds.get(auto.kind) || 0) + x.abs);
    if (!x.nameless) a.names.set(x.payee.name, (a.names.get(x.payee.name) || 0) + 1);
  }
  // Money that came back from a place you never paid into, to the cent of something you put somewhere else: the same place.
  for (const a of [...byId.values()]) {
    if (a.rows.some(x => x.out) || a.kind === 'loan' || choices.kinds?.[a.id] || a.id.startsWith('no:')) continue;
    const home = [...byId.values()].find(b => b !== a && KINDS[b.kind].grows && b.rows.some(y => y.out && a.rows.some(x => x.t > y.t && x.abs >= y.abs && x.abs <= y.abs * 1.25)));
    if (home) { home.rows.push(...a.rows); byId.delete(a.id); }
  }
  const gains = [];
  const accounts = [...byId.values()].map(a => {
    a.rows.sort((p, q) => p.t - q.t || p.id - q.id);
    a.kind = choices.kinds?.[a.id] ?? [...a.kinds].sort((p, q) => q[1] - p[1])[0][0];
    const fallback = { deposit: 'Deposits', savings: 'Savings plans', securities: 'Investments', pension: 'Pension and study funds', loan: 'Loans', own: 'Another account', other: 'Savings' }[a.kind];
    a.name = choices.names?.[a.id] || (a.id.startsWith('k:') ? null : [...a.names].sort((p, q) => q[1] - p[1])[0]?.[0]) || fallback;
    a.balances = [...(choices.balances?.[a.id] || [])].sort((p, q) => p.t - q.t);
    replay(a, start, gains);
    delete a.kinds; delete a.names;
    return a;
  });
  return { accounts: accounts.sort((p, q) => (KINDS[p.kind].owed ? 1 : 0) - (KINDS[q.kind].owed ? 1 : 0) || Math.abs(q.value ?? q.open) - Math.abs(p.value ?? p.open)), gains };
}

/**
 * Goes through an account in date order. Each payment in is a lot; money coming back first closes a lot it matches
 * (a deposit paid back with its interest), otherwise takes from the oldest lots. A balance you entered replaces the lots.
 * Sets put, back, gain, unexplained, open (what is still in, as far as the files show), value and history.
 */
function replay(a, start, gains) {
  const grows = KINDS[a.kind].grows, owed = KINDS[a.kind].owed;
  let lots = [], known = null, gain = 0, unexplained = 0, put = 0, back = 0;
  const marks = a.balances.map(b => ({ t: b.t, balance: b.value }));
  // Opened inside the files: nothing was there before, so whatever comes back beyond the lots is a gain.
  const opened = a.rows[0] && a.rows[0].t > start + 31 * DAY && (owed ? !a.rows[0].out : a.rows[0].out);
  a.history = [];
  const events = [...a.rows.map(x => ({ t: x.t, x })), ...marks].sort((p, q) => p.t - q.t || (p.balance !== undefined ? 1 : -1));
  for (const e of events) {
    if (e.balance !== undefined) { known = { t: e.t, value: e.balance }; lots = owed ? [] : [{ left: e.balance, t: e.t }]; continue; }
    const x = e.x, into = owed ? !x.out : x.out; // a loan: money you received is what you owe
    if (known) known.value += (into ? 1 : -1) * x.abs;
    // Put in and came back are as the bank account sees them: repaying a loan is money put in.
    if (x.out) put += x.abs; else back += x.abs;
    if (into) { lots.push({ left: x.abs, t: x.t }); continue; }
    if (owed || !grows) { take(lots, x.abs); continue; }
    if (x.cat === 'returns') { gain += x.abs; continue; } // interest or a dividend, paid out on its own
    const pair = lots.filter(l => l.left <= x.abs + 0.005 && x.abs <= l.left * 1.25).sort((p, q) => (x.abs - p.left) - (x.abs - q.left))[0];
    let g = 0;
    if (pair) { g = x.abs - pair.left; lots.splice(lots.indexOf(pair), 1); }
    else { const rest = take(lots, x.abs); if (rest > 0.005) { if (opened || known) g = rest; else unexplained += rest; } }
    if (g > 0.005) { gain += g; gains.push({ x, gain: Math.round(g * 100) / 100, from: a, lot: pair }); }
  }
  const open = lots.reduce((s, l) => s + l.left, 0);
  Object.assign(a, { put, back, gain, unexplained, open, opened, known, value: known ? known.value : opened ? open : null });
}
const take = (lots, amount) => { let left = amount; while (left > 0.005 && lots.length) { const l = lots[0], n = Math.min(l.left, left); l.left -= n; left -= n; if (l.left <= 0.005) lots.shift(); } return left; };

/** A row's whole amount, as the bank moved it: a gain split off into a row of its own is added back. */
export const whole = x => x.abs + (x.gained || 0);
const gainIn = x => x.gained || (x.cat === 'returns' ? x.abs : 0);
const into = (a, x) => (KINDS[a.kind].owed ? !x.out : x.out);

/** What went in from the bank account, came back to it, and was gained, between two days. A loan repayment is money put in. */
export function periodOf(a, from, to) {
  const rows = a.rows.filter(x => x.t >= from && x.t <= to);
  return { put: rows.filter(x => x.out).reduce((s, x) => s + whole(x), 0), back: rows.filter(x => !x.out).reduce((s, x) => s + whole(x), 0), gain: KINDS[a.kind].grows ? rows.reduce((s, x) => s + gainIn(x), 0) : 0, n: rows.length };
}

/**
 * What was in the account (or owed on a loan) at the end of a day, or null when nothing says. A gain is counted
 * when it is paid out, since growth in between does not show in the files. From the latest balance you entered
 * before the day (or the first after it, going back); otherwise from the money that was there before the files.
 */
export function valueOn(a, t) {
  const step = x => (into(a, x) ? whole(x) : -whole(x)) + (KINDS[a.kind].grows ? gainIn(x) : 0);
  const before = a.balances.filter(b => b.t <= t).at(-1), after = a.balances.find(b => b.t > t);
  if (before) return a.rows.filter(x => x.t > before.t && x.t <= t).reduce((v, x) => v + step(x), before.value);
  if (after) return a.rows.filter(x => x.t > t && x.t <= after.t).reduce((v, x) => v - step(x), after.value);
  if (!KINDS[a.kind].grows) return a.opened ? a.rows.filter(x => x.t <= t).reduce((v, x) => v + step(x), 0) : null;
  return Math.max(0, a.rows.filter(x => x.t <= t).reduce((v, x) => v + step(x), a.unexplained));
}

/** The bank account's balance on a day: the last row's running balance at or before it. rows: oldest first. */
export function balanceOn(rows, t) {
  let at = null;
  for (const x of rows) { if (x.t > t) break; if (Number.isFinite(x.balance)) at = x; }
  return at ? at.balance : null;
}
