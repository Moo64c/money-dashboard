// The Accounts tab: what you have now and where it sits, how it moved, and your corrections.
import { KINDS, balanceOn, isMove, periodOf, valueOn, whole } from '../../accounts.js';
import { DAY, buckets, day, markPartial, sum } from '../../analyze.js';
import { heldOn, rateOn } from '../../foreign.js';
import { legend, plot } from '../../charts.js';
import { bdi, h, toast } from '../../dom.js';
import { txKey } from '../../enrich.js';
import { CATEGORIES } from '../../lexicon.js';
import { norm } from '../../text.js';
import { reconcile } from '../../reconcile.js';
import { changeAccounts } from '../choices.js';
import { renderView } from '../frame.js';
import { notice } from '../notices.js';
import { S, axis, count, iso, money } from '../state.js';
import { card, slot } from '../ui.js';
import { investmentLines } from './investments.js';

const KIND_SLOT = { bank: 3, treasury: 6, deposit: 1, savings: 4, securities: 2, pension: 5, own: 7, other: 0, loan: 8 };
const bankName = b => (S.banks.length > 1 || b.no ? `Bank account${b.no ? ` ${b.no}` : ''}` : 'Bank account');

/** What accounts in other currencies hold on a day, in the main currency. Null when one has no exchange rate. */
export const abroadOn = (t, list = S.foreign) => list.reduce((n, a) => { const r = rateOn(S.rates[a.currency], t); return n === null || (r === null && Math.abs(a.on(t)) > 0.005) ? null : n + a.on(t) * (r ?? 0); }, 0);
const fxName = a => `${a.currency} account${S.foreign.filter(b => b.currency === a.currency).length > 1 ? ` ${a.no}` : ''}`;

/** An account's name, with its currency when that is not the main one. */
const label = a => (a.currency ? `${a.name} (${a.currency})` : a.name);

/** Everything you have now, and what is owed: the bank's balance, each account's value, cards still to be charged. */
export function picture() {
  const end = Math.max(S.banks.reduce((m, b) => Math.max(m, b.balance?.t ?? 0), 0), ...S.foreign.map(a => a.end)) || S.end;
  // Money in the account is cash, its deposits are savings.
  const abroad = S.foreign.map(a => { const rate = rateOn(S.rates[a.currency], end), cash = heldOn(a.current, end), deposits = a.depositOn(end); return { a, name: fxName(a), rate, cash, deposits, cashHome: rate === null ? null : cash * rate, depositsHome: rate === null ? null : deposits * rate }; });
  const banks = S.banks.filter(b => b.balance).map(b => ({ id: b.id, name: bankName(b), kind: 'bank', value: b.balance.balance, t: b.balance.t, sure: true }));
  const places = S.accounts.map(a => ({ a, id: a.id, name: label(a), kind: a.kind, value: valueOn(a, end), native: valueOn(a, end, true), sure: a.balances.length > 0, least: !a.balances.length && KINDS[a.kind].grows && !a.opened }));
  const cards = sum(S.statements.filter(q => q.state === 'upcoming').map(q => q.total));
  const has = places.filter(p => !KINDS[p.kind].owed && p.value !== null), owes = places.filter(p => KINDS[p.kind].owed && p.value !== null);
  const cash = sum(banks.map(b => b.value)) + sum(abroad.map(q => q.cashHome ?? 0)), saved = sum(has.map(p => p.value)) + sum(abroad.map(q => q.depositsHome ?? 0)), owed = sum(owes.map(p => p.value)) + cards;
  return { end, banks, abroad, places, cards, cash, saved, owed, total: cash + saved - owed, unknown: places.filter(p => p.value === null) };
}

