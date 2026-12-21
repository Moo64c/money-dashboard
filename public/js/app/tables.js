// The dashboard's numbers as plain tables, for the Excel file and for the parts of the PDF that are tables. One source,
// so the two cannot disagree. A table: {title, note, columns: [{name, type, currency, sum, wide, digits}], rows}; see
// xlsx-write.js for the types. wide: too much for a page, so only Excel gets it.
import { isMoney, moneyOf } from '../lines.js';
import { KINDS, whole } from '../accounts.js';
import { buckets, day, groupBy, markPartial, partLabel, pivot, sum } from '../analyze.js';
import { CATEGORIES, GROUPS, METHODS } from '../lexicon.js';
import { dividends, movers, resultOf, worths } from '../portfolio.js';
import { SECTORS } from '../sectors.js';
import { alreadyListed, earning, matchesRecurring, spending } from './filter.js';
import { idOfRow as idOf, worth } from './reports.js';
import { S } from './state.js';
import { picture } from './views/accounts.js';
import { KIND, aboutRow, partsBy, returnOver } from './views/investments.js';

const text = (name, more) => ({ name, type: 'text', ...more }), date = (name, more) => ({ name, type: 'date', ...more }), int = (name, more) => ({ name, type: 'int', ...more }), num = (name, more) => ({ name, type: 'num', ...more }), pct = (name, more) => ({ name, type: 'pct', ...more });
const cash = (name, more) => ({ name, type: 'money', currency: S.currency, ...more }), ils = (name, more) => ({ name, type: 'money', currency: 'ILS', ...more });
const TOTAL = { sum: true };
const added = list => sum(list.map(x => x.abs));

/* ---------- spending and income, in the current filters ---------- */

export function monthTable(v) {
  const bs = markPartial(buckets('month', v.from, v.to), v.from, v.to, 'month'), groups = [...groupBy(v.spend, x => x.group)].sort((a, b) => added(b[1]) - added(a[1])).map(g => g[0]);
  const by = pivot(v.spend, 'month', bs, x => x.group), got = pivot(v.income, 'month', bs, () => 'i').get('i') ?? [];
  return { title: 'Month by month', columns: [text('Month'), ...groups.map(g => cash(GROUPS[g].name, TOTAL)), cash('Spent', TOTAL), cash('Income', TOTAL), cash('Left', TOTAL)],
    rows: bs.map((b, i) => { const each = groups.map(g => by.get(g)?.[i] || 0), spent = sum(each); return [partLabel(b), ...each, spent, got[i] || 0, (got[i] || 0) - spent]; }) };
}
export function categoryTable(v, list, title) {
  const all = added(list);
  return { title, columns: [text('Category'), text('Group'), int('Payments', TOTAL), cash('A month'), pct('Share'), cash('Total', TOTAL)],
    rows: [...groupBy(list, x => x.cat)].map(([id, r]) => [CATEGORIES[id].name, GROUPS[CATEGORIES[id].group].name, r.length, added(r) / v.months, all ? added(r) / all : null, added(r)]).sort((a, b) => b[5] - a[5]) };
}
export const payeeTable = v => ({ title: 'Payees', columns: [text('Payee'), text('Category'), int('Payments', TOTAL), cash('Spent', TOTAL), cash('Received', TOTAL), date('Last')],
  rows: [...groupBy([...v.spend, ...v.income], x => x.payeeId).values()].map(r => [r[0].payee.name, CATEGORIES[r[0].cat].name, r.length, added(r.filter(x => x.out)), added(r.filter(x => !x.out)), Math.max(...r.map(x => x.t))]).sort((a, b) => b[3] + b[4] - a[3] - a[4]) });
export const activeRecurring = () => S.recurring.filter(r => r.active && matchesRecurring(r) && spending({ out: true, cat: r.cat, t: r.last }));
export const recurringTable = () => ({ title: 'Recurring payments', note: 'Still active at the end of the period.', columns: [text('Payee'), text('Category'), text('How often'), date('Last paid'), cash('A month', TOTAL)], rows: activeRecurring().map(r => [r.payee.name, CATEGORIES[r.cat].name, r.cadence, r.last, r.perMonth]) });

