// The Review tab: one month on one page. What it came to, why, and what deserves a look.
import { valueOn, balanceOn, KINDS } from '../../accounts.js';
import { DAY, SCALES, day, sum } from '../../analyze.js';
import { bdi, h } from '../../dom.js';
import { CATEGORIES } from '../../lexicon.js';
import { isEarned, isSpent } from '../../reconcile.js';
import { fullMonths, reviewMonth } from '../../review.js';
import { setFilter } from '../filter.js';
import { openFlow, renderView } from '../frame.js';
import { S, count, money } from '../state.js';
import { card } from '../ui.js';
import { abroadOn } from './accounts.js';

export const reviewMonths = () => fullMonths(S.start, S.end);
/** Bank and savings at the end of a day, for accounts whose value is known. */
const haveOn = t => sum(S.banks.map(b => balanceOn(b.rows, t) ?? 0)) + sum(S.accounts.map(a => (valueOn(a, t) ?? 0) * (KINDS[a.kind].owed ? -1 : 1))) + S.foreign.reduce((n, a) => n + (abroadOn(t, [a]) ?? 0), 0);
const cents = n => money(n, Math.abs(n) < 1000 ? 2 : 0);

export function reviewView() {
  const months = reviewMonths();
  if (!months.length) return [h('section', { class: 'card' }, h('p', {}, 'A review needs at least one whole month of data.'))];
  const i = months.includes(S.reviewed) ? months.indexOf(S.reviewed) : months.length - 1, key = months[i], name = SCALES.month.label(key);
  const r = reviewMonth(S.tx.filter(isEarned), S.tx.filter(isSpent), key, S.start), u = r.usual;
  const step = n => { S.reviewed = months[i + n]; renderView(); document.querySelector(`[data-step="${n}"]`)?.focus(); };
  // Nothing that month (a trip, or a payment that did not come): show the months it is compared with.
  const see = (patch, none) => { S.dir = 'out'; S.txAll = true; S.tab = 'tx'; setFilter({ cats: null, payee: null, q: '', min: '', max: '', ...patch, period: 'custom', from: none ? r.since : key, to: Math.min(r.end, S.end) }); scrollTo(0, 0); };
  const kpi = (label, value, sub, cls) => h('div', { class: `kpi ${cls || ''}` }, h('div', { class: 'muted' }, label), h('div', { class: 'v' }, value), h('div', { class: 'd' }, sub));
  const against = (now, was, more) => (!u || Math.abs(now - was) < 1 ? (u ? 'as usual' : 'no earlier month to compare with') : h('span', {}, h('span', { class: (now > was) === more ? 'down' : 'up' }, `${money(Math.abs(now - was))} ${now > was ? 'more' : 'less'}`), ' than usual'));
  const who = (p, none) => h('button', { type: 'button', class: 'link', onclick: () => see({ payee: p.id }, none) }, bdi(p.name));
  const item = (tone, title, text) => h('li', {}, h('span', { class: `ic ${tone}`, 'aria-hidden': true }, { up: '↑', down: '↓', note: '•' }[tone]), h('div', {}, title, h('p', {}, text)));

  const look = [
    ...r.missing.filter(m => !m.out).map(m => item('up', h('span', {}, who(m.payee, true), ' did not come'), `Usually ${money(m.typical)}, expected around ${day(m.due)}.`)),
    ...r.doubles.map(([a, b]) => item('up', h('span', {}, who(b.payee), `: ${cents(b.abs)} twice`), a.t === b.t ? `Both on ${day(a.t)}. It never charged the same amount twice before.` : `On ${day(a.t)} and ${day(b.t)}. It never charged the same amount twice before.`)),
    ...r.prices.filter(p => p.out).map(p => item(p.to > p.from ? 'up' : 'down', h('span', {}, who(p.payee), p.to > p.from ? ' went up' : ' went down'), `From ${cents(p.from)} to ${cents(p.to)}, about ${money(Math.abs(p.year))} ${p.to > p.from ? 'more' : 'less'} a year.`)),
    ...r.prices.filter(p => !p.out).map(p => item(p.to > p.from ? 'down' : 'up', h('span', {}, who(p.payee), p.to > p.from ? ' paid more' : ' paid less'), `${money(p.to)}, usually ${money(p.from)}.`)),
    ...r.large.slice(0, 4).map(l => item('note', h('span', {}, who(l.x.payee), `: unusually large, ${money(l.x.abs)}`), `On ${day(l.x.t)}. A typical payment there is ${money(l.usual)}.`)),
    ...r.first.slice(0, 4).map(f => item('note', h('span', {}, who(f.payee), `: first time, ${money(f.total)}`), `${CATEGORIES[f.cat].name}${f.n > 1 ? `, ${count(f.n, 'payment')}` : ''}.`)),
    ...r.missing.filter(m => m.out).map(m => item('note', h('span', {}, who(m.payee, true), ' was not paid'), `Usually ${cents(m.typical)}, expected around ${day(m.due)}. Cancelled, late, or paid another way?`)),
  ];
  const gains = S.tx.filter(x => x.cat === 'returns' && !x.out && x.t >= key && x.t <= r.end), hadData = key - DAY >= S.start;
  const was = hadData ? haveOn(key - DAY) : null, now = haveOn(r.end), known = S.banks.some(b => b.balance);
  const widest = Math.max(1, ...r.changes.map(c => Math.abs(c.diff)));
  return [
    h('div', { class: 'stepper' }, h('button', { type: 'button', class: 'btn', 'data-step': -1, 'aria-label': 'Earlier month', disabled: i === 0, onclick: () => step(-1) }, '←'), h('h2', {}, name), h('button', { type: 'button', class: 'btn', 'data-step': 1, 'aria-label': 'Later month', disabled: i === months.length - 1, onclick: () => step(1) }, '→'),
      h('span', { class: 'muted' }, u ? `“Usual” is the average of the ${count(u.months, 'full month')} before it. The filters above do not change this page.` : 'This is the first full month, so there is nothing to compare it with.')),
    h('div', { class: 'kpis' },
      kpi(r.kept < 0 ? 'Overspent' : 'Kept', h('span', { class: r.kept < 0 ? 'up' : null }, money(Math.abs(r.kept))), r.got ? `${Math.round(r.kept / r.got * 100)}% of income` : 'no income this month', 'hero'),
      kpi('Spent', money(r.spent), against(r.spent, u?.spent, false)), kpi('Came in', money(r.got), against(r.got, u?.got, true)),
      known && kpi('You had at the end', money(now), was === null ? `on ${day(r.end)}` : h('span', {}, h('span', { class: now >= was ? 'down' : 'up' }, `${now >= was ? '+' : ''}${money(now - was)}`), ' over the month')),
      gains.length > 0 && kpi('Gained', money(sum(gains.map(x => x.abs))), 'interest and investment gains')),
    r.fewCards && h('div', { class: 'notice alert' }, `Far fewer card purchases than usual. If the card statement with ${name}’s purchases is not added yet, this month looks cheaper than it was.`),
      card('look', 'Worth a look', look.length ? 'Click a name to see its payments' : null, { chart: () => (look.length ? h('ul', { class: 'insights' }, look) : h('p', { class: 'muted' }, 'Nothing unusual: no price changes, double charges, missing payments or unusually large ones.')) }),
      card('why', 'What was different', u ? 'Categories that moved, against a usual month' : null, { tools: [h('button', { type: 'button', class: 'btn', onclick: () => { S.scale = 'month'; openFlow(key); } }, 'Every change')], chart: () => (r.changes.length ? h('div', { class: 'drivers' }, r.changes.slice(0, 8).map(c => h('button', { type: 'button', class: 'driver', title: 'See these payments', onclick: () => see({ cats: [c.cat] }, !c.now) },
        h('span', { class: 'nm' }, bdi(CATEGORIES[c.cat].name)), h('span', { class: 'mid' }, h('i', { class: c.diff > 0 ? 'neg' : 'pos', style: { width: `${Math.abs(c.diff) / widest * 50}%` } })), h('span', { class: `num ${c.diff > 0 ? 'up' : 'down'}` }, `${c.diff > 0 ? '+' : ''}${money(c.diff)}`),
        h('span', { class: 'muted' }, `${money(c.was)} → ${money(c.now)}, mostly `, bdi(c.payee.name))))) : h('p', { class: 'muted' }, u ? 'Every category was close to its usual amount.' : 'Nothing to compare with yet.')) }),
    card('big', 'Biggest payments', null, { tools: [h('button', { type: 'button', class: 'btn', onclick: () => see({}) }, 'All payments')], chart: () => h('div', { class: 'scroll' }, h('table', {}, h('tbody', {}, r.biggest.map(x => h('tr', { class: 'row' }, h('td', { class: 'when' }, day(x.t)), h('td', { class: 'grow' }, bdi(x.payee.name)), h('td', {}, CATEGORIES[x.cat].name), h('td', { class: 'num' }, money(x.abs)))))) ) }),
  ];
}