export function accountsView(v) {
  const p = picture();
  if (!p.banks.length && !S.accounts.length && !S.foreign.length) return [h('section', { class: 'card' }, h('p', {}, 'No bank balance or transfers to savings, investments, other accounts or loans were found.')), ...investmentLines()];
  const kpi = (label, value, sub, cls) => h('div', { class: `kpi ${cls || ''}` }, h('div', { class: 'muted' }, label), h('div', { class: 'v' }, value), h('div', { class: 'd' }, sub));
  const rated = p.abroad.filter(q => q.rate !== null);
  const placed = new Set(S.accounts.flatMap(a => a.rows.map(x => x.src)));
  const guesses = p.places.filter(q => q.value !== null && !q.sure).length;
  return [
    h('div', { class: 'kpis' },
      kpi('You have now', money(p.total), `on ${day(p.end)}${guesses ? `, ${count(guesses, 'account')} estimated` : ''}`, 'hero'),
      kpi('In the bank', money(p.cash), p.banks.length + rated.length > 1 ? `${p.banks.length + rated.length} accounts` : p.banks[0] ? `balance on ${day(p.banks[0].t)}` : 'no running balance in the files'),
      kpi('Savings & investments', money(p.saved), `${count(p.places.filter(q => !KINDS[q.kind].owed && q.value !== null).length + rated.filter(q => q.a.deposits.length).length, 'account')}`),
      kpi('Owed', money(p.owed), [p.cards && `${money(p.cards)} on cards, not charged yet`, p.places.some(q => KINDS[q.kind].owed && q.value !== null) && 'and loans'].filter(Boolean).join(' ') || 'nothing known'),
      kpi('Gained in this period', money(sum(S.accounts.map(a => periodOf(a, v.from, v.to).gain)) + sum(S.tx.filter(x => x.fx && x.cat === 'returns' && !x.gainOf && !placed.has(x) && x.t >= v.from && x.t <= v.to).map(x => x.amount))), 'interest and investment gains, counted as income')),
    ...p.abroad.filter(q => q.rate === null).map(q => h('div', { class: 'notice alert' }, `The ${q.name} is not in the totals: no conversion between your accounts was found to take an exchange rate from.`, h('button', { type: 'button', class: 'link', onclick: () => { S.open = `fx|${q.a.id}`; renderView(); document.querySelector('.fxrate input[type=number]')?.focus(); } }, 'Enter a rate'))),
    p.unknown.length > 0 && notice('accounts-unknown', {}, `Not counted in the total, because nothing says what is in ${p.unknown.length === 1 ? 'it' : 'them'}: ${p.unknown.map(q => q.name).join(', ')}. Click one and enter its balance on any date; the rest is built from the transfers.`),
    where(p, v),
    ...investmentLines(),
    h('div', { class: 'two' }, returns(v), agree(v)),
    overTime(v),
  ];
}

