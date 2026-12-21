// The page around the views: filters, categories, tabs, buttons.
import { outsideSwitch } from './outside.js';
import { day, groupBy, sum } from '../analyze.js';
import { demoSheet } from '../demo.js';
import { bdi, h, hideTip } from '../dom.js';
import { groupChecks } from '../enrich.js';
import { CATEGORIES, GROUPS } from '../lexicon.js';
import { detectLayout } from '../table.js';
import { pickImport } from './backup.js';
import { hasRules } from './choices.js';
import { clearFiles, rebuild } from './data.js';
import { counted, earned, matches, range, setFilter, side, slice, turn } from './filter.js';
import { openImport } from './import-check.js';
import { openExport } from './export.js';
import { catDot, categoriesFor, dot } from './picker.js';
import { $, S, axis, count, iso, noFilters } from './state.js';
import { unsure } from './ui.js';
import { cardsView } from './views/cards.js';
import { categorize } from './views/categorize.js';
import { explore } from './views/explore.js';
import { flowView } from './views/flow.js';
import { incomeView } from './views/income.js';
import { accountsView } from './views/accounts.js';
import { investmentsView } from './views/investments.js';
import { overview } from './views/overview.js';
import { payees } from './views/payees.js';
import { recurringView } from './views/recurring.js';
import { reviewView } from './views/review.js';
import { transactions } from './views/transactions.js';
import { years } from './views/years.js';

const VIEWS = { overview: ['Overview', overview], review: ['Review', reviewView], flow: ['Cash flow', flowView], income: ['Income', incomeView], accounts: ['Accounts', accountsView], investments: ['Investments', investmentsView], years: ['Compare years', years], explore: ['Explore', explore], payees: ['Payees', payees], recurring: ['Recurring', recurringView], cards: ['Cards', cardsView], tx: ['Transactions', transactions], sort: ['Categorize', categorize] };

export const nothing = () => [h('section', { class: 'card' }, h('p', {}, 'Nothing matches these filters. '), h('button', { type: 'button', class: 'btn more', onclick: () => resetFilters() }, 'Reset filters'))];
const resetFilters = () => { S.f = noFilters(); S.scale = 'month'; S.zoomedFrom = null; render(); };
export const openFlow = (at = null) => { if (S.flow.scale !== S.scale) S.flow.scale = S.scale; S.flow.start = 1; S.flow.at = at; go('flow'); };
// The Income tab is about income, so the switch goes there too.
export const go = tab => { S.tab = tab; S.limit = 100; if (tab === 'income' && S.dir !== 'in') turn('in', false); else renderView(); scrollTo(0, 0); };

function filterBar() {
  const f = S.f, ys = [];
  for (let y = new Date(S.end).getUTCFullYear(); y >= new Date(S.start).getUTCFullYear(); y--) ys.push([`y${y}`, String(y)]);
  let typing;
  const later = fn => e => { clearTimeout(typing); const v = e.target.value; typing = setTimeout(() => { fn(v); S.limit = 100; renderView(); }, 150); };
  // Browsers report a date after every key. Wait for a believable year, and leave the field alone meanwhile.
  const pickDate = k => e => { const t = e.target.value ? Date.parse(e.target.value) : null; clearTimeout(typing); if (t !== null && !(t >= Date.UTC(1970, 0, 1))) return; typing = setTimeout(() => { S.f[k] = t; S.limit = 100; renderView(); }, 250); };
  return h('div', { class: 'filters', role: 'search', 'aria-label': 'Filters' },
    h('select', { class: 'field', 'aria-label': 'Period', onchange: e => { const [from, to] = range(); const p = e.target.value; setFilter(p === 'custom' ? { from, to: Math.min(to, S.end) } : { period: p, from: null, to: null }); } },
      [['36', 'Last 3 years'], ['24', 'Last 2 years'], ['12', 'Last 12 months'], ['6', 'Last 6 months'], ['3', 'Last 3 months'], ...ys, ['all', 'Everything'], ['custom', 'Custom dates']].map(([v, n]) => h('option', { value: v, selected: v === f.period }, n))),
    f.period === 'custom' && ['from', 'to'].map(k => h('input', { type: 'date', class: 'field', 'aria-label': k === 'from' ? 'From date' : 'To date', value: iso(f[k] ?? (k === 'from' ? S.start : S.end)), min: iso(S.start), max: iso(S.end), onchange: pickDate(k) })),
    h('input', { type: 'search', class: 'field search', dir: 'auto', placeholder: 'Search payee, note, reference', 'aria-label': 'Search', value: f.q, oninput: later(v => { f.q = v; }) }),
    h('input', { type: 'number', class: 'field amt', min: 0, placeholder: 'Min', 'aria-label': 'Smallest amount', value: f.min, oninput: later(v => { f.min = v; }) }),
    h('input', { type: 'number', class: 'field amt', min: 0, placeholder: 'Max', 'aria-label': 'Largest amount', value: f.max, oninput: later(v => { f.max = v; }) }));
}