const bankNo = b => (b.no ? `Bank account ${b.no}` : 'Bank account');
const placeOf = x => (x.isCard ? S.cardNames.get(x.account) ?? 'Card' : x.fx ? `${x.fx.currency} account` : 'Bank account');
export const ledgerTable = v => ({ title: 'Transactions', note: 'Card purchases are listed one by one. A card bill whose purchases are listed is marked so, and not counted again.',
  columns: [date('Date'), text('Payee'), text('Description'), text('Category'), text('Group'), text('Paid with'), text('Account'), cash('Spent', TOTAL), cash('Income', TOTAL), cash('Moved, not counted'), text('Why not counted')],
  rows: [...v.now].sort((a, b) => a.t - b.t || a.id - b.id).map(x => { const out = spending(x), got = earning(x); return [x.bought ?? x.t, x.payee.name, [x.desc, x.details, x.memo].filter(Boolean).join(' · '), CATEGORIES[x.cat].name, GROUPS[CATEGORIES[x.cat].group].name, x.isCard ? 'Card' : METHODS[x.method]?.name ?? '', placeOf(x), out ? x.abs : null, got ? x.abs : null, out || got ? null : x.amount, out || got ? '' : alreadyListed(x) ? 'card bill, its purchases are listed' : 'your own money moving']; }) });

/* ---------- accounts ---------- */

export function accountTable() {
  const p = picture(), home = S.currency, rows = [];
  for (const b of p.banks) rows.push([b.name, 'Bank account', b.value, null, '', b.t, 'running balance', null]);
  for (const q of p.abroad) { rows.push([q.name, 'Bank account', q.cashHome, { v: q.cash, currency: q.a.currency }, q.a.currency, p.end, q.rate === null ? 'no exchange rate, not in the total' : 'running balance', null]); if (q.a.deposits.length || q.deposits) rows.push([`${q.name}, deposits`, 'Deposit', q.depositsHome, { v: q.deposits, currency: q.a.currency }, q.a.currency, p.end, '', q.a.rate?.year ?? null]); }
  for (const q of p.places) { const owed = KINDS[q.kind].owed; rows.push([q.name, KINDS[q.kind].name, q.value === null ? null : owed ? -q.value : q.value, q.a.currency ? { v: owed ? -q.native : q.native, currency: q.a.currency } : null, q.a.currency ?? '', p.end, q.value === null ? 'value not known' : q.sure ? 'from a balance you entered' : q.least ? 'at least, from the transfers' : 'estimate, from the transfers', q.a.rate?.year ?? null]); }
  if (p.cards) rows.push(['Cards, not charged yet', 'Owed', -p.cards, null, '', p.end, '', null]);
  return { title: 'Where the money is', note: `On ${day(p.end)}${home ? `, in ${home}` : ''}.`, columns: [text('Account'), text('Kind'), cash('Value', TOTAL), { name: 'In its own currency', type: 'money' }, text('Currency', { wide: true }), date('On', { wide: true }), text('How it is known'), pct('Gained a year')], rows };
}
const STATE = { matched: 'matches its bill', near: 'differs from its bill', missing: 'no bill found', upcoming: 'not charged yet', skipped: 'not paid from this account', credit: 'nothing to pay', alone: 'no bank file', before: 'before the bank file' };
export const statementTable = v => ({ title: 'Card statements', columns: [text('Card'), date('Charged'), int('Payments', TOTAL), cash('Statement', TOTAL), cash('Charged by the bank'), text('State')],
  rows: S.statements.filter(s => s.when >= v.from && s.when <= v.to || s.rows.some(x => x.t >= v.from && x.t <= v.to)).map(s => [s.name, s.when, s.rows.length, s.total, s.shared ? null : s.billed, s.shared ? 'in one bill with another card' : STATE[s.state] ?? s.state]) });

