// The Overview tab.
import { KINDS, periodOf } from '../../accounts.js';
import { DAY, SCALES, buckets, day, groupBy, insights, likelyEnd, markPartial, sum } from '../../analyze.js';
import { legend, pie, plot } from '../../charts.js';
import { bdi, h, hideTip, showTip } from '../../dom.js';
import { CATEGORIES } from '../../lexicon.js';
import { alreadyListed, earning, lookingAt, matches, matchesRecurring, setFilter, spending, turn } from '../filter.js';
import { go, openFlow } from '../frame.js';
import { notice, tuckedLine } from '../notices.js';
import { $, S, axis, count, money } from '../state.js';
import { card, goTo, groupColor, groupIds, matrixTable, seg, seriesFrom, showMore, slot, toggleSeries } from '../ui.js';
import { flowChart, flowOf } from './flow.js';
import { txTable } from './transactions.js';
import { picture } from './accounts.js';
import { reviewMonths } from './review.js';

function delta(now, before, upIsBad = true) {
  if (!before) return 'No earlier period to compare';
  const p = (now - before) / before;
  if (Math.abs(p) < 0.005) return 'Same as the period before';
  return h('span', {}, h('span', { class: (p > 0) === upIsBad ? 'up' : 'down' }, `${p > 0 ? '↑' : '↓'} ${Math.abs(p * 100).toFixed(Math.abs(p) < 0.1 ? 1 : 0)}%`), ' vs the period before');
}

/** What went into savings and what came back, so one is not mistaken for spending nor the other for income. */
function savingsFlow(v) {
  const m = S.accounts.map(a => ({ a, ...periodOf(a, v.from, v.to) })), grow = m.filter(q => KINDS[q.a.kind].grows), loans = m.filter(q => KINDS[q.a.kind].owed);
  const put = sum(grow.map(q => q.put)), back = sum(grow.map(q => q.back)), gain = sum(grow.map(q => q.gain)), kept = put - (back - gain), loan = sum(loans.map(q => q.put));
  const fig = (label, value) => h('div', {}, h('div', { class: 'muted' }, label), h('strong', {}, value));
  return card('savings', 'Savings, in and out', 'Moving your own money is neither spending nor income', { tools: [h('button', { type: 'button', class: 'btn', onclick: () => go('accounts') }, 'Each account')], chart: () => h('div', {}, h('div', { class: 'figs' }, fig('Moved to savings', money(put)), fig('Came back', money(back)), gain > 0 && fig('Of it, gains, counted as income', money(gain)), fig(kept >= 0 ? 'Still put aside' : 'More came back than went in', money(Math.abs(kept))), loan > 0 && fig('Loans received', money(loan))),
    h('p', { class: 'muted' }, gain > 0 ? 'A gain is what came back beyond what went in, such as a deposit paid back with its interest. It counts as Interest & investment gains.' : 'No gains were found: nothing came back beyond what the files show going in.')) });
}

