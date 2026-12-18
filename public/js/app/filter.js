// Which transactions count, for the current filters.
import { DAY, buckets, sum } from '../analyze.js';
import { CATEGORIES } from '../lexicon.js';
import { norm } from '../text.js';
import { render } from './frame.js';
import { S } from './state.js';

export function range() {
  const { period, from, to } = S.f, e = new Date(S.end);
  if (period === 'custom') return [from ?? S.start, to ?? S.end].sort((a, b) => a - b);
  if (period === 'all') return [S.start, S.end];
  if (period.startsWith('y')) return [Date.UTC(+period.slice(1), 0, 1), Date.UTC(+period.slice(1), 11, 31)];
  return [Date.UTC(e.getUTCFullYear(), e.getUTCMonth() - period + 1, 1), S.end];
}

export function matches(x, f = S.f) {
  return (!f.cats || f.cats.has(x.cat)) && (!f.payee || x.payeeId === f.payee)
    && (f.min === '' || x.abs >= +f.min) && (f.max === '' || x.abs <= +f.max)
    && (!f.q || norm(f.q).split(' ').every(w => x.hay.includes(w)));
}
export const alreadyListed = x => Boolean(x.listed); // a card bill whose statement lists the purchases
/** Filtering to nothing but savings means the person wants to see them. Explained card bills stay out: their purchases count. */
export const lookingAt = (cats = S.f.cats) => cats && [...cats].every(c => c === 'cards' || CATEGORIES[c].notSpending);
export const counted = (x, cats) => x.out && (S.f.cards || !alreadyListed(x)) && (S.f.savings || !CATEGORIES[x.cat].notSpending || lookingAt(cats));
export const spending = x => counted(x, S.f.cats);
/** Income leaves out money that was yours already: savings coming back, loans, transfers between your accounts. */
export const earned = (x, cats) => !x.out && (S.f.returned || !CATEGORIES[x.cat].notSpending || lookingAt(cats));
export const earning = x => earned(x, S.f.cats);
/** The Cards and Recurring tabs are about spending whatever the switch says, the Income tab about income. */
export const side = () => (['cards', 'recurring'].includes(S.tab) ? 'out' : S.tab === 'income' ? 'in' : S.dir);
/** Spending or income, for the whole dashboard. Categories differ between the two, so that filter starts over. */
export function turn(dir, all = dir === 'out') { S.dir = dir; S.txAll = all; S.picked.clear(); S.hidden.clear(); setFilter({ cats: null }); }

/** Calendar months covered, with part-months as fractions. Never below one, so a few days are not blown up. */
const monthsBetween = (a, b) => Math.max(1, sum(buckets('month', a, b).map(m => (Math.min(b, m.end) - Math.max(a, m.key) + DAY) / (m.end - m.key + DAY))));

export function slice() {
  const [from, to] = range();
  const all = S.tx.filter(x => matches(x)), now = all.filter(x => x.t >= from && x.t <= to);
  const a = Math.max(from, S.start), b = Math.min(to, S.end);
  return { all, now, from: a, to: b, months: monthsBetween(a, b), spend: now.filter(spending), income: now.filter(earning) };
}

export function setFilter(patch) {
  const p = { ...patch };
  if (p.cats) p.cats = new Set(p.cats);
  if (!p.period && (p.from || p.to)) p.period = 'custom';
  // Leaving a month you clicked into also leaves its weekly view.
  if (p.period && p.period !== 'custom' && S.zoomedFrom) { S.scale = S.zoomedFrom; S.zoomedFrom = null; }
  Object.assign(S.f, p);
  S.limit = 100;
  render();
}

export const matchesRecurring = r => r.payee.tx.some(x => matches(x));
