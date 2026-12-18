// The Cash flow tab: income against spending.
import { DAY, SCALES, cashFlow, day, drivers, monthFrom, sum } from '../../analyze.js';
import { legend, plot } from '../../charts.js';
import { bdi, h } from '../../dom.js';
import { CATEGORIES } from '../../lexicon.js';
import { counted, earned, matches, setFilter } from '../filter.js';
import { nothing, renderView } from '../frame.js';
import { notice, tuckedLine } from '../notices.js';
import { S, axis, count, money } from '../state.js';
import { SPLITS, card, groupIds, seg, seriesFrom, showMore } from '../ui.js';

/** Income against spending for the period. The category filter is left out: without both sides there is nothing to compare. */
export function flowOf(v, scale) {
  const f = { ...S.f, cats: null }, rows = S.tx.filter(x => x.t <= v.to && matches(x, f));
  return cashFlow(rows.filter(x => earned(x, null)), rows.filter(x => counted(x, null)), scale, { start: S.start, from: v.from, to: v.to });
}
const IN = 'color-mix(in srgb, var(--good) 62%, var(--surface))';
const signed = n => `${n > 0 ? '+' : ''}${money(n)}`;
const better = n => (Math.abs(n) < 0.5 ? null : n > 0 ? 'down' : 'up'); // the class names say how spending moved: "down" is the good one
const leftWord = n => (n < 0 ? 'Overspent' : 'Left over');

/** show: 'both' income up and spending down, 'net' what was left, 'run' the running total. */
export function flowChart(flow, { show = 'both', split = 'none', scale, height = 320, onPick, selected }) {
  const { steps } = flow, col = f => steps.map(f), over = col(x => x.net < 0);
  const ins = { id: 'in', name: 'Income', color: IN, values: col(x => x.in) };
  const net = { id: 'net', name: 'Left over', color: 'var(--ink)', values: col(x => x.net), line: true };
  const tip = i => { const x = steps[i], was = flow.versus(x, 'before'); return [{ name: 'Income', value: money(x.in), color: IN }, { name: 'Spending', value: money(x.out), color: 'var(--s0)' }, { name: leftWord(x.net), value: money(Math.abs(x.net)), color: x.net < 0 ? 'var(--bad)' : 'var(--good)' }, ...(x.full && was?.full ? [{ name: 'Against the step before', value: signed(x.net - was.net) }] : []), { name: 'Running total', value: money(x.run) }, ...(x.full ? [] : [{ name: 'Only part of this step is covered', value: '' }])]; };
  const common = { columns: steps.map(x => (x.full ? x : { ...x, partial: true, running: x.end > S.end })), fmt: money, axis, height, onPick, tip, selected };
  const red = { id: 'beyond', name: 'Overspent', color: 'var(--bad)' };
  if (show === 'net') {
    const up = { id: 'left', name: 'Left over', color: IN, values: col(x => Math.max(0, x.net)) }, down = { ...red, values: col(x => Math.max(0, -x.net)) };
    return h('div', {}, legend([up, down]), plot({ ...common, name: 'What was left over', series: [up], down: [down], labels: i => axis(Math.round(steps[i].net)) }));
  }
  if (show === 'run') return h('div', {}, legend([{ ...net, name: 'Running total' }, over.some(Boolean) && { ...red, name: 'Overspent in this step', color: 'color-mix(in srgb, var(--bad) 25%, var(--surface))' }].filter(Boolean)), plot({ ...common, name: 'Running total of what was left over', kind: 'lines', series: [{ ...net, values: col(x => x.run), width: 3 }], shade: over }));
  if (split === 'none') {
    // The part of spending that income did not pay for is red.
    const paid = { id: 'paid', name: 'Spending', color: 'var(--s0)', values: col(x => Math.min(x.in, x.out)) }, beyond = { ...red, name: 'Spent beyond income', values: col(x => Math.max(0, -x.net)) };
    return h('div', {}, legend([ins, paid, over.some(Boolean) && beyond, net].filter(Boolean)), plot({ ...common, name: 'Income against spending', series: [ins], down: [paid, beyond], line: net }));
  }
  const inside = split === 'income', rows = steps.flatMap(x => (inside ? x.ins : x.outs)), parts = seriesFrom(rows, inside ? 'category' : split, scale, steps);
  const other = { id: 'out', name: 'Spending', color: 'var(--s0)', values: col(x => x.out) };
  return h('div', {}, legend([...(inside ? [...parts, other] : [ins, ...parts]), net, over.some(Boolean) && { ...red, color: 'color-mix(in srgb, var(--bad) 25%, var(--surface))' }].filter(Boolean)),
    plot({ ...common, name: 'Income against spending', series: inside ? parts : [ins], down: inside ? [other] : parts, line: net, shade: over,
      tip: i => [...parts.filter(p => p.values[i]).sort((a, b) => b.values[i] - a.values[i]).map(p => ({ name: p.name, value: money(p.values[i]), color: p.color })), ...tip(i)] }));
}