/** An account in another currency: one line for the account, one for its deposits, in its own money and in yours. */
function abroadRows(q, v, end) {
  const { a } = q, cur = a.currency, m = (n, d = 0) => money(n, d, cur), open = S.open === `fx|${a.id}`, inside = x => x.t >= v.from && x.t <= v.to;
  const put = -sum(a.current.filter(x => inside(x) && x.amount < 0 && !a.outside.includes(x) && !a.interest.includes(x)).map(x => x.amount)), back = sum(a.current.filter(x => inside(x) && x.amount > 0 && !a.outside.includes(x) && !a.interest.includes(x)).map(x => x.amount)), gain = sum(a.interest.filter(inside).map(x => x.amount));
  const now = (own, home) => h('td', { class: 'num' }, home === null ? h('span', { class: 'muted' }, 'needs a rate') : money(home), h('div', { class: 'muted' }, m(own)));
  const toggle = name => h('button', { type: 'button', class: 'link nm', 'aria-expanded': String(open), onclick: () => { S.open = open ? null : `fx|${a.id}`; renderView(); } }, bdi(name));
  const blank = () => h('td', { class: 'num' }, '–');
  return [
    h('tr', { class: 'row' }, h('td', { class: 'grow' }, toggle(q.name)), h('td', { class: 'when' }, 'Bank account'), h('td', {}), h('td', {}), h('td', {}), now(q.cash, q.cashHome), h('td', { class: 'muted' }, `running balance, ${day(a.end)}${q.rate === null ? '' : `, at ${q.rate.toFixed(3)}`}`)),
    (a.deposits.length > 0 || put > 0) && h('tr', { class: 'row' }, h('td', { class: 'grow' }, toggle(`${q.name}, deposits`)), h('td', { class: 'when' }, KINDS.deposit.name), put ? h('td', { class: 'num' }, m(put)) : blank(), back ? h('td', { class: 'num' }, m(back)) : blank(), h('td', { class: 'num down' }, gain ? m(gain) : ''),
      now(q.deposits, q.depositsHome), h('td', { class: 'muted' }, a.exact ? 'by the bank’s own list' : 'what went in and has not come back')),
    open && h('tr', { class: 'inner' }, h('td', { colspan: '7' }, abroadEditor(q, end)))];
}
function abroadEditor({ a }, end) {
  const cur = a.currency, rates = S.rates[cur] ?? [], mine = rates.filter(r => r.mine), found = rates.filter(r => !r.mine), home = S.currency || 'ILS';
  const date = h('input', { type: 'date', class: 'field', value: iso(end), 'aria-label': 'Rate date' }), value = h('input', { type: 'number', class: 'field amt', step: 'any', min: '0', placeholder: `${home} for 1 ${cur}`, 'aria-label': `${home} for 1 ${cur}` });
  const joined = new Map(S.tx.filter(x => x.fx && !x.gainOf).map(x => [x.fx.row, x])), homes = new Map(S.accounts.filter(b => b.currency === cur).flatMap(b => b.rows.map(n => [n.src, b])));
  const rows = [...a.current.map(x => ({ x, where: 'Account' })), ...a.deposits.map(x => ({ x, where: 'Deposits' }))].sort((p, q) => q.x.t - p.x.t).slice(0, 200);
  // The bank does not always say where a transfer went. Until you choose, its place is a guess, and says so.
  const whereTo = y => { const b = homes.get(y); return !b ? (y.out ? 'Where to?' : 'Where from?') : S.rules.accounts?.moved[txKey(y)] || !y.nameless ? label(b) : `${y.out ? 'Where to?' : 'Where from?'} Guess: ${label(b)}`; };
  const counts = x => { const y = joined.get(x); return y ? `${CATEGORIES[y.cat].name}, ${money(y.amount + (y.gained || 0))}` : a.outside.includes(x) || a.interest.includes(x) ? 'needs a rate' : 'inside the account'; };
  return h('div', { class: 'acct' },
    h('form', { class: 'inline fxrate', onsubmit: e => {
      e.preventDefault();
      const t = Date.parse(date.value), n = +value.value;
      if (!(t >= Date.UTC(1970, 0, 1)) || !(n > 0) || !Number.isFinite(n)) { toast('Give a date and a rate above zero.'); return; }
      changeAccounts(c => { c.rates ??= {}; c.rates[cur] = [...(c.rates[cur] || []).filter(r => r.t !== t), { t, value: n }]; }, `1 ${cur} was ${n} ${home} on ${day(t)}.`);
    } }, h('span', { class: 'muted' }, `1 ${cur} on`), date, h('span', { class: 'muted' }, 'was'), value, h('span', { class: 'muted' }, home), h('button', { class: 'btn' }, 'Set rate'),
      mine.map(r => h('span', { class: 'chip' }, `${r.rate} on ${day(r.t)}`, h('button', { type: 'button', class: 'link', title: 'Remove this rate', 'aria-label': `Remove the rate of ${day(r.t)}`, onclick: () => changeAccounts(c => { c.rates[cur] = (c.rates[cur] || []).filter(q => q.t !== r.t); }, 'Rate removed.') }, '×')))),
    h('p', { class: 'muted' }, found.length ? `${count(found.length, 'rate')} taken from your own conversions: ${found.slice(-4).map(r => `${r.rate.toFixed(3)} on ${day(r.t)}`).join(', ')}. ` : 'No conversion between your accounts was found. ', 'Each day uses the nearest rate.'),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Date'), h('th', {}, 'Where'), h('th', {}, 'Bank description'), h('th', { class: 'num' }, 'Amount'), h('th', { class: 'num' }, 'Balance'), h('th', {}, 'Counted as'), h('th', {}, 'Account'))),
      h('tbody', {}, rows.map(({ x, where }) => h('tr', { class: 'row' }, h('td', { class: 'when' }, day(x.t)), h('td', {}, where), h('td', {}, bdi([x.desc, x.details].filter(Boolean).join(' · '))), h('td', { class: `num ${x.amount < 0 ? '' : 'down'}` }, `${x.amount < 0 ? '−' : '+'}${money(Math.abs(x.amount), 2, cur)}`), h('td', { class: 'num' }, x.balance === null ? '' : money(x.balance, 2, cur)), h('td', { class: 'muted' }, counts(x)), h('td', {}, a.outside.includes(x) && joined.has(x) && !['fees', 'taxes'].includes(joined.get(x).cat) ? mover(joined.get(x), cur, homes.get(joined.get(x)), whereTo(joined.get(x))) : '')))))));
}

/**
 * Puts a payment in another account. One in another currency can go to any account of yours: an account known only in
 * the main currency then gets a balance in that currency too.
 */