/**
 * Categories as chips. A click switches to a group, and then to one category inside it; the same click again steps back.
 * "Select several", or holding Shift, Ctrl or Cmd, adds instead of switching.
 */
function categoryBar() {
  const f = S.f, inc = side() === 'in', [from, to] = range(), on = f.cats || new Set(), rest = { ...f, cats: null };
  const rows = groupBy(S.tx.filter(x => x.t >= from && x.t <= to && matches(x, rest)), x => x.cat), known = new Set(S.tx.filter(x => x.out !== inc).map(x => x.cat));
  for (const id of on) known.add(id);
  // Exactly what "Spent" will say after the click.
  const total = ids => { const set = new Set(ids); return sum(ids.flatMap(id => rows.get(id) || []).filter(x => (inc || CATEGORIES[x.cat].group === 'income' ? earned(x, set) : counted(x, set))).map(x => x.abs)); };
  // Income is one group, so its categories are shown right away.
  const groups = inc ? categoriesFor('in').flatMap(([, cats]) => cats.map(c => [c[0], [c[0]]])).filter(([id]) => known.has(id))
    : categoriesFor('both').map(([g, cats]) => [g, cats.map(c => c[0]).filter(id => known.has(id))]).filter(([g, ids]) => ids.length && (g !== 'income' || ids.some(id => on.has(id))));
  const pick = (key, ids) => { S.hidden.clear(); const rows = () => [...document.querySelectorAll('.cats')], at = rows().map(r => r.scrollLeft); setFilter({ cats: ids.length ? ids : null }); rows().forEach((r, i) => { r.scrollLeft = at[i] || 0; }); document.querySelector(`[data-chip="${key}"]`)?.focus({ preventScroll: true }); };
  const adding = e => S.several || e.shiftKey || e.ctrlKey || e.metaKey;
  const without = ids => [...on].filter(id => !ids.includes(id));
  const chip = (key, state, body, amount, click, title) => h('button', { type: 'button', class: 'cat', 'data-chip': key, 'aria-pressed': String(state), title, onclick: click }, body, h('span', { class: 'amt' }, axis(Math.round(amount))));
  const open = groups.filter(([, ids]) => ids.length > 1 && ids.some(id => on.has(id)));
  const off = (text, patch) => h('button', { type: 'button', class: 'chip', title: 'Remove this filter', onclick: () => setFilter(patch) }, bdi(text), '×');
  const changed = f.period !== '36' || f.cats || f.payee || f.q || f.min !== '' || f.max !== '' || f.savings || f.returned || f.cards;
  const both = S.tab === 'tx', way = h('div', { class: 'seg way', role: 'group', 'aria-label': 'Spending or income' }, [...(both ? [['both', 'Both']] : []), ['out', 'Spending'], ['in', 'Income']].map(([v, name]) => h('button', { type: 'button', 'aria-pressed': String(v === (both && S.txAll ? 'both' : S.dir)), onclick: () => { v === 'both' ? turn('out', true) : turn(v, false); document.querySelector('.way [aria-pressed="true"]')?.focus({ preventScroll: true }); } }, name)));
  // Cash flow shows both sides at once, so there is nothing to switch or pick.
  if (S.tab === 'investments') return []; // the reports have dates of their own
  if (['flow', 'accounts', 'review'].includes(S.tab)) return f.payee || changed ? [h('div', { class: 'cats' }, f.payee && off(S.payees.get(f.payee)?.name ?? f.payee, { payee: null }), f.savings && off('Savings counted', { savings: false }), f.returned && off('Returned savings counted', { returned: false }), f.cards && off('Card bills counted', { cards: false }), h('button', { type: 'button', class: 'link', onclick: resetFilters }, 'Reset'))] : [];
  return [
    h('div', { class: 'cats', role: 'group', 'aria-label': 'Category groups' }, side() === S.dir && !['cards', 'recurring', 'income'].includes(S.tab) && way,
      chip('all', !f.cats, 'All', sum([...rows.values()].flat().filter(x => (inc ? earned(x, null) : counted(x, null))).map(x => x.abs)), () => pick('all', [])),
      groups.map(([g, ids]) => {
        const has = ids.filter(id => on.has(id)).length, full = has === ids.length;
        return chip(g, full || (has ? 'mixed' : false), inc ? [catDot(g), bdi(CATEGORIES[g].name)] : [dot(g), GROUPS[g].name], total(ids), e => pick(g, adding(e) ? (full ? without(ids) : [...new Set([...on, ...ids])]) : full && on.size === ids.length ? [] : ids), inc ? (CATEGORIES[g].notSpending && !f.returned ? 'Not counted as income unless you pick it' : null) : g === 'savings' && !f.savings ? 'Not counted as spending unless you pick it' : null);
      }),
      h('button', { type: 'button', class: 'link muted', 'aria-pressed': String(Boolean(S.several)), title: 'You can also hold Shift while clicking', onclick: () => { S.several = !S.several; renderView(); } }, S.several ? 'Done selecting' : 'Select several'),
      f.payee && off(S.payees.get(f.payee)?.name ?? f.payee, { payee: null }), f.savings && off('Savings counted', { savings: false }), f.returned && off('Returned savings counted', { returned: false }), f.cards && off('Card bills counted', { cards: false }),
      changed && h('button', { type: 'button', class: 'link', onclick: resetFilters }, 'Reset')),
    open.length > 0 && h('div', { class: 'cats inside', role: 'group', 'aria-label': 'Categories' }, open.map(([g, ids]) => {
      const has = ids.filter(id => on.has(id)), full = has.length === ids.length, others = without(ids);
      return [open.length > 1 && h('span', { class: 'muted' }, `${GROUPS[g].name}:`), ids.map(id => chip(id, !full && on.has(id), bdi(CATEGORIES[id].name), total([id]), e => {
        const next = full ? [id] : adding(e) ? (on.has(id) ? has.filter(x => x !== id) : [...has, id]) : has.length === 1 && on.has(id) ? ids : [id];
        pick(id, [...others, ...(next.length ? next : ids)]);
      }))];
    })),
  ].filter(Boolean);
}

