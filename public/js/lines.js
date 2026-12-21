// What you say about the lines of an investment report: what a line is, and which holding it belongs to.
import { latinIn } from './portfolio.js';

export const LINE_KINDS = ['buy', 'sell', 'dividend', 'withheld', 'tax', 'interest', 'charged', 'deposit', 'withdraw', 'other'];
export const NO_HOLDING = '-';
const MONEY = new Set(['dividend', 'withheld', 'interest', 'charged', 'tax', 'deposit', 'withdraw']);

/**
 * The names a choice is saved under: this one line, every line like it (the same words, number and direction), and
 * everything one payer paid, so that the holding of a dividend is also that of the tax on it.
 */
export const keysOf = m => ({ one: ['one', m.settled, m.date, m.no, m.type, m.name, m.quantity, m.price].join('|'), like: ['like', m.no, m.type, m.name, m.quantity < 0 ? '-' : '+'].join('|'), payer: ['payer', latinIn(m.name).join(' ') || m.name].join('|') });

/**
 * A line with your choices on it. The choice for one line wins. was is the line as it was read; placed and sorted say that you
 * chose its holding and its kind. */
export function settled(m, choices = {}) {
  const { one, like, payer } = keysOf(m), own = { ...choices[like], ...choices[one] }, paid = ['dividend', 'withheld'].includes(own.kind ?? m.kind), say = { ...(paid && choices[payer]?.of ? { of: choices[payer].of } : {}), ...own };
  if (!say.kind && !say.of) return m;
  const kind = say.kind ?? m.kind, size = Math.abs(m.quantity);
  // A sale takes shares away, and tax takes money, whatever sign was printed.
  const quantity = !say.kind || say.kind === m.kind ? m.quantity : ['sell', 'withheld', 'withdraw'].includes(kind) ? -size : ['buy', 'dividend', 'deposit'].includes(kind) ? size : m.quantity;
  return { ...m, kind, quantity, no: say.of && say.of !== NO_HOLDING ? say.of : m.no, placed: Boolean(say.of), sorted: Boolean(say.kind), was: m };
}

/** Whether a line is not understood: of no known kind, or a dividend of no holding. whose is payersOf(reports). */
export const isOpen = (m, whose) => (m.kind === 'other' && !m.sorted) || (['dividend', 'withheld'].includes(m.kind) && !m.placed && !whose(m).id);

/** The money of a line: {v, currency}, or null. Dividends, interest and some taxes are written as a quantity of money. */
export const moneyOf = m => (m.leg ? { v: m.leg.amount, currency: m.leg.currency } : MONEY.has(m.kind) && !(m.kind === 'tax' && m.amount) ? { v: m.kind === 'withdraw' ? -Math.abs(m.quantity) : m.quantity, currency: m.currency ?? undefined } : m.amount ? { v: m.amount, currency: 'ILS' } : null);
export const isMoney = m => MONEY.has(m.kind);