function mover(x, cur, current, label0 = 'Move to…') {
  const suffix = cur ? `@${cur}` : '', same = S.accounts.filter(b => (b.currency ?? null) === (cur ?? null) && b !== current), ids = new Set(S.accounts.map(b => b.id));
  const also = cur ? S.accounts.filter(b => !b.currency && !KINDS[b.kind].owed && !ids.has(b.id + suffix)) : [];
  const options = [...same.map(b => [b.id, label(b)]), ...also.map(b => [b.id + suffix, `${b.name} (${cur})`])];
  const put = (id, name, isNew) => changeAccounts(c => {
    if (isNew) c.names[id] = name.slice(0, 60);
    c.moved[txKey(x)] = id;
    // Money in an account of yours is not spending, whatever it was taken for; and it was not changed into shekels.
    if (cur && (x.fx?.paired || !isMove(x, k => CATEGORIES[k].group))) S.rules.single[txKey(x)] = 'own';
  }, `Moved to ${name}${isNew && cur ? ` (${cur})` : ''}.`);
  return h('select', { class: 'field', 'aria-label': 'Move this payment to another account', onchange: e => {
    const id = e.target.value;
    if (id !== '+') { if (id) put(id, options.find(o => o[0] === id)[1]); return; }
    const name = prompt('Name of the new account')?.trim();
    if (!name) { e.target.value = ''; return; }
    let made = `u:${norm(name) || Date.now()}`;
    if (S.rules.accounts?.merged[made + suffix] || S.rules.accounts?.merged[made]) made += ` ${Date.now()}`; // an account of this name was merged away: this is a new one
    put(made + suffix, name, true);
  } }, h('option', { value: '' }, label0), options.map(([id, name]) => h('option', { value: id }, name)), h('option', { value: '+' }, 'A new account…'));
}

const percent = n => `${(n * 100).toFixed(1)}%`;

/** What the money in savings made a year, next to what the bank account held meanwhile. */
function returns(v) {
  const abroad = S.foreign.filter(a => a.rate && rateOn(S.rates[a.currency], a.end) !== null).map(a => { const r = rateOn(S.rates[a.currency], a.end); return { name: `${fxName(a)}, deposits (in ${a.currency})`, rate: { year: a.rate.year, earned: a.rate.earned * r, money: a.rate.money * r } }; });
  const here = a => { const r = a.rateAt?.(S.end) ?? 1; return { name: label(a), rate: { year: a.rate.year, earned: a.rate.earned * r, money: a.rate.money * r } }; };
  const rows = [...S.accounts.filter(a => a.rate).map(here), ...abroad].sort((a, b) => b.rate.year - a.rate.year), worked = sum(rows.map(a => a.rate.money)), all = worked ? sum(rows.map(a => a.rate.earned)) / worked * 365 : null;
  const quiet = S.accounts.filter(a => KINDS[a.kind].grows && !a.rate && a.rows.length);
  // The bank account, a day at a time over the period: its average, and the least it ever held.
  const from = Math.max(v.from, ...S.banks.map(b => b.rows[0]?.t ?? 0)), days = []; // from where every bank file has started
  for (let t = from; t <= v.to; t += DAY) days.push(sum(S.banks.map(b => balanceOn(b.rows, t) ?? 0)));
  const least = days.reduce((m, n) => Math.min(m, n), Infinity), mean = sum(days) / Math.max(1, days.length), has = S.banks.some(b => b.balance) && days.length > 27;
  const placed = new Set(S.accounts.flatMap(a => a.rows)), paid = sum(S.tx.filter(x => x.cat === 'returns' && !x.out && !x.isCard && !x.fx && !x.gainOf && !placed.has(x) && x.t >= v.from && x.t <= v.to).map(x => x.abs));
  return card('returns', 'What your savings made', 'A year, before inflation, over all your files. Only money whose gain is known: paid back with it, or between balances you entered', {
    chart: () => h('div', {},
      rows.length ? h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Account'), h('th', { class: 'num' }, 'Gained'), h('th', { class: 'num' }, 'A year'))), h('tbody', {}, rows.map(a => h('tr', { class: 'row' }, h('td', { class: 'grow' }, bdi(a.name)), h('td', { class: 'num' }, money(a.rate.earned)), h('td', { class: `num ${a.rate.year < 0 ? 'up' : 'down'}` }, percent(a.rate.year))))),
        rows.length > 1 && h('tfoot', {}, h('tr', {}, h('td', {}, 'Together'), h('td', { class: 'num' }, money(sum(rows.map(a => a.rate.earned)))), h('td', { class: 'num' }, percent(all)))))
        : h('p', { class: 'muted' }, 'No account has shown a gain yet.'),
      quiet.length > 0 && h('p', { class: 'muted after' }, `Not known for ${quiet.map(label).join(', ')}: enter its balance on two dates, and the growth between them shows here.`),
      has && h('p', { class: 'after' }, `Meanwhile the bank account held ${money(mean)} on average and never less than ${money(least)}${paid > 0.5 ? `, and paid ${money(paid)} in interest` : ''} from ${day(from)} to ${day(v.to)}.`, all > 0 && least > 1000 ? ` At the ${percent(all)} above, ${money(least)} would have made about ${money(least * all)} a year.` : '')),
  });
}

