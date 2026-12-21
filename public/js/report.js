// The PDF: everything in the current filter as one printable document. The browser's "Save as PDF" makes the file,
// so the text stays real text (searchable, right-to-left where it should be) and nothing leaves the page.
import { h, bdi } from './dom.js';
import { CATEGORIES, GROUPS, METHODS, slotOf } from './lexicon.js';
import { SCALES, buckets, day, groupBy, markPartial, partLabel, pivot, sum } from './analyze.js';

const monthOf = SCALES.month.of, monthName = t => new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(t);
const color = group => `var(--s${GROUPS[group].slot})`;

/**
 * Chronological bank movements, with each card bill holding the purchases behind it.
 * Returns [{t, row}] for single movements and [{t, bills, cards: [{s, rows, hidden}], rest}] for card bills.
 * Every row of `now` appears exactly once; `hidden` is what the statement also lists but the filter leaves out.
 */
export function ledger(now, statements) {
  const inside = new Set(now), used = new Set(), out = [];
  const rests = new Map(now.filter(x => x.rest).map(x => [x.id - 0.5, x]));
  for (const list of groupBy(statements, s => s.bills[0] ?? s).values()) {
    const bills = [...new Set(list.flatMap(s => s.bills))], rest = bills.map(b => rests.get(b.id)).filter(Boolean);
    const cards = list.map(s => { const rows = s.rows.filter(x => inside.has(x)).sort((a, b) => (a.bought ?? a.t) - (b.bought ?? b.t) || a.id - b.id); return { s, rows, hidden: s.rows.filter(x => !inside.has(x)) }; });
    if (!rest.length && !cards.some(c => c.rows.length) && !bills.some(b => inside.has(b))) continue;
    for (const x of [...bills, ...rest, ...cards.flatMap(c => c.rows)]) used.add(x);
    out.push({ t: bills.length ? Math.min(...bills.map(b => b.t)) : Math.min(...list.map(s => s.when)), id: bills[0]?.id ?? Infinity, bills, cards, rest });
  }
  for (const x of now) if (!used.has(x)) out.push({ t: x.t, id: x.id, row: x });
  return out.sort((a, b) => a.t - b.t || a.id - b.id);
}
export const rowsOf = b => (b.row ? [b.row] : [...b.bills, ...b.rest, ...b.cards.flatMap(c => c.rows)]);

const WHY = { missing: 'No bank bill was found for this statement', upcoming: 'Not charged to the bank account yet', before: 'Charged before the bank file starts', skipped: 'Not paid from this bank account', credit: 'Nothing to pay', alone: 'No bank file to compare with' };

