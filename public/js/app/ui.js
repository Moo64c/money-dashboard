// Building blocks the views share.
import { groupBy, partLabel, pivot, sum } from '../analyze.js';
import { bdi, h } from '../dom.js';
import { CATEGORIES, GROUPS, METHODS, slotOf } from '../lexicon.js';
import { setFilter } from './filter.js';
import { renderView } from './frame.js';
import { S, money } from './state.js';

/* ---------- colours: a slot belongs to a thing, not to its rank ---------- */

/** Nine and up are the same eight, paler, and from seventeen paler still: only pies go that far, and there every part is also named beside it. */
export const slot = n => (n > 8 ? `color-mix(in srgb, var(--s${(n - 1) % 8 + 1}) ${n > 16 ? 32 : 58}%, var(--surface))` : `var(--s${n})`);
/** How many parts a pie shows by name: seven at least, then as many as it takes to leave a twentieth, 24 at most. totals: biggest first. */
export function enough(totals) {
  let left = sum(totals), n = 0;
  const whole = left;
  while (n < totals.length && n < 24 && (n < 7 || left > whole * 0.05)) left -= totals[n++];
  return n;
}
export const groupColor = cat => slot(slotOf(cat));

/** Everything spending or income can be divided by. */
export const SPLITS = {
  group: { name: 'Group', of: x => CATEGORIES[x.cat].group, title: id => GROUPS[id].name },
  category: { name: 'Category', of: x => x.cat, title: id => CATEGORIES[id].name },
  payee: { name: 'Payee', of: x => x.payeeId, title: id => S.payees.get(id)?.name ?? id },
  method: { name: 'Payment type', of: x => x.method, title: id => METHODS[id].name },
  card: { name: 'Card or account', of: x => (x.isCard ? x.account : '~bank'), title: id => S.cardNames.get(id) ?? 'Bank account' },
  regular: { name: 'Repeating or not', of: x => (S.repeats.has(x.payeeId) ? 'yes' : 'no'), title: id => (id === 'yes' ? 'Repeating payments' : 'Everything else') },
  none: { name: 'Nothing', of: () => 'all', title: () => 'Total' },
};

/** wide: for a pie, which has room for more parts than columns do. */
export function seriesFrom(list, split, scale, bs, wide = false) {
  const { of: idOf, title: nameOf } = SPLITS[split];
  const totals = [...groupBy(list, idOf)].map(([id, r]) => [id, sum(r.map(x => x.abs))]).sort((a, b) => b[1] - a[1]);
  if (split === 'group') {
    const m = pivot(list, scale, bs, idOf);
    return totals.map(([id, t]) => ({ id, name: nameOf(id), slot: GROUPS[id].slot || 9, color: slot(GROUPS[id].slot), values: m.get(id) || [], total: t })).sort((a, b) => a.slot - b.slot);
  }
  const known = wide ? S.slots[`${split}|pie`] ||= new Map(S.slots[split]) : S.slots[split] ||= new Map();
  const isGray = id => split === 'category' && id === 'other';
  const named = totals.filter(t => !isGray(t[0])), top = named.slice(0, wide ? enough(named.map(t => t[1])) : 7).map(t => t[0]);
  if (split === 'category') for (const id of top) if (CATEGORIES[id].slot) known.set(id, CATEGORIES[id].slot);
  const used = new Set();
  for (const id of top) if (known.has(id)) used.has(known.get(id)) ? known.delete(id) : used.add(known.get(id));
  for (const id of top) if (!known.has(id)) { let n = 1; while (used.has(n)) n++; known.set(id, n); used.add(n); }
  const keep = new Set(top), m = pivot(list, scale, bs, x => (keep.has(idOf(x)) ? idOf(x) : '~rest'));
  const out = top.map(id => ({ id, name: nameOf(id), slot: known.get(id), color: slot(known.get(id)), values: m.get(id) || [], total: totals.find(t => t[0] === id)[1] })).sort((a, b) => a.slot - b.slot);
  if (m.has('~rest')) { const n = totals.length - top.length; out.push({ id: '~rest', name: n === 1 ? nameOf(totals.find(t => !keep.has(t[0]))[0]) : `${n} others`, slot: 99, color: slot(0), values: m.get('~rest'), total: sum(m.get('~rest')) }); }
  return out;
}