/** Income and spending, as every other tab counts them, against the bank's own balance. Filters do not change it. */
function agree(v) {
  const r = reconcile({ tx: S.tx, banks: S.banks, accounts: S.accounts, statements: S.statements, from: v.from, to: v.to });
  if (!r) return null;
  const line = (name, n, why) => h('tr', { class: 'row' }, h('td', { class: 'grow' }, name, why && h('div', { class: 'muted' }, why)), h('td', { class: 'num' }, `${n < 0 ? '−' : ''}${money(Math.abs(n))}`));
  const good = Math.abs(r.off) < 1 && Math.abs(r.doubled) < 1 && !r.stray.length, stray = sum(r.stray.map(x => x.amount));
  return card('agree', good ? 'The totals agree' : 'The totals do not agree', `Income and spending as every tab counts them, against the bank’s own balance, ${day(r.from)} to ${day(r.to)}`, {
    chart: () => h('div', {}, h('table', { class: 'agree' }, h('tbody', {}, line('Income', r.income), line('Spending', -r.spent)), h('tbody', {}, h('tr', { class: 'total' }, h('td', {}, 'Should be left'), h('td', { class: 'num' }, `${r.kept < 0 ? '−' : ''}${money(Math.abs(r.kept))}`))),
      h('tbody', {}, line('More in the bank', r.bank, 'by its running balance'), line('Moved to savings, less what came back', r.aside, 'and loans and your other accounts'),
        Math.abs(r.abroad) >= 1 && line(r.abroad > 0 ? 'Earned in accounts in other currencies' : 'Paid from accounts in other currencies', r.abroad, 'so it never reached this bank balance'),
        Math.abs(r.cards) >= 1 && line(r.cards > 0 ? 'Bought by card, not charged yet' : 'Card bills for earlier purchases', -r.cards, 'purchases and their bills fall in different months'),
        Math.abs(r.doubled) >= 1 && line('Card statements with no bill in the bank file', -r.doubled, 'probably counted twice: once here, once as the bill'),
        Math.abs(r.off) >= 1 && line('Not explained', -r.off, 'the bank’s balance moved without a row for it, or a row is there twice')), ),
      good ? h('p', { class: 'after muted' }, 'Everything is accounted for.') : h('p', { class: 'after' },
        r.gaps.length > 0 && Math.abs(r.off) >= 1 && `The balance jumps ${r.gaps.slice(0, 3).map(g => `by ${money(g.amount, 2)} on ${day(g.t)}`).join(', ')}${r.gaps.length > 3 ? `, and ${r.gaps.length - 3} more times` : ''}. Payments from just before are probably missing, or one is there twice. `,
        r.stray.length > 0 && `${count(r.stray.length, 'payment')} worth ${money(Math.abs(stray))} moved your own money but is in no account.`)),
  });
}