/** The day of the month the salary arrives from, when it is regular enough to say. */
function payday() {
  const days = S.tx.filter(x => x.cat === 'salary' && !x.out).map(x => new Date(x.t).getUTCDate()).sort((a, b) => a - b);
  const at = q => days[Math.floor((days.length - 1) * q)];
  return days.length > 2 && at(0.95) - at(0.05) <= 8 && at(0.05) > 1 && at(0.05) <= 28 ? at(0.05) : null;
}

export function flowView(v) {
  const o = S.flow, scale = o.scale === 'month' ? (o.start > 1 ? monthFrom(o.start) : 'month') : o.scale, word = (SCALES[o.scale].name).toLowerCase();
  const flow = flowOf(v, scale), { steps, full } = flow;
  if (!steps.some(x => x.in || x.out)) return nothing();
  const ins = sum(steps.map(x => x.in)), outs = sum(steps.map(x => x.out)), net = ins - outs, over = full.filter(x => x.net < 0), best = [...full].sort((a, b) => b.net - a.net);
  const i = Math.max(0, steps.findIndex(x => x.key === o.at) >= 0 ? steps.findIndex(x => x.key === o.at) : full.length ? steps.indexOf(full.at(-1)) : steps.length - 1), now = steps[i];
  const choose = x => { o.at = x.key; renderView(); };
  const pick = (label, key, opts) => h('label', { class: 'muted' }, `${label} `, h('select', { class: 'field', 'data-flow': key, onchange: e => { o[key] = key === 'start' ? +e.target.value : e.target.value; if (key === 'start') o.at = null; renderView(); document.querySelector(`[data-flow="${key}"]`)?.focus(); } }, opts.map(([id, n]) => h('option', { value: id, selected: id === o[key] }, n))));
  const kpi = (label, value, sub, cls) => h('div', { class: `kpi ${cls || ''}` }, h('div', { class: 'muted' }, label), h('div', { class: 'v' }, value), h('div', { class: 'd' }, sub));
  const jump = x => h('button', { type: 'button', class: 'link', onclick: () => choose(x) }, x.label), pay = payday();
  const years = (v.to - S.start) / DAY > 366;
  if (o.versus === 'year' && !years) o.versus = 'before';

  /* what changed */
  const then = flow.versus(now, o.versus), dim = ['none', 'income'].includes(o.split) ? 'category' : o.split, { of, title } = SPLITS[dim];
  const all = then ? drivers(now, then, of) : [], top = all.slice(0, 9), rest = all.slice(9), widest = Math.max(1, ...top.map(d => Math.abs(d.effect)));
  const against = o.versus === 'mean' ? `an average ${word}` : then?.label, moved = then ? now.net - then.net : 0;
  const see = patch => { S.dir = 'out'; S.txAll = true; S.tab = 'tx'; setFilter({ cats: null, ...patch, from: Math.max(now.key, v.from), to: Math.min(now.end, v.to) }); scrollTo(0, 0); };
  const open = d => ({ group: () => see({ cats: groupIds(d.id) }), category: () => see({ cats: [d.id] }), payee: () => see({ payee: d.id }) })[dim];
  const driver = (name, effect, text, click) => h(click ? 'button' : 'div', { class: 'driver', ...(click ? { type: 'button', title: 'See these payments', onclick: click } : {}) }, h('span', { class: 'nm' }, bdi(name)),
    h('span', { class: 'mid' }, h('i', { class: effect < 0 ? 'neg' : 'pos', style: { width: `${Math.min(1, Math.abs(effect) / widest) * 50}%` } })), h('span', { class: `num ${better(effect) || ''}` }, signed(effect)), h('span', { class: 'muted' }, text));
  const say = d => `${money(Math.abs(d.now - d.then))} ${d.now > d.then ? 'more' : 'less'} ${d.side === 'in' ? 'came in' : 'spent'}, ${money(d.then)} → ${money(d.now)}`;

  /* the table */
  const showSaved = !S.f.savings && !S.f.returned, saved = new Map();
  if (showSaved) { const keyOf = (SCALES[scale] ?? scale).of, f = { ...S.f, cats: null }; for (const x of S.tx) if (x.t >= v.from && x.t <= v.to && matches(x, f)) { const n = x.out && CATEGORIES[x.cat].group === 'savings' && x.cat !== 'own' ? x.abs : x.cat === 'drawn' ? -x.abs : 0; if (n) saved.set(keyOf(x.t), (saved.get(keyOf(x.t)) || 0) + n); } }
  const rows = [...steps].reverse().filter(x => o.only !== 'over' || x.net < 0), peak = Math.max(1, ...steps.map(x => Math.abs(x.net)));
  const diff = x => { const w = flow.versus(x, o.versus); return w?.full && x.full ? x.net - w.net : null; };
  const total = f => sum(steps.map(f));
  return [
    h('div', { class: 'kpis' },
      kpi(net < 0 ? 'Overspent in total' : 'Left over in total', h('span', { class: net < 0 ? 'up' : null }, money(Math.abs(net))), `${day(v.from)} to ${day(v.to)}${ins ? `, ${Math.round(net / ins * 100)}% of income` : ''}`, 'hero'),
      kpi('Income', money(ins), full.length ? `${money(sum(full.map(x => x.in)) / full.length)} in an average ${word}` : ''),
      kpi('Spending', money(outs), full.length ? `${money(sum(full.map(x => x.out)) / full.length)} in an average ${word}` : ''),
      kpi('Spent more than came in', `${over.length} of ${full.length}`, over.length ? `${money(-sum(over.map(x => x.net)))} beyond income` : `not in any full ${word}`),
      best.length > 1 && kpi('Best and worst', h('span', { class: 'pair' }, h('span', {}, signed(best[0].net)), h('span', { class: best.at(-1).net < 0 ? 'up' : null }, signed(best.at(-1).net))), h('span', {}, jump(best[0]), ' · ', jump(best.at(-1))))),
    S.f.cats && notice('filter', {}, 'The category filter is not used here, because income against spending needs both sides.', h('button', { type: 'button', class: 'link', onclick: () => setFilter({ cats: null }) }, 'Remove it')),
    tuckedLine(),
    card('flow', { both: 'Income against spending', net: 'What was left over', run: 'Running total' }[o.show], `${{ both: 'Income above the line, spending below it', net: `Income minus spending in each ${word}`, run: 'What was left over, added up from the start of the period' }[o.show]}. Click a ${word} to see what changed`, {
      tools: [seg('Show', [['both', 'In and out'], ['net', 'Left over'], ['run', 'Running total']], o.show, x => { o.show = x; }), seg('Period', [['week', 'Week'], ['month', 'Month'], ['quarter', 'Quarter'], ['half', 'Half year'], ['year', 'Year']], o.scale, x => { o.scale = x; o.at = null; }),
        o.scale === 'month' && pick('Month starts on', 'start', Array.from({ length: 28 }, (_, k) => [k + 1, `${k + 1}${k + 1 === pay ? ' (payday)' : ''}`])),
        pick('Split', 'split', [['none', 'Nothing'], ['group', 'Spending by group'], ['category', 'Spending by category'], ['regular', 'Spending, repeating or not'], ['method', 'Spending by payment type'], ...(S.statements.length ? [['card', 'Spending by card']] : []), ['payee', 'Spending by payee'], ['income', 'Income by category']])],
      chart: () => flowChart(flow, { show: o.show, split: o.split, scale, onPick: choose, selected: i, height: 340 }),
    }),
    card('why', `What changed in ${now.label}`, now.full ? null : `Only part of this ${word} is in the data or the period, so it is not a fair comparison`, {
      tools: [h('button', { type: 'button', class: 'btn', 'aria-label': `Earlier ${word}`, disabled: i === 0, onclick: () => choose(steps[i - 1]) }, '←'), h('button', { type: 'button', class: 'btn', 'aria-label': `Later ${word}`, disabled: i === steps.length - 1, onclick: () => choose(steps[i + 1]) }, '→'),
        seg('Compare with', [['before', `${SCALES[o.scale].name} before`], ...(years ? [['year', 'A year earlier']] : []), ['mean', 'Average']], o.versus, x => { o.versus = x; }), h('button', { type: 'button', class: 'btn', onclick: () => see({}) }, 'See the payments')],
      chart: () => h('div', {},
        h('div', { class: 'figs' }, [['Income', now.in, then?.in, 1], ['Spending', now.out, then?.out, -1], [leftWord(now.net), now.net, then?.net, 1]].map(([name, n, was, good], k) => h('div', { class: k === 2 && n < 0 ? 'bad' : null }, h('div', { class: 'muted' }, name), h('strong', {}, money(k === 2 ? Math.abs(n) : n)), was !== undefined && h('div', { class: 'muted' }, h('span', { class: better((n - was) * good) }, signed(n - was)), ` against ${money(was)}`)))),
        !then ? h('p', { class: 'muted' }, { year: 'There is no data for the same time a year earlier.', before: 'There is nothing earlier to compare with.', mean: `There are not enough full ${word}s for an average.` }[o.versus])
          : !all.length ? h('p', { class: 'muted' }, `The same as ${against}.`)
            : [h('p', { class: 'lead' }, Math.abs(moved) < 0.5 ? `As much was left as in ${against}, but not for the same reasons:` : `${money(Math.abs(moved))} ${moved > 0 ? 'better' : 'worse'} than ${against}, because of:`),
              then.full ? null : h('p', { class: 'muted' }, `${then.label} is only partly covered by the data.`),
              h('div', { class: 'drivers' }, top.map(d => driver(title(d.id), d.effect, say(d), open(d))), rest.length > 0 && driver(`${count(rest.length, 'smaller change')}`, sum(rest.map(d => d.effect)), ''))]),
    }),
    card('steps', `${SCALES[o.scale].name} by ${word}`, null, {
      tools: [seg('Show', [['all', 'All'], ['over', `Overspent (${steps.filter(x => x.net < 0).length})`]], o.only, x => { o.only = x; S.limit = 100; })],
      chart: () => h('div', {}, h('div', { class: 'scroll' }, h('table', { class: 'steps' },
        h('thead', {}, h('tr', {}, h('th', {}, SCALES[o.scale].name), ['Income', 'Spending'].map(t => h('th', { class: 'num' }, t)), h('th', { class: 'num' }, 'Left over'), h('th', { 'aria-hidden': true }), h('th', { class: 'num' }, 'Income spent'), h('th', { class: 'num' }, { before: `Against ${word} before`, year: 'Against a year earlier', mean: 'Against average' }[o.versus]), saved.size > 0 && h('th', { class: 'num', title: 'Moved to savings, minus what came back. Not part of income or spending.' }, 'To savings'), h('th', { class: 'num' }, 'Running total'))),
        h('tbody', {}, rows.slice(0, S.limit).map(x => { const d = diff(x), put = saved.get(x.key) || 0; return h('tr', { class: `row ${x.net < 0 ? 'over' : ''} ${x === now ? 'on' : ''}` },
          h('td', {}, h('button', { type: 'button', class: 'link', onclick: () => { choose(x); document.querySelector('[aria-label^="What changed"]')?.scrollIntoView({ block: 'center' }); } }, x.label), !x.full && h('span', { class: 'muted' }, ' part')),
          h('td', { class: 'num' }, money(x.in)), h('td', { class: 'num' }, money(x.out)), h('td', { class: `num ${x.net < 0 ? 'up' : ''}` }, h('b', {}, money(x.net))),
          h('td', { class: 'mini' }, h('span', { class: 'mid' }, h('i', { class: x.net < 0 ? 'neg' : 'pos', style: { width: `${Math.abs(x.net) / peak * 50}%` } }))),
          h('td', { class: 'num' }, x.in ? `${Math.round(x.out / x.in * 100)}%` : '–'), h('td', { class: 'num' }, d === null ? h('span', { class: 'muted' }, '–') : h('span', { class: better(d) }, signed(d))),
          saved.size > 0 && h('td', { class: 'num' }, put ? signed(put) : '–'), h('td', { class: `num ${x.run < 0 ? 'up' : ''}` }, money(x.run))); })),
        o.only === 'all' && h('tfoot', {}, h('tr', {}, h('td', {}, 'Total'), h('td', { class: 'num' }, money(total(x => x.in))), h('td', { class: 'num' }, money(total(x => x.out))), h('td', { class: `num ${net < 0 ? 'up' : ''}` }, money(net)), h('td', {}), h('td', { class: 'num' }, ins ? `${Math.round(outs / ins * 100)}%` : '–'), h('td', {}), saved.size > 0 && h('td', { class: 'num' }, signed(sum([...saved.values()]))), h('td', {}))))),
        !rows.length && h('p', { class: 'muted' }, `No ${word} where you spent more than came in.`), showMore(rows.length)),
    }),
  ];
}