export function renderTop() {
  const status = $('status'), actions = $('actions');
  const isDark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = h('button', { type: 'button', class: 'btn', onclick: () => { document.documentElement.dataset.theme = isDark ? 'light' : 'dark'; renderTop(); } }, isDark ? 'Light' : 'Dark');
  // Locking is starting again from the password screen.
  const lock = !S.guest && h('button', { type: 'button', class: 'btn', title: 'Close the dashboard until the password is given again', onclick: () => location.reload() }, 'Lock');
  if (!S.sheets.length && !S.reports.length) { status.replaceChildren(S.guest ? 'Nothing is being saved' : ''); actions.replaceChildren(...(S.stuck ? [h('button', { type: 'button', class: 'btn', onclick: clearFiles }, 'Clear')] : []), outsideSwitch() || '', theme, lock || ''); return; }
  const ok = sum(S.sheets.map(x => x.result.check.ok)), total = sum(S.sheets.map(x => x.result.check.total)), skipped = sum(S.sheets.map(x => x.result.skipped.length));
  const bits = S.sheets.length ? [count(S.raw.length + S.foreignRows.length, 'transaction')] : [];
  if (S.reports.length) bits.push(count(S.reports.length, 'investment report'));
  if (S.tx.length) bits.push(`${day(S.start)} to ${day(S.end)}`);
  if (total) bits.push(ok === total ? 'running balance checks out' : `running balance breaks in ${count(total - ok, 'place')}`);
  if (skipped) bits.push(`${count(skipped, 'row')} skipped`);
  if (S.duplicates) bits.push(`${count(S.duplicates, 'duplicate')} removed`);
  if (S.reading) bits.push(`reading ${count(S.reading.total, 'unclear description')}${S.reading.done ? `, ${S.reading.done} done` : ''}…`);
  const off = S.sheets.filter(x => x.result.totals.some(q => Math.abs(q.said - q.got) > 0.05)).length, foreign = S.sheets.filter(x => x.foreign).length;
  if (off) bits.push(`${count(off, 'statement')} ${off === 1 ? 'does' : 'do'} not add up to the printed total`);
  if (foreign) bits.push(`${count(foreign, 'file')} in another currency left out`);
  if (S.guest) bits.push('nothing is being saved');
  else if (!S.kept) bits.push('files are not being saved');
  if (!S.saving && !S.guest) bits.push('category choices are not being saved');
  if (S.modelFailed) bits.push('language model unavailable, using keywords only');
  status.replaceChildren(bits.join(' · '));
  actions.replaceChildren(
    h('button', { type: 'button', class: 'btn', onclick: () => $('file').click() }, 'Add file'),
    h('button', { type: 'button', class: 'btn', onclick: openImport }, 'Check import'),
    S.tx.length > 0 || S.reports.some(x => x.result) ? h('button', { type: 'button', class: 'btn', title: 'A PDF or an Excel file, with the parts you choose', onclick: openExport }, 'Export') : '',
    h('button', { type: 'button', class: 'btn', title: S.guest ? 'Starts again. Nothing saved is touched.' : 'Removes your files from this browser. Your category choices stay.', onclick: clearFiles }, 'Clear'),
    outsideSwitch() || '', theme, lock || '');
}