/** One row per place, with what moved in the period and its value now. Click a row to correct it. */
function where(p, v) {
  const head = h('thead', {}, h('tr', {}, h('th', {}, 'Account'), h('th', {}, 'Kind'), h('th', { class: 'num' }, 'Put in'), h('th', { class: 'num' }, 'Came back'), h('th', { class: 'num' }, 'Gained'), h('th', { class: 'num' }, 'Now'), h('th', {}, '')));
  const bankRow = b => h('tr', { class: 'row' }, h('td', { class: 'grow' }, b.name), h('td', { class: 'when' }, 'Bank account'), h('td', {}), h('td', {}), h('td', {}), h('td', { class: 'num' }, money(b.value)), h('td', { class: 'muted' }, `running balance, ${day(b.t)}`));
  const rows = p.places.map(q => {
    const a = q.a, m = periodOf(a, v.from, v.to, true), cash = n => money(n, 0, a.currency), open = S.open === `acct|${a.id}`, owed = KINDS[a.kind].owed;
    return [h('tr', { class: 'row' },
      h('td', { class: 'grow' }, h('button', { type: 'button', class: 'link nm', 'aria-expanded': String(open), onclick: () => { S.open = open ? null : `acct|${a.id}`; renderView(); } }, bdi(q.name))),
      h('td', { class: 'when' }, KINDS[a.kind].name),
      h('td', { class: 'num' }, m.put ? cash(m.put) : '–'), h('td', { class: 'num' }, m.back ? cash(m.back) : '–'), h('td', { class: 'num down' }, m.gain ? cash(m.gain) : ''),
      h('td', { class: 'num' }, q.value === null ? h('span', { class: 'muted' }, 'not known') : Math.abs(q.value) < 0.5 && !q.least ? h('span', { class: 'muted' }, 'empty') : `${owed ? '−' : ''}${q.least ? 'at least ' : q.sure ? '' : 'about '}${money(q.value)}`, a.currency && q.value !== null && h('div', { class: 'muted' }, cash(q.native))),
      h('td', { class: 'muted' }, a.balances.length ? `from your balance of ${day(a.balances.at(-1).t)}` : a.unexplained > 0.5 ? `${cash(a.unexplained)} came back that the files never show going in` : a.opened ? 'opened during the files' : owed ? 'enter what is owed' : '')),
    open && h('tr', { class: 'inner' }, h('td', { colspan: '7' }, editor(a, q)))];
  });
  return card('where', 'Where it sits', `Built from the transfers in your files. Put in, came back and gained are for ${day(v.from)} to ${day(v.to)}; now is on ${day(p.end)}. Click an account to name it, merge it, set its balance or move a payment.`, {
    chart: () => h('div', { class: 'scroll' }, h('table', { class: 'accounts' }, head, h('tbody', {}, p.banks.map(bankRow), p.abroad.map(q => abroadRows(q, v, p.end)), rows),
      h('tfoot', {}, p.cards > 0 && h('tr', {}, h('td', {}, 'Cards, not charged yet'), h('td', {}), h('td', {}), h('td', {}), h('td', {}), h('td', { class: 'num' }, `−${money(p.cards)}`), h('td', {})),
        h('tr', {}, h('td', {}, 'Total'), h('td', {}), h('td', {}), h('td', {}), h('td', {}), h('td', { class: 'num' }, money(p.total)), h('td', {}))))),
  });
}