/** v: the dashboard's current slice. want(part) leaves parts out. Returns the document's parts, ready to put on the page. */
export function report(v, { money, spending, earning, statements, loneBills, recurring, filters, made, want = () => true }) {
  const { now, spend, income, from, to, months } = v, cash = x => money(x, 2);
  const spent = sum(spend.map(x => x.abs)), earned = sum(income.map(x => x.abs));
  const blocks = ledger(now, statements), nested = blocks.some(b => !b.row), hasBalance = now.some(x => Number.isFinite(x.balance));
  const tag = x => h('span', { class: `rtag ${['none', 'guess'].includes(x.conf) ? 'maybe' : ''}`, style: { '--c': `var(--s${slotOf(x.cat)})` } }, h('i'), CATEGORIES[x.cat].name);
  const amount = x => (x.out ? cash(x.abs) : h('span', { class: 'in' }, `+${cash(x.abs)}`));
  const share = n => (spent ? `${(n / spent * 100).toFixed(n / spent < 0.1 ? 1 : 0)}%` : '');
  const table = (cls, head, rows) => h('table', { class: cls }, h('thead', {}, h('tr', {}, head.map(([t, num]) => h('th', { class: num ? 'num' : null }, t)))), h('tbody', {}, rows));
  const part = (id, title, note, ...body) => h('section', { id }, h('h2', {}, title), note && h('p', { class: 'note' }, note), body);

  // A link inside the document, when the part it leads to is there too.
  const jump = (part, href, text) => (want(part) ? h('a', { href }, text) : text);

  /* ---- summary ---- */
  const groups = [...groupBy(spend, x => x.group)].map(([g, r]) => ({ g, r, total: sum(r.map(x => x.abs)) })).sort((a, b) => b.total - a.total);
  const cats = rows => [...groupBy(rows, x => x.cat)].map(([id, r]) => ({ id, r, total: sum(r.map(x => x.abs)) })).sort((a, b) => b.total - a.total);
  const payees = rows => [...groupBy(rows, x => x.payeeId).values()].map(r => ({ name: r[0].payee.name, r, total: sum(r.map(x => x.abs)) })).sort((a, b) => b.total - a.total);
  const kpi = (label, value) => h('div', {}, h('span', {}, label), h('b', {}, value));
  const bar = h('div', { class: 'rbar' }, groups.map(g => h('i', { style: { 'flex-grow': String(g.total), background: color(g.g) } })));
  const split = table('rsplit', [['Category'], ['Payments', 1], ['A month', 1], ['Share', 1], ['Total', 1]], groups.flatMap(g => [
    h('tr', { class: 'g' }, h('td', {}, h('i', { class: 'sw', style: { background: color(g.g) } }), ' ', GROUPS[g.g].name), h('td', { class: 'num' }, g.r.length), h('td', { class: 'num' }, money(g.total / months)), h('td', { class: 'num' }, share(g.total)), h('td', { class: 'num' }, money(g.total))),
    ...cats(g.r).map(c => h('tr', {}, h('td', { class: 'deep' }, jump('index', `#rc-${c.id}`, CATEGORIES[c.id].name)), h('td', { class: 'num' }, c.r.length), h('td', { class: 'num' }, money(c.total / months)), h('td', { class: 'num' }, share(c.total)), h('td', { class: 'num' }, money(c.total))))]));

  const check = [], off = statements.filter(s => s.state === 'near' && s.bills.some(b => b.t >= from && b.t <= to)), lost = statements.filter(s => s.state === 'missing' && s.rows.some(x => now.includes(x)));
  const whole = now.some(x => x.cat === 'cards'); // card bills are part of this selection
  if (whole) for (const s of off) check.push([bdi(s.name), `, bill of ${day(s.bills[0].t)}: ${cash(Math.abs(s.diff))} ${s.diff > 0 ? 'was charged but is not in the statement' : 'is in the statement but was not charged'}.`]);
  for (const s of lost) check.push([bdi(s.name), `: the statement of ${cash(s.total)} has no matching bank bill, so it may be counted twice.`]);
  const bare = loneBills.filter(b => now.includes(b)), blank = now.filter(x => x.conf === 'none'), maybe = now.filter(x => x.conf === 'guess');
  if (bare.length) check.push([`${bare.length} card ${bare.length === 1 ? 'bill has' : 'bills have'} no statement, ${money(sum(bare.map(b => b.abs)))} in all. ${bare.length === 1 ? 'It is' : 'They are'} listed as a lump sum.`]);
  if (blank.length) check.push([`${blank.length} ${blank.length === 1 ? 'payment has' : 'payments have'} no category, ${money(sum(blank.map(x => x.abs)))} in all.`]);
  if (maybe.length) check.push([`${maybe.length} ${maybe.length === 1 ? 'category is a guess' : 'categories are guesses'}. They have a dashed outline.`]);

  /* ---- month by month ---- */
  const scale = buckets('month', from, to).length > 36 ? 'quarter' : 'month', bs = markPartial(buckets('month', from, to), from, to, 'month'), big = markPartial(buckets(scale, from, to), from, to, scale);
  const running = bs.at(-1)?.running ? `${bs.at(-1).label} is not finished: the data stops on ${day(to)}.` : null;
  const perBar = pivot(spend, scale, big, x => x.group), order = groups.map(g => g.g), tallest = Math.max(1, ...big.map((_, i) => sum(order.map(g => perBar.get(g)?.[i] || 0))));
  const chart = h('div', { class: 'rchart' }, big.map((b, i) => h('div', { class: b.partial ? 'part' : null }, h('div', { class: 'col' }, order.map(g => h('i', { style: { height: `${(perBar.get(g)?.[i] || 0) / tallest * 100}%`, background: color(g) } })).reverse()), h('span', {}, big.length <= 14 || /^\d{4}$/.test(b.tick) || (big.length <= 26 && i % 2 === 0 && !/^\d{4}$/.test(big[i + 1]?.tick ?? '')) ? b.tick : '\u00a0'))));
  const byMonth = pivot(spend, 'month', bs, x => x.group), inMonth = pivot(income, 'month', bs, () => 'i').get('i') || [], anchors = new Set(blocks.map(b => monthOf(b.t)));
  const monthTable = table('rmonths', [['Month'], ...order.map(g => [h('span', {}, h('i', { class: 'sw', style: { background: color(g) } }), ' ', GROUPS[g].name), 1]), ['Spent', 1], ...(earned ? [['Income', 1], ['Left', 1]] : [])], [...bs.map((b, i) => {
    const all = sum(order.map(g => byMonth.get(g)?.[i] || 0)), got = inMonth[i] || 0, cell = n => h('td', { class: 'num' }, n ? money(n) : '–');
    return h('tr', {}, h('td', {}, anchors.has(b.key) ? jump('ledger', `#rm-${b.key}`, partLabel(b)) : partLabel(b)), order.map(g => cell(byMonth.get(g)?.[i] || 0)), h('td', { class: 'num' }, h('b', {}, money(all))), earned ? [cell(got), h('td', { class: `num ${got < all ? 'up' : ''}` }, money(got - all))] : []);
  }), h('tr', { class: 'sum' }, h('td', {}, 'Total'), groups.map(g => h('td', { class: 'num' }, money(g.total))), h('td', { class: 'num' }, money(spent)), earned ? [h('td', { class: 'num' }, money(earned)), h('td', { class: 'num' }, money(earned - spent))] : [])]);

  /* ---- every transaction ---- */
  const said = x => [x.desc === x.payee.name ? '' : x.desc, x.details, x.memo].filter(Boolean).join(' · ');
  const extra = x => [x.method !== 'other' && !x.isCard && METHODS[x.method]?.name, x.isCard && x.part && `instalment ${x.part.replace('/', ' of ')}, bought ${day(x.bought)}`, x.ref && !x.isCard && `ref. ${x.ref}`, x.out && !x.listed && !spending(x) && 'not counted as spending', !x.out && !earning(x) && 'not counted as income'].filter(Boolean).join(' · ');
  const what = (x, name) => h('td', { class: 'what' }, h('b', {}, name ?? bdi(x.payee.name)), (said(x) || extra(x)) && h('div', { class: 'raw' }, said(x) && bdi(said(x)), said(x) && extra(x) && ' · ', extra(x)));
  const money3 = (detail, main, x) => [nested && h('td', { class: 'num det' }, detail), h('td', { class: 'num' }, main), hasBalance && h('td', { class: 'num bal' }, x && Number.isFinite(x.balance) ? cash(x.balance) : '')];
  const width = 4 + (nested ? 1 : 0) + (hasBalance ? 1 : 0);
  const line = (x, kid) => h('tr', { class: kid ? 'kid' : null }, h('td', { class: 'when' }, day(kid && !x.part ? x.bought ?? x.t : x.t)), what(x), h('td', {}, tag(x)), kid ? money3(amount(x), '') : money3('', amount(x), x));
  const noteRow = (text, value, cls = '') => h('tr', { class: `kid add ${cls}` }, h('td', {}), h('td', { class: 'what', colspan: '2' }, text), money3(value, ''));
  const body = b => {
    if (b.row) return h('tbody', {}, line(b.row));
    const { bills, cards, rest } = b, billed = sum(bills.map(q => q.billed ?? q.abs)), n = sum(cards.map(c => c.rows.length)), kids = [];
    for (const c of cards) {
      if (cards.length > 1) kids.push(noteRow(h('b', {}, bdi(c.s.name)), h('b', {}, cash(c.s.total))));
      kids.push(...c.rows.map(x => line(x, true)));
      if (c.hidden.length) kids.push(noteRow(`${c.hidden.length} ${n ? 'more ' : ''}${c.hidden.length === 1 ? 'payment' : 'payments'} outside this selection`, cash(-sum(c.hidden.map(x => x.amount)))));
      if (c.s.diff > 1 && !rest.length) kids.push(noteRow('Charged but not listed in the statement, outside this selection', cash(c.s.diff)));
      if (c.s.diff < -1) kids.push(noteRow('⚠ Listed in the statement but not charged', cash(-c.s.diff), 'warn'));
    }
    if (rest.length) kids.push(noteRow('⚠ Charged but not listed in the statement', cash(sum(rest.map(x => x.abs))), 'warn'));
    const names = cards.map(c => c.s.name), state = cards[0].s.state;
    return h('tbody', { class: `bill ${kids.length <= 6 ? 'keep' : ''}` }, h('tr', { class: 'head' }, h('td', { class: 'when' }, day(b.t)),
      h('td', { class: 'what' }, h('b', {}, bills.length ? 'Card bill: ' : 'Card statement: ', names.map((t, i) => [i ? ', ' : '', bdi(t)])), h('div', { class: 'raw' }, [n > 0 && `${n} ${n === 1 ? 'payment' : 'payments'}`, bills.length > 1 && `paid in ${bills.length} charges: ${bills.map(q => `${day(q.t)} ${cash(q.billed ?? q.abs)}`).join(', ')}`, !bills.length && WHY[state]].filter(Boolean).join(' · '))),
      h('td', {}, h('span', { class: 'raw' }, 'listed below')), money3('', bills.length ? cash(billed) : '', bills[0])), kids);
  };
  const sections = [...groupBy(blocks, b => monthOf(b.t))].map(([m, list]) => {
    const rows = list.flatMap(rowsOf), out = sum(rows.filter(spending).map(x => x.abs)), got = sum(rows.filter(earning).map(x => x.abs));
    return h('table', { class: 'rledger', id: `rm-${m}` }, h('colgroup', {}, ['c-date', '', 'c-cat', nested && 'c-sum', 'c-sum', hasBalance && 'c-sum'].filter(c => c !== false).map(c => h('col', { class: c || null }))), h('thead', {},
      h('tr', { class: 'month' }, h('th', { colspan: String(width) }, h('div', {}, h('b', {}, monthName(m)), h('span', {}, [`${money(out)} spent`, got && `${money(got)} in`].filter(Boolean).join(' · '))))),
      h('tr', {}, h('th', {}, 'Date'), h('th', {}, 'Payee and bank description'), h('th', {}, 'Category'), nested && h('th', { class: 'num' }, 'On the card'), h('th', { class: 'num' }, 'Bank account'), hasBalance && h('th', { class: 'num' }, 'Balance'))), list.map(body));
  });

  /* ---- lists ---- */
  const top = table('', [['Payee'], ['Category'], ['Payments', 1], ['Total', 1]], payees(spend).slice(0, 12).map(p => h('tr', {}, h('td', {}, bdi(p.name)), h('td', {}, tag(p.r[0])), h('td', { class: 'num' }, p.r.length), h('td', { class: 'num' }, money(p.total)))));
  const often = new Set(recurring.map(r => r.payee.id)), single = spend.filter(x => !often.has(x.payeeId));
  const largest = table('', [['Date'], ['Payee'], ['Category'], ['Amount', 1]], [...single].sort((a, b) => b.abs - a.abs).slice(0, 10).map(x => h('tr', {}, h('td', { class: 'when' }, day(x.t)), h('td', {}, bdi(x.payee.name)), h('td', {}, tag(x)), h('td', { class: 'num' }, cash(x.abs)))));
  const steady = recurring.length > 0 && part('r-recurring', 'Recurring payments', `Still active at the end of the period. Together about ${money(sum(recurring.map(r => r.perMonth)))} a month.`, table('', [['Payee'], ['Category'], ['How often'], ['Last paid'], ['A month', 1]], recurring.map(r => h('tr', {}, h('td', {}, bdi(r.payee.name)), h('td', {}, tag({ cat: r.cat, group: CATEGORIES[r.cat].group })), h('td', {}, r.cadence), h('td', { class: 'when' }, day(r.last)), h('td', { class: 'num' }, money(r.perMonth))))));
  const index = [...groups.flatMap(g => cats(g.r)), ...cats(income)].map(c => h('div', { class: 'rcat', id: `rc-${c.id}` }, h('h3', { style: { '--c': `var(--s${slotOf(c.id)})` } }, h('span', {}, CATEGORIES[c.id].name), h('span', {}, money(c.total))), payees(c.r).map(p => h('div', { class: 'p' }, h('span', {}, bdi(p.name), p.r.length > 1 && h('small', {}, ` × ${p.r.length}`)), h('span', { class: 'num' }, money(p.total))))));

  return [
    h('header', {}, h('h1', {}, 'Spending report'), h('p', {}, `${day(from)} to ${day(to)}`), filters.length > 0 && h('p', { class: 'filter' }, 'Only: ', filters.map((f, i) => [i ? ' · ' : '', bdi(f)])), h('p', { class: 'note' }, `Made ${day(made)}`)),
    h('div', { class: 'rkpis' }, kpi('Spent', money(spent)), kpi('A month', money(spent / months)), earned > 0 && kpi('Income', money(earned)), earned > 0 && kpi('Left over', money(earned - spent)), kpi('Transactions', now.filter(x => !x.rest && !x.gainOf).length.toLocaleString('en'))),
    want('check') && check.length > 0 && h('div', { class: 'rcheck' }, h('b', {}, 'Worth checking'), h('ul', {}, check.map(c => h('li', {}, c)))),
    want('split') && spend.length > 0 && part('r-split', 'Where it went', null, bar, split),
    want('income') && income.length > 0 && part('r-income', 'Where it came from', null, table('rsplit', [['Income'], ['Payments', 1], ['A month', 1], ['Share', 1], ['Total', 1]], cats(income).map(c => h('tr', {}, h('td', {}, h('i', { class: 'sw', style: { background: `var(--s${slotOf(c.id)})` } }), ' ', jump('index', `#rc-${c.id}`, CATEGORIES[c.id].name)), h('td', { class: 'num' }, c.r.length), h('td', { class: 'num' }, money(c.total / months)), h('td', { class: 'num' }, `${Math.round(c.total / earned * 100)}%`), h('td', { class: 'num' }, money(c.total)))))),
    want('months') && part('r-months', 'Month by month', [running, nested && want('ledger') && 'Card purchases count in the month they were made. In the full list further on, they sit under the bill that paid for them, so single months can differ. The totals are the same.'].filter(Boolean).join(' ') || null, spend.length > 0 && chart, monthTable),
    want('top') && spend.length > 0 && part('r-top', 'Biggest payees', null, top), want('top') && single.length > 0 && part('r-large', 'Biggest payments', often.size && want('recurring') ? 'Without the recurring ones, which are listed next.' : null, largest), want('recurring') && steady,
    want('ledger') && h('section', { class: 'new' }, h('h2', {}, 'Every transaction, in order'), h('p', { class: 'note' }, nested ? 'Each card bill is followed by the purchases it paid for. “Bank account” is what moved in the account; “On the card” is what is inside the bill.' : 'Oldest first.'), sections),
    want('index') && index.length > 0 && h('section', { class: 'new' }, h('h2', {}, 'By category and payee'), h('div', { class: 'rindex' }, index)),
  ].filter(Boolean);
}