export function overview(v) {
  const { spend, income, from, to, months } = v;
  const inc = S.dir === 'in', main = inc ? income : spend, spent = sum(spend.map(x => x.abs)), got = sum(income.map(x => x.abs)), whole = inc ? got : spent;
  const have = S.banks.some(b => b.balance) || S.accounts.length || S.foreign.length ? picture() : null;
  const len = to - from + DAY, covered = from - len >= S.start - 5 * DAY;
  const before = covered ? v.all.filter(x => x.t >= from - len && x.t < from) : [];
  const was = sum(before.filter(spending).map(x => x.abs)), wasIn = sum(before.filter(earning).map(x => x.abs));
  const live = S.recurring.filter(r => r.active && matchesRecurring(r) && spending({ out: true, cat: r.cat, t: r.last }));
  const kpi = (label, value, sub, cls) => h('div', { class: `kpi ${cls || ''}` }, h('div', { class: 'muted' }, label), h('div', { class: 'v' }, value), h('div', { class: 'd' }, sub));
  const saved = v.now.filter(x => x.out && CATEGORIES[x.cat].notSpending && !spending(x));
  const bills = v.now.filter(x => x.cat === 'cards' && x.out), listed = S.f.cards ? [] : bills.filter(alreadyListed), lump = bills.filter(x => !alreadyListed(x) && !x.rest);

  const bs = markPartial(buckets(S.scale, from, to), from, to, S.scale);
  const groups = new Set(main.map(x => x.group));
  const split = !inc && groups.size > 1 ? 'group' : 'category';
  const series = seriesFrom(main, split, S.scale, bs), shown = series.filter(x => !S.hidden.has(x.id));
  const colorOf = cat => (split === 'group' ? groupColor(cat) : series.find(x => x.id === cat)?.color || slot(0));
  // One level deeper than the filter: groups or categories, and inside a single category the payees.
  const single = new Set(main.map(x => x.cat)).size === 1;
  const cats = [...groupBy(main, x => (single ? x.payeeId : x.cat))].map(([id, r]) => ({ id, name: single ? r[0].payee.name : CATEGORIES[id].name, color: colorOf(r[0].cat), n: r.length, total: sum(r.map(x => x.abs)), go: single ? { payee: id } : { cats: [id] } })).sort((a, b) => b.total - a.total);
  const level = single ? 'payee' : split, f = S.f;
  const up = f.payee ? { payee: null } : !inc && f.cats?.size === 1 && groupIds(CATEGORIES[[...f.cats][0]].group).length > 1 ? { cats: groupIds(CATEGORIES[[...f.cats][0]].group) } : f.cats ? { cats: null } : null;
  const zoom = b => S.scale !== 'week' && b.end && (S.zoomedFrom ||= S.scale, S.scale = S.scale === 'month' ? 'week' : 'month', setFilter({ from: b.key, to: Math.min(b.end, S.end) }));

  const returning = v.now.filter(x => !x.out && CATEGORIES[x.cat].notSpending).sort((a, b) => b.t - a.t);
  const back = v.now.filter(x => !x.out && CATEGORIES[x.cat].notSpending && !earning(x));
  const blank = v.now.filter(x => x.conf === 'none'), adrift = S.statements.filter(q => q.state === 'missing');
  const off = S.statements.filter(q => q.state === 'near' && q.bills.some(b => b.t >= from && b.t <= to)), over = sum(off.map(q => Math.max(0, q.diff))), under = sum(off.map(q => Math.max(0, -q.diff)));
  const last = reviewMonths().at(-1);
  return [
    h('div', { class: 'kpis' },
      kpi(inc ? (lookingAt() ? 'Came in, not income' : 'Income') : 'Spent', money(whole), `${day(from)} to ${day(to)}`, 'hero'),
      kpi('Per month', money(whole / months), inc ? delta(got, wasIn, false) : delta(spent, was)),
      ...(f.cats && !(inc ? spent : got) ? [] : [inc ? kpi('Spent', money(spent), delta(spent, was)) : kpi('Income', money(got), delta(got, wasIn, false)),
      have && kpi('You have now', money(have.total), h('button', { type: 'button', class: 'link', onclick: () => go('accounts') }, `bank and savings, on ${day(have.end)}`))]),
      !inc && kpi('Recurring now', money(sum(live.map(r => r.perMonth))), h('button', { type: 'button', class: 'link', onclick: () => go('recurring') }, `a month, ${count(live.length, 'payment')}`))),
    last && !f.cats && !f.payee && notice(`review-${last}`, {}, `${SCALES.month.label(last)} is complete: what was different, and what deserves a look.`, h('button', { type: 'button', class: 'link', onclick: () => { S.reviewed = last; go('review'); } }, 'Read the review')),
    blank.length > 0 && notice('blank', {}, `${count(blank.length, 'payment')} worth ${money(sum(blank.map(x => x.abs)))} ${blank.length === 1 ? 'has' : 'have'} no category yet.`, h('button', { type: 'button', class: 'link', onclick: () => { const d = blank.some(x => x.out === !inc) ? S.dir : inc ? 'out' : 'in'; if (d !== S.dir) turn(d); S.todo = 'none'; go('sort'); } }, 'Categorize them')),
    inc && back.length > 0 && notice('back', {}, `Not counted as income: ${money(sum(back.map(x => x.abs)))} that was already yours or is borrowed, such as savings coming back.`, h('button', { type: 'button', class: 'link', onclick: () => setFilter({ returned: true }) }, 'Count it')),
    !inc && saved.length > 0 && notice('saved', {}, `Not counted as spending: ${money(sum(saved.map(x => x.abs)))} moved to savings or your own accounts.`, h('button', { type: 'button', class: 'link', onclick: () => setFilter({ savings: true }) }, 'Count it')),
    !inc && listed.length > 0 && notice('listed', {}, `${money(sum(listed.map(x => x.abs)))} of card bills is left out, because your card statements list what is inside them.`, h('button', { type: 'button', class: 'link', onclick: () => setFilter({ cards: true }) }, 'Count it anyway')),
    !inc && lump.length > 0 && !S.f.cats && notice('lump', {}, `${money(sum(lump.map(x => x.abs)))} is card bills with no statement${S.statements.length ? ' yet' : ', paid as lump sums. Add your card statements to see what is inside them'}.`, h('button', { type: 'button', class: 'link', onclick: () => (S.statements.length ? go('cards') : $('file').click()) }, S.statements.length ? 'See which ones' : 'Add card statements')),
    !inc && off.length > 0 && !f.payee && (!f.cats || f.cats.has('cards')) && notice('off', { alert: true }, h('span', { 'aria-hidden': true }, '⚠'), `${count(off.length, 'card bill')} ${off.length === 1 ? 'does' : 'do'} not add up to ${off.length === 1 ? 'its' : 'their'} statement: ${[over && `${money(over)} was charged but not listed`, under && `${money(under)} was listed but not charged`].filter(Boolean).join(', ')}.`, h('button', { type: 'button', class: 'link', onclick: () => { S.cardsShow = 'off'; go('cards'); } }, 'See the differences')),
    !inc && adrift.length > 0 && notice('adrift', { alert: true }, `${count(adrift.length, 'card statement')} worth ${money(sum(adrift.map(q => q.total)))} could not be matched to a card bill, so that money may be counted twice.`, h('button', { type: 'button', class: 'link', onclick: () => go('cards') }, 'Match it')),
    tuckedLine(),
    card('time', inc ? 'Income over time' : 'Spending over time', S.scale === 'week' ? null : `Click a ${S.scale} to zoom in`, {
      tools: [seg('Period', [['week', 'Week'], ['month', 'Month'], ['quarter', 'Quarter'], ['year', 'Year']], S.scale, x => { S.scale = x; })],
      chart: () => h('div', {}, legend(series, { hidden: S.hidden, toggle: toggleSeries }), plot({ name: inc ? 'Income over time' : 'Spending over time', columns: bs, series: shown, fmt: money, axis, onPick: S.scale === 'week' ? null : zoom, likely: S.hidden.size ? null : likelyEnd(main, bs) })),
      table: () => matrixTable(SCALES[S.scale].name, bs, shown),
    }),
    h('div', { class: 'two' },
      card('cats', inc ? 'Where it comes from' : 'Where it goes', { group: 'Click to look inside', category: 'Click a category to see only that', payee: 'Payees in this category' }[level], {
        tools: [up && h('button', { type: 'button', class: 'btn', onclick: () => { S.hidden.clear(); setFilter(up); } }, '← Back'), inc && h('button', { type: 'button', class: 'btn', title: 'Each source, when it usually comes, and what changed', onclick: () => go('income') }, 'Each source'), seg('Show as', [['bars', 'Bars'], ['pie', 'Pie']], S.catsAs, x => { S.catsAs = x; S.tables.delete('cats'); })],
        chart: () => (S.catsAs === 'pie' ? pie({ name: inc ? 'Where it comes from' : 'Where it goes', parts: level === 'payee' ? seriesFrom(main, 'payee', S.scale, bs) : series, fmt: money, onPick: goTo(level) })
          : h('div', { class: 'bars' }, cats.slice(0, 25).map(c => h('button', { type: 'button', class: 'bar', onclick: () => setFilter(c.go),
            onpointermove: e => showTip(e.clientX, e.clientY, c.name, [{ name: 'Total', value: money(c.total), color: c.color }, { name: 'Share', value: `${(c.total / whole * 100).toFixed(1)}%` }, { name: 'Per month', value: money(c.total / months) }, { name: 'Payments', value: c.n.toLocaleString('en') }]), onpointerleave: hideTip },
            h('span', { class: 'nm' }, bdi(c.name)), h('span', { class: 'tr' }, h('span', { class: 'fill w', style: { width: `${c.total / cats[0].total * 100}%`, background: c.color } }), h('span', { class: 'num' }, money(c.total))))), cats.length > 25 && h('p', { class: 'muted' }, `and ${cats.length - 25} more, in the table`))),
        table: () => h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, single ? 'Payee' : 'Category'), ['Payments', 'Per month', 'Share', 'Total'].map(t => h('th', { class: 'num' }, t)))), h('tbody', {}, cats.map(c => h('tr', { class: 'row' }, h('td', {}, bdi(c.name)), h('td', { class: 'num' }, c.n), h('td', { class: 'num' }, money(c.total / months)), h('td', { class: 'num' }, `${(c.total / whole * 100).toFixed(1)}%`), h('td', { class: 'num' }, money(c.total)))))),
      }),
      inc ? savingsFlow(v) : card('look', 'Worth a look', null, { chart: () => {
        const list = insights(spend, S.recurring.filter(matchesRecurring), { start: v.from, end: v.to }, money);
        const rich = t => (Array.isArray(t) ? t.map(p => (p.name ? bdi(p.name) : p)) : t);
        return list.length ? h('ul', { class: 'insights' }, list.map(i => h('li', {}, h('span', { class: `ic ${i.tone}`, 'aria-hidden': true }, { up: '↑', down: '↓', note: '•' }[i.tone]), h('div', {}, h('button', { type: 'button', class: 'link', onclick: () => setFilter(i.go) }, rich(i.title)), h('p', {}, rich(i.text)))))) : h('p', { class: 'muted' }, 'Nothing stands out in this selection.');
      } })),
    inc && returning.length > 0 && card('back', 'Back from savings, loans and your own accounts', 'If one of these is real income, change its category. Dashed ones are guesses.', { chart: () => h('div', {}, txTable(returning.slice(0, S.limit)), showMore(returning.length)) }),
    income.length > 0 && !f.cats && card('flow', 'Income against spending', `Click a ${S.scale} to see what changed`, {
      tools: [h('button', { type: 'button', class: 'btn', onclick: () => openFlow() }, 'Open cash flow')],
      chart: () => flowChart(flowOf(v, S.scale), { scale: S.scale, height: 260, onPick: b => openFlow(b.key) }),
    }),
  ];
}