function editor(a, q) {
  const others = S.accounts.filter(b => b !== a && b.currency === a.currency), cash = (n, d) => money(n, d, a.currency);
  const date = h('input', { type: 'date', class: 'field', value: iso(S.end), 'aria-label': 'Balance date' }), value = h('input', { type: 'number', class: 'field amt', step: '0.01', placeholder: `${KINDS[a.kind].owed ? 'Owed' : 'Balance'}${a.currency ? ` in ${a.currency}` : ''}`, 'aria-label': 'Balance' });
  return h('div', { class: 'acct' },
    h('form', { class: 'inline', onsubmit: e => { e.preventDefault(); const name = e.target.elements.nm.value.trim(); changeAccounts(c => { if (name) c.names[a.id] = name.slice(0, 60); else delete c.names[a.id]; }, name ? `Renamed to ${name}.` : 'Name reset.'); } },
      h('label', {}, 'Name ', h('input', { class: 'field', name: 'nm', dir: 'auto', value: a.name })), h('button', { class: 'btn' }, 'Rename'),
      h('label', {}, 'Kind ', h('select', { class: 'field', onchange: e => changeAccounts(c => { c.kinds[a.id] = e.target.value; }, `${a.name} is now ${KINDS[e.target.value].name}.`) }, Object.entries(KINDS).map(([k, d]) => h('option', { value: k, selected: k === a.kind }, d.name)))),
      others.length > 0 && h('label', {}, 'Merge into ', h('select', { class: 'field', onchange: e => { const b = others.find(o => o.id === e.target.value); if (b) changeAccounts(c => { c.merged[a.id] = b.id; }, `${a.name} merged into ${b.name}.`); } }, h('option', { value: '' }, 'Choose…'), others.map(b => h('option', { value: b.id }, b.name))))),
    h('form', { class: 'inline', onsubmit: e => {
      e.preventDefault();
      const t = Date.parse(date.value), n = +value.value;
      if (!(t >= Date.UTC(1970, 0, 1)) || value.value === '' || !Number.isFinite(n)) { toast('Give a date and an amount.'); return; }
      changeAccounts(c => { c.balances[a.id] = [...(c.balances[a.id] || []).filter(b => b.t !== t), { t, value: n }]; }, `${label(a)}: ${cash(n)} on ${day(t)}.`);
    } }, h('span', { class: 'muted' }, KINDS[a.kind].owed ? 'Owed on' : 'Balance on'), date, value, h('button', { class: 'btn' }, 'Set'),
      a.balances.map(b => h('span', { class: 'chip' }, `${cash(b.value)} on ${day(b.t)}`, h('button', { type: 'button', class: 'link', title: 'Remove this balance', onclick: () => changeAccounts(c => { c.balances[a.id] = (c.balances[a.id] || []).filter(x => x.t !== b.t); }, 'Balance removed.') }, '×')))),
    q.least && h('p', { class: 'muted' }, 'At least: money that was there before your files, and growth that was never paid out, do not show in them.'),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Date'), h('th', {}, 'Bank description'), h('th', {}, 'Category'), h('th', { class: 'num' }, 'Amount'), h('th', { class: 'num' }, 'Of it, gain'), h('th', {}, ''))),
      h('tbody', {}, [...a.rows].reverse().slice(0, 200).map(x => h('tr', { class: 'row' }, h('td', { class: 'when' }, day(x.t)), h('td', {}, bdi([x.desc, x.details].filter(Boolean).join(' · '))), h('td', {}, CATEGORIES[x.cat].name),
        h('td', { class: `num ${x.out ? '' : 'down'}` }, `${x.out ? '−' : '+'}${cash(whole(x), 2)}`), h('td', { class: 'num', title: x.why || null }, x.gained ? cash(x.gained, 2) : x.cat === 'returns' ? cash(x.abs, 2) : ''), h('td', {}, mover(x.src ?? x, a.currency, a))))))));
}

/** Month-end values: the bank's balance and each kind of account, loans below the line. */
function overTime(v) {
  const bs = markPartial(buckets('month', v.from, v.to), v.from, v.to, 'month');
  const at = b => Math.min(b.end, v.to);
  const kinds = Object.keys(KINDS).filter(k => !KINDS[k].owed && S.accounts.some(a => a.kind === k));
  const series = [
    { id: 'bank', name: 'Bank', color: slot(KIND_SLOT.bank), values: bs.map(b => sum(S.banks.map(q => balanceOn(q.rows, at(b)) ?? 0))) },
    ...kinds.map(k => ({ id: k, name: KINDS[k].name, color: slot(KIND_SLOT[k]), values: bs.map(b => sum(S.accounts.filter(a => a.kind === k).map(a => valueOn(a, at(b)) ?? 0))) })),
  ];
  if (S.foreign.length) series.push({ id: 'fx', name: 'Other currencies', color: `color-mix(in srgb, ${slot(KIND_SLOT.bank)} 45%, var(--ink-2))`, values: bs.map(b => S.foreign.reduce((n, a) => n + (abroadOn(at(b), [a]) ?? 0), 0)) });
  const up = series.map(s => ({ ...s, values: s.values.map(n => Math.max(0, n)) }));
  const loans = { id: 'loan', name: 'Loans', color: slot(KIND_SLOT.loan), values: bs.map(b => sum(S.accounts.filter(a => KINDS[a.kind].owed).map(a => valueOn(a, at(b)) ?? 0))) };
  const overdraft = { id: 'over', name: 'Overdraft', color: 'var(--bad)', values: series[0].values.map(n => Math.max(0, -n)) };
  const down = [loans, overdraft].filter(s => s.values.some(Boolean)), total = { id: 'total', name: 'You have', color: 'var(--ink)', values: bs.map((_, i) => sum(series.map(s => s.values[i])) - sum(down.map(s => s.values[i]))), line: true };
  return card('worth', 'Over time', 'At the end of each month. Accounts with no balance you entered are estimated from the transfers', {
    chart: () => h('div', {}, legend([...up, ...down, total]), plot({ name: 'What you have over time', columns: bs, series: up, down, line: total, fmt: money, axis })),
  });
}
