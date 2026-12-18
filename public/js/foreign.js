// A bank account in another currency, next to the main one. Its own balances stay in its own currency. What it earned,
// and what was paid from it, joins the main totals at an exchange rate. The page cannot look rates up, so they come
// from your own conversions (dollars leaving here, shekels arriving there) and from rates you enter.
import { groupBy, sum } from './analyze.js';
import { norm } from './text.js';

const DAY = 864e5;
const text = x => ` ${norm(`${x.desc} ${x.details} ${x.memo}`)} `;
const has = list => { const words = list.map(norm); return x => words.some(w => text(x).includes(w)); };
const isInterest = has(['ריבית', 'interest', 'zinsen']);
const isDeposit = has(['פקדון', 'פיקדון', 'פקדונות', 'פיקדונות', 'לפקדון', 'deposit', 'festgeld']);
const isExchange = has(['מט"ח', 'המרה', 'המרת', 'דולר', 'אירו', 'יורו', 'מטבע', 'usd', 'eur', 'gbp', 'exchange', 'conversion', 'fx ']);
const isTransfer = has(['העברה', 'העברת', 'זיכוי', 'transfer']);
/** Shekels for one unit, wide enough for any year: a pair outside this is not a conversion. Other pairs need a rate from you. */
const PLAUSIBLE = { 'USD>ILS': [2.5, 5], 'EUR>ILS': [3, 6], 'GBP>ILS': [3.5, 7.5], 'CHF>ILS': [2.8, 5.5], 'CAD>ILS': [2, 4], 'AUD>ILS': [1.8, 4] };

/** Balance on a day, from rows oldest first: before the first row, what that row started from. */
export function heldOn(rows, t) {
  if (!rows.length) return 0;
  let at = null;
  for (const x of rows) { if (x.t > t) break; at = x; }
  return at ? at.balance : rows[0].balance - rows[0].amount;
}
/** The rate nearest to a day, or null. */
export const rateOn = (rates, t) => (rates ?? []).reduce((best, r) => (!best || Math.abs(r.t - t) < Math.abs(best.t - t) ? r : best), null)?.rate ?? null;

/**
 * rows: rows of foreign bank files, each with `currency`, `place` ('deposit' for rows of the deposits table), `no`
 * (account number) and `newestFirst`. main: rows of the main bank account. home: its currency. mine: {USD: [{t, value}]}.
 * Returns {accounts, rates: {USD: [{t, rate, mine}]}, pairs: Map main row -> foreign row, joining: rows for the main totals}.
 */
