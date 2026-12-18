// A newer download of a file already added: the same account or card, a period that covers the old one,
// and mostly the same rows. What changed in between is worth showing: a pending card charge can vanish,
// or come back with another amount or date.
import { norm } from './text.js';

const DAY = 864e5;
// The running balance is left out: one late row changes every balance after it.
const key = x => [x.t, x.amount, norm(x.desc), x.ref ?? '', x.card ?? '', x.charge?.from ?? '', norm(x.details)].join('|');

/** What a sheet is about. s: {layout, result}. */
function about(s) {
  const tx = s.result.tx, ts = tx.map(x => x.t);
  return {
    kind: s.result.kind, currency: s.layout.currency ?? s.result.currency ?? null, account: s.result.account ?? null,
    cards: new Set(tx.map(x => x.card).filter(Boolean)), months: new Set(tx.map(x => x.charge?.from).filter(v => v !== undefined && v !== null)),
    from: Math.min(...ts), to: Math.max(...ts),
  };
}
const within = (a, b) => [...a].every(v => b.has(v));

/**
 * Is `next` a newer download of `old`? Returns null, or what changed:
 * {added, gone, changed: [{before, after}], same}. Rows are the extracted rows of each sheet.
 */
export function newerCopy(old, next) {
  if (!old.result?.tx.length || !next.result?.tx.length) return null;
  const a = about(old), b = about(next);
  if (a.kind !== b.kind || (a.currency && b.currency && a.currency !== b.currency) || (a.account && b.account && a.account !== b.account)) return null;
  // A card statement covers its own card and its own charge month; a bank file, its own dates.
  if (!within(a.cards, b.cards) || !within(a.months, b.months) || (a.months.size === 0) !== (b.months.size === 0)) return null;
  if (b.from > a.from || b.to < a.to) return null;
  const left = new Map();
  for (const x of next.result.tx) { const k = key(x); (left.get(k) || left.set(k, []).get(k)).push(x); }
  const gone = [];
  let same = 0;
  for (const x of old.result.tx) { const twin = left.get(key(x))?.pop(); if (twin) same++; else gone.push(x); }
  if (same < Math.max(1, old.result.tx.length / 2)) return null;
  let added = [...left.values()].flat();
  // A row that came back changed: same payee and card, a few days apart at most.
  const changed = [];
  for (const before of [...gone]) {
    const after = added.find(y => norm(y.desc) === norm(before.desc) && (y.card ?? '') === (before.card ?? '') && Math.abs(y.t - before.t) <= 10 * DAY);
    if (!after) continue;
    changed.push({ before, after });
    gone.splice(gone.indexOf(before), 1);
    added = added.filter(y => y !== after);
  }
  return { added, gone, changed, same };
}

/** The same rows exactly, only downloaded again. */
export const unchanged = d => !d.added.length && !d.gone.length && !d.changed.length;