/** A sheet for every bank account, card, savings place and account in another currency: [{name, table}]. Only the period counts, not the other filters. */
export function accountSheets(v) {
  const inside = x => x.t >= v.from && x.t <= v.to, about = x => [x.desc, x.details, x.memo].filter(Boolean).join(' · '), note = `${day(v.from)} to ${day(v.to)}`, out = [];
  const add = (name, columns, rows) => { if (rows.length) out.push({ name, table: { title: name, note, columns, rows } }); };
  const moved = x => (x.out ? -1 : 1) * (x.billed ?? whole(x));
  for (const b of S.banks) add(bankNo(b), [date('Date'), text('Payee'), text('Description'), text('Category'), cash('Out', TOTAL), cash('In', TOTAL), cash('Balance')], b.rows.filter(x => inside(x) && !x.rest).map(x => { const n = moved(x); return [x.t, x.payee.name, about(x), CATEGORIES[x.cat].name, n < 0 ? -n : null, n > 0 ? n : null, x.balance]; }));
  for (const a of S.foreign) {
    const m = (name, more) => ({ name, type: 'money', currency: a.currency, ...more });
    add(`${a.currency} account${a.no ? ` ${a.no}` : ''}`, [date('Date'), text('Where'), text('Description'), m('Amount', TOTAL), m('Balance')], [...a.current.map(x => [x, 'Account']), ...a.deposits.map(x => [x, 'Deposits'])].filter(q => inside(q[0])).sort((p, q) => p[0].t - q[0].t).map(([x, where]) => [x.t, where, about(x), x.amount, x.balance]));
  }
  for (const [no, rows] of groupBy(S.tx.filter(x => x.isCard && inside(x)), x => x.account)) add(S.cardNames.get(no) ?? `Card ${no}`, [date('Bought'), date('Charged'), text('Payee'), text('Description'), text('Category'), text('Instalment'), cash('Amount', TOTAL)], [...rows].sort((a, b) => (a.bought ?? a.t) - (b.bought ?? b.t)).map(x => [x.bought ?? x.t, x.charge?.to ?? null, x.payee.name, about(x), CATEGORIES[x.cat].name, x.part ?? '', -x.amount]));
  for (const a of S.accounts) {
    const m = (name, more) => ({ name, type: 'money', currency: a.currency ?? S.currency, ...more }), gain = x => x.gained || (x.cat === 'returns' ? x.abs : 0);
    add(a.currency ? `${a.name} (${a.currency})` : a.name, [date('Date'), text('Description'), text('Category'), m('Put in', TOTAL), m('Came back', TOTAL), m('Of it, gain', TOTAL)], a.rows.filter(inside).map(x => [x.t, about(x), CATEGORIES[x.cat].name, x.out ? whole(x) : null, x.out ? null : whole(x), gain(x) || null]));
  }
  return out;
}

/* ---------- one investment account; q is withLive() of investments() ---------- */