export function foreignAccounts(rows, main, home, mine = {}) {
  const accounts = [...groupBy(rows, x => `${x.currency}:${x.no ?? ''}`)].map(([key, list]) => {
    const order = list.map((x, i) => ({ x, i })).sort((a, b) => a.x.t - b.x.t || (a.x.newestFirst ? b.i - a.i : a.i - b.i)).map(q => q.x);
    const a = { id: `fx:${key}`, currency: list[0].currency, no: list[0].no ?? '', current: order.filter(x => x.place !== 'deposit'), deposits: order.filter(x => x.place === 'deposit') };
    // An interest payment and its reversal on the same day (the bank corrects one by the other) are nothing at all.
    const interest = [...a.deposits, ...a.current].filter(isInterest), undone = new Set();
    for (const x of interest) if (!undone.has(x)) { const y = interest.find(q => q !== x && !undone.has(q) && q.t === x.t && Math.abs(q.amount + x.amount) < 0.005); if (y) undone.add(x).add(y); }
    a.interest = interest.filter(x => !undone.has(x));
    // Between this account and its own deposits, or in and out again on the same day: nothing left the account.
    const inside = new Set(a.current.filter(x => !isInterest(x) && isDeposit(x)));
    for (const x of a.current) if (!inside.has(x) && !undone.has(x)) { const y = a.current.find(q => q !== x && !inside.has(q) && !undone.has(q) && q.t === x.t && norm(q.desc) === norm(x.desc) && Math.abs(q.amount + x.amount) < 0.005); if (y) inside.add(x).add(y); }
    a.outside = a.current.filter(x => !inside.has(x) && !undone.has(x) && !isInterest(x));
    // No deposits table in the file: what went in and has not come back. The table, when there is one, is exact.
    a.exact = a.deposits.length > 0 || !inside.size;
    a.depositOn = a.deposits.length ? t => heldOn(a.deposits, t) : t => Math.max(0, -sum([...inside].filter(x => x.t <= t).map(x => x.amount)));
    a.on = t => heldOn(a.current, t) + a.depositOn(t);
    a.end = order.at(-1).t;
    a.rate = yearly(a);
    return a;
  });

  // Conversions: money leaves one account and arrives in the other within a few days, at a believable rate.
  const rates = {}, pairs = new Map(), taken = new Set();
  for (const [cur, list] of Object.entries(mine)) rates[cur] = list.map(r => ({ t: r.t, rate: r.value, mine: true }));
  const found = [];
  for (const a of accounts) for (const x of a.outside) for (const y of main) {
    if (Math.sign(x.amount) === Math.sign(y.amount) || Math.abs(y.t - x.t) > 5 * DAY) continue;
    const rate = Math.abs(y.amount / x.amount), known = rateOn(rates[a.currency], x.t), range = known ? [known * 0.93, known * 1.07] : PLAUSIBLE[`${a.currency}>${home}`];
    if (!range || rate < range[0] || rate > range[1]) continue;
    const named = isExchange(y) || (isExchange(x) && isTransfer(y));
    if (!named && !(isTransfer(x) && isTransfer(y) && Math.abs(x.amount) >= 500)) continue;
    found.push({ a, x, y, rate, named, gap: Math.abs(y.t - x.t) });
  }
  // Typical rate first, so a chance pair does not win over a real one.
  const sorted = found.map(f => f.rate).sort((p, q) => p - q), typical = sorted[sorted.length >> 1];
  found.sort((p, q) => q.named - p.named || p.gap - q.gap || Math.abs(p.rate - typical) - Math.abs(q.rate - typical));
  for (const f of found) {
    if (taken.has(f.x) || pairs.has(f.y)) continue;
    taken.add(f.x); pairs.set(f.y, f.x);
    (rates[f.a.currency] ??= []).push({ t: f.x.t, rate: f.rate, mine: false });
  }
  for (const list of Object.values(rates)) list.sort((p, q) => p.t - q.t);

  const joining = [];
  for (const a of accounts) {
    if (!rates[a.currency]?.length) continue;
    for (const x of [...a.outside, ...a.interest]) {
      const rate = rateOn(rates[a.currency], x.t), amount = Math.round(x.amount * rate * 100) / 100;
      // `moved` keeps the bank's own amount in the key your choices are saved under, so a better rate does not lose them.
      if (amount) joining.push({ ...x, amount, balance: null, moved: x.amount, fx: { currency: a.currency, amount: x.amount, rate, account: a.id, paired: taken.has(x) } });
    }
  }
  return { accounts, rates, pairs, joining };
}

/** Yearly return on the deposits: interest paid, over the money and days it was earned on. In the account's currency. */
function yearly({ deposits, interest }) {
  const paid = interest.filter(x => x.place === 'deposit'), last = paid.at(-1)?.t, earned = sum(paid.map(x => x.amount));
  if (!deposits.length || !paid.length || Math.abs(earned) < 0.5) return null;
  const until = Math.max(...paid.map(x => x.t)), days = [...groupBy(deposits, x => x.t).values()];
  let worked = 0;
  days.forEach((rows, i) => { const next = Math.min(until, days[i + 1]?.[0].t ?? until); worked += rows.at(-1).balance * Math.max(0, next - rows[0].t) / DAY; });
  return worked > 0 && last - deposits[0].t >= 28 * DAY ? { year: earned / worked * 365, earned, money: worked } : null;
}

/** After categorizing: conversions, and transfers that do not say where to, are your own money moving. */
export function ownMoves(tx, categories) {
  const put = (x, why, conf) => Object.assign(x, { cat: 'own', group: categories.own.group, conf, why });
  for (const x of tx) {
    if (x.conf === 'set') continue;
    if (x.conversion || x.fx?.paired) put(x, 'changed from one currency to the other between your accounts', 'sure');
    else if (x.fx && x.nameless && ['people', 'received', 'other', 'otherIncome'].includes(x.cat)) put(x, `a transfer ${x.out ? 'from' : 'to'} your ${x.fx.currency} account that does not say ${x.out ? 'where to' : 'where from'}`, 'guess');
  }
}
