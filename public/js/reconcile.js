// Do the totals agree? Income less spending, as every tab counts them, has to show up somewhere: in the bank's own
// balance, in savings, or as card purchases not charged yet. What is left after that is a mistake in the data.
import { DAY, groupBy, sum } from './analyze.js';
import { CATEGORIES } from './lexicon.js';

/** Spending and income by the default rules, whatever the filters and "Count it" links say. */
export const isSpent = x => x.out && !x.listed && !CATEGORIES[x.cat].notSpending;
export const isEarned = x => !x.out && !CATEGORIES[x.cat].notSpending;
const real = x => !x.rest; // the unlisted part of a card bill is the same bank row as the bill
const wholeOf = x => x.moved ?? x.amount;

/** One bank account between two days: its balance before and after by the bank, and the days its rows stop adding up. */
function bankOver(rows, from, to) {
  const now = rows.filter(x => real(x) && x.t >= from && x.t <= to), first = now.findIndex(x => Number.isFinite(x.balance));
  if (first < 0) return null;
  const open = now[first].balance - sum(now.slice(0, first + 1).map(wholeOf)), gaps = [];
  let run = open, off = 0, close = open;
  for (const day of groupBy(now, x => x.t).values()) { // within a day the order can be wrong without anything missing
    run += sum(day.map(wholeOf));
    const last = day.findLast(x => Number.isFinite(x.balance));
    if (!last) continue;
    close = last.balance;
    // Any balance of the day that fits is good enough: the last row of the day is not always the last one listed.
    if (day.some(x => Number.isFinite(x.balance) && Math.abs(x.balance - run - off) < 0.05)) { close = run + off; continue; }
    const jump = close - run - off;
    gaps.push({ t: last.t, amount: jump }); off += jump;
  }
  return { open, close, off, gaps };
}

/**
 * tx: every row; banks: [{rows}] oldest first; accounts: from findAccounts; statements: card statements.
 * Returns null when no bank file has a running balance, else {from, to, income, spent, kept, bank, aside, cards,
 * doubled, off, gaps, stray}: kept = bank + aside + abroad - cards - doubled - off, to the cent.
 */
export function reconcile({ tx, banks, accounts, statements, from, to }) {
  const dated = banks.flatMap(b => b.rows).filter(x => Number.isFinite(x.balance));
  if (!dated.length) return null;
  const a = Math.max(from, dated.reduce((m, x) => Math.min(m, x.t), Infinity)), b = Math.min(to, dated.reduce((m, x) => Math.max(m, x.t), 0));
  const now = tx.filter(x => x.t >= a && x.t <= b), total = f => sum(now.filter(f).map(x => x.abs));
  const over = banks.map(q => bankOver(q.rows, a, b)).filter(Boolean);
  if (!over.length) return null;
  const income = total(isEarned), spent = total(isSpent), moves = x => CATEGORIES[x.cat].notSpending && !x.listed && !x.fx;
  const aside = total(x => x.out && moves(x)) - total(x => !x.out && moves(x)), bank = sum(over.map(q => q.close - q.open)), off = sum(over.map(q => q.off));
  const lost = new Set(statements.filter(s => s.state === 'missing').flatMap(s => s.rows)), doubled = -sum(now.filter(x => lost.has(x) && !moves(x)).map(x => x.amount));
  // Earned in and paid from an account in another currency: part of the totals, but never in this bank account.
  const abroad = sum(now.filter(x => x.fx && (isSpent(x) || isEarned(x))).map(x => x.amount));
  const kept = income - spent, cards = bank - off + aside + abroad - kept - doubled;
  const placed = new Set(accounts.flatMap(q => q.rows)), stray = now.filter(x => !x.isCard && !x.gainOf && !x.conversion && moves(x) && !placed.has(x));
  return { from: a, to: b, days: (b - a) / DAY + 1, income, spent, kept, bank, aside, abroad, cards, doubled, off, gaps: over.flatMap(q => q.gaps).sort((p, q) => Math.abs(q.amount) - Math.abs(p.amount)), stray };
}