/* ---------- building blocks ---------- */

export const seg = (label, options, value, pick) => h('div', { class: 'seg', role: 'group', 'aria-label': label }, options.map(([v, name]) => h('button', { type: 'button', 'aria-pressed': String(v === value), onclick: () => { pick(v); renderView(); } }, name)));

/** A titled block whose chart always has a table twin. */
export function card(id, title, sub, { tools = [], chart, table } = {}) {
  const asTable = S.tables.has(id);
  return h('section', { class: 'card', 'aria-label': title },
    h('header', {}, h('div', {}, h('h2', {}, title), sub && h('p', {}, sub)),
      h('div', { class: 'tools' }, tools, table && h('button', { type: 'button', class: 'btn', 'aria-pressed': String(asTable), onclick: () => { asTable ? S.tables.delete(id) : S.tables.add(id); renderView(); } }, asTable ? 'Show chart' : 'Show table'))),
    asTable && table ? table() : chart());
}

export function matrixTable(first, columns, series, fmt = money) {
  const totals = columns.map((_, i) => sum(series.map(x => x.values[i] || 0)));
  return h('div', { class: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, first), series.map(x => h('th', { class: 'num' }, bdi(x.name))), series.length > 1 && h('th', { class: 'num' }, 'Total'))),
    h('tbody', {}, columns.map((c, i) => h('tr', { class: 'row' }, h('td', {}, partLabel(c)), series.map(x => h('td', { class: 'num' }, fmt(x.values[i] || 0))), series.length > 1 && h('td', { class: 'num' }, fmt(totals[i]))))),
    h('tfoot', {}, h('tr', {}, h('td', {}, 'Total'), series.map(x => h('td', { class: 'num' }, fmt(sum(x.values)))), series.length > 1 && h('td', { class: 'num' }, fmt(sum(totals)))))));
}

export const payeeLink = p => h('button', { type: 'button', class: 'link nm', title: p.name, onclick: () => setFilter({ payee: p.id }) }, bdi(p.name));
export const unsure = x => x.conf === 'none' || x.conf === 'guess';

export function sortable(kind, columns) {
  const [key, dir] = S.sort[kind];
  return h('thead', {}, h('tr', {}, columns.map(([id, name, num]) => h('th', { class: num ? 'num' : null, 'aria-sort': id === key ? (dir > 0 ? 'ascending' : 'descending') : null },
    id ? h('button', { type: 'button', onclick: () => { S.sort[kind] = [id, id === key ? -dir : num || id === 't' ? -1 : 1]; renderView(); } }, name) : name))));
}
export const sorted = (list, kind, get) => { const [k, d] = S.sort[kind]; return [...list].sort((a, b) => { const x = get(a, k), y = get(b, k); return d * (typeof x === 'string' ? x.localeCompare(y) : x - y); }); };
export const showMore = total => total > S.limit && h('button', { type: 'button', class: 'btn more', onclick: () => { S.limit += 200; renderView(); } }, `Show more (${(total - S.limit).toLocaleString('en')} left)`);

export const groupIds = g => { const known = new Set(S.tx.map(x => x.cat)); return Object.keys(CATEGORIES).filter(id => CATEGORIES[id].group === g && known.has(id)); };
/** What clicking one part of a chart filters to, or nothing when that kind of part is not a filter. */
export const goTo = split => { const to = { group: id => ({ cats: groupIds(id) }), category: id => ({ cats: [id] }), payee: id => ({ payee: id }) }[split]; return to && (id => { S.hidden.clear(); setFilter(to(id)); }); };

export const toggleSeries = id => { S.hidden.has(id) ? S.hidden.delete(id) : S.hidden.add(id); renderView(); };