const when = (q, t) => (q.live && t === q.now.t ? `now, ${day(t)}` : day(t));
export function holdingTable(q) {
  const { from, reports } = returnOver(q), moved = new Map((reports.length > 1 ? movers(reports, q.moves) : []).map(r => [r.id, r])), total = worth(q.now), since = day(from.result.t), TYPES = { stock: 'Stock', fund: 'Fund' };
  return { title: 'Holdings', note: q.live ? `At Yahoo Finance prices, ${when(q, q.now.t)}, with the quantities in the report of ${day(q.list.at(-1).result.t)}.` : `From the report of ${day(q.now.t)}.`,
    columns: [text('Holding'), text('Sector'), text('Type', { wide: true }), num('Quantity'), { name: 'Price', type: 'money', digits: 2 }, ils('Worth', TOTAL), pct('Share'), ...(moved.size ? [pct(`Price since ${since}`), ils(`Gain since ${since}`, TOTAL)] : [])],
    rows: [...q.now.rows].sort((a, b) => b.value - a.value).map(r => { const m = r.due || r.cash ? null : moved.get(idOf(r)), a = r.cash || r.due ? null : aboutRow(r); return [r.due ? `${r.name}, on the way` : r.name || r.no, r.cash ? 'Cash' : r.due ? '' : SECTORS[a.sector] ?? 'Not sorted', TYPES[a?.type] ?? '', r.due ? null : r.quantity, r.price && !r.cash && !r.due ? { v: r.price / 100, currency: r.currency ?? undefined } : null, r.value, r.value / total, ...(moved.size ? [m?.price ?? null, m?.gain ?? null] : [])]; }) };
}
export function madeTable(q, way, title) {
  const total = worth(q.now);
  return { title, columns: [text(title.replace('By ', '').replace(/^./, c => c.toUpperCase())), pct('Share'), ils('Worth', TOTAL)], rows: partsBy(q, way, true).map(p => [p.name, p.total / total, p.total]) };
}
export function returnTable(q) {
  const { from, reports, of } = returnOver(q);
  if (reports.length < 2) return null;
  const line = (name, r) => [name, r.price, r.fx, r.gross, 0 - r.kept, 0 - r.tax, 0 - r.inflation, resultOf(r, { tax: false }).total, resultOf(r, {}).total, resultOf(r, { real: true }).total, resultOf(r, {}).share];
  const rows = movers(reports, q.moves).map(m => ({ m, r: of(m.id) })).filter(x => x.r.known.length).map(({ m, r }) => line(m.gone ? `${m.name} (sold)` : m.name, r)).sort((a, b) => b[8] - a[8]), together = of(null), lost = together.lost;
  // Not a sum: losses lower the tax on the gains of others.
  if (rows.length) rows.push(line('All holdings together', together).map((v, i) => ({ v, bold: true, type: i === 0 ? 'text' : i === 10 ? 'pct' : 'money' })));
  return { title: 'Total return', note: `${day(from.result.t)} to ${when(q, q.now.t)}, in shekels. Tax on the gain is an estimate, 25% of it. Each holding is worked out alone; in the last row losses are set against gains.${lost.length ? ` Not here, because a change in quantity is not explained: ${lost.map(m => m.name).join(', ')}.` : ''}`,
    columns: [text('Holding'), ils('Price'), ils('Exchange rate'), ils('Dividends'), ils('Tax kept from dividends'), ils('Tax on the gain'), ils('Inflation'), ils('Before tax'), ils('After tax'), ils('After tax and inflation'), pct('Return after tax')], rows };
}
export const overTimeTable = q => ({ title: 'Worth over time', note: 'You put in: from your main account, less what went back to it. The rest is dividends, interest, fees and tax.', columns: [text('Report'), ils('Worth'), ils('Change'), ils('You put in'), ils('Made by holdings'), ils('The rest')], rows: worths(q.all.map(x => x.result), q.moves, worth).map(s => [when(q, s.t), s.worth, s.change, s.put, s.made, s.made === null ? null : s.change - s.put - s.made]) });
export function dividendTables(q) {
  const d = dividends(q.list.map(x => x.result), q.moves), two = { sum: true, digits: 2 };
  return d && { d, months: { title: 'Dividends by month', note: 'In shekels, at the rate of each day.', columns: [text('Month'), ils('Dividends', two), ils('Tax kept', two), ils('After tax', two)], rows: d.columns.map((c, i) => [c.label, d.gross[i], d.tax[i], d.gross[i] - d.tax[i]]) },
    payers: { title: 'Who paid', columns: [text('Security'), int('Times', TOTAL), ils('Dividends', two), ils('Tax kept', two), ils('After tax', two)], rows: d.payers.map(p => [p.name, p.times, p.gross, p.tax, p.gross - p.tax]) } };
}
export const tradeTable = q => ({ title: 'Investment transactions', columns: [date('Date'), text('What'), text('Security'), num('Quantity'), { name: 'Price', type: 'money', digits: 2 }, { name: 'Money', type: 'money', digits: 2 }],
  rows: [...q.moves].reverse().map(m => { const cash = isMoney(m); return [m.date, KIND[m.kind] ?? (m.type || 'Not recognised'), m.name || m.no, cash ? null : m.quantity, cash || !m.price || m.kind === 'tax' ? null : { v: m.price / 100, currency: m.leg?.currency }, moneyOf(m)]; }) });