export function render() {
  hideTip();
  renderTop();
  const main = $('main');
  if (!S.sheets.length && !S.reports.length) {
    main.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'zone' },
      h('h2', {}, 'Drop your Bank Leumi files here'),
      h('p', {}, 'The account movements (.xlsx) and the card statements (.xls, one per card and month), as downloaded from Leumi’s website. Add them all at once, overlapping periods are fine. Monthly investment reports (.pdf) can be added too.'),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn primary', onclick: () => $('file').click() }, 'Choose files'), h('button', { type: 'button', class: 'btn', onclick: () => { const sheet = demoSheet(); S.sheets = [{ demo: true, file: 'Made-up data', sheet, layout: detectLayout(sheet) }]; rebuild(); } }, 'Try it with made-up data'))),
      h('p', { class: 'after' }, S.guest ? 'Your files stay on this computer and nothing is saved: a refresh forgets them.' : 'Your files stay on this computer. They are kept in this browser, encrypted with your password, until you press Clear.'),
      h('p', { class: 'after' }, h('button', { type: 'button', class: 'link', onclick: pickImport }, 'Import category choices'), ' exported earlier, here or in another browser.'),
      hasRules() && h('p', { class: 'after' }, `${count(S.rules.payees.length + S.rules.words.length + Object.keys(S.rules.single).length, 'saved category choice')} will be applied.`)));
    return;
  }
  // Investment reports alone: there is nothing to filter, so there are no tabs.
  if (!S.sheets.length) { main.replaceChildren(h('div', { id: 'view' }, investmentsView(), h('p', { class: 'muted' }, 'Add your bank files to see the rest of the dashboard.'))); return; }
  if (!S.tx.length) { main.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'zone' }, h('h2', {}, 'No transactions found yet'), h('p', {}, 'Tell the dashboard which columns hold the date and the amount.'), h('button', { type: 'button', class: 'btn primary', onclick: openImport }, 'Choose columns')))); return; }
  const focus = document.activeElement?.closest?.('.filters') ? document.activeElement.getAttribute('aria-label') : null;
  main.replaceChildren(h('div', { class: 'filterbox' }, filterBar(), h('div', { id: 'catbar' })), h('div', { class: 'tabs', role: 'tablist' }, Object.entries(VIEWS).map(([id, [name]]) => h('button', { type: 'button', role: 'tab', id: `tab-${id}`, onclick: () => go(id), onkeydown: e => { const ids = Object.keys(VIEWS), d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = ids[(ids.indexOf(id) + d + ids.length) % ids.length]; go(n); $(`tab-${n}`).focus(); } } }, name))), h('div', { id: 'view', role: 'tabpanel' }));
  if (focus) document.querySelector(`.filters [aria-label="${focus}"]`)?.focus();
  renderView();
}

export function renderView() {
  hideTip();
  if (!S.sheets.length) { render(); return; } // investment reports alone have no tabs
  for (const id of Object.keys(VIEWS)) { const b = $(`tab-${id}`); b.setAttribute('aria-selected', String(id === S.tab)); b.tabIndex = id === S.tab ? 0 : -1; }
  document.querySelector('.filterbox').hidden = S.tab === 'investments';
  const v = slice(), loose = v.now.filter(x => x.method === 'check' && unsure(x));
  const todo = new Set(v.now.filter(x => x.conf === 'none' && x.method !== 'check').map(x => `${x.payeeId}|${x.out}`)).size + groupChecks(loose, S.checksBy).length;
  $('tab-sort').textContent = todo ? `Categorize (${todo})` : 'Categorize';
  const wrong = S.statements.filter(q => ['near', 'missing'].includes(q.state)).length;
  $('tab-cards').textContent = wrong ? `Cards (${wrong})` : 'Cards';
  $('catbar').replaceChildren(...categoryBar());
  $('view').replaceChildren(...(v.now.length || ['flow', 'accounts', 'investments', 'review'].includes(S.tab) ? VIEWS[S.tab][1](v) : nothing()).flat().filter(Boolean));
}
