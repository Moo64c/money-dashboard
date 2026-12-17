import { h, bdi, toast, download, showTip, hideTip } from './dom.js';
import { clean, norm } from './text.js';
import { readWorkbook, ReadError } from './readers.js';
import { detectLayout, extract, mergeFiles } from './table.js';
import { alike, enrich, groupChecks, isNarrow, ruleMatches, textsToRead, txKey } from './enrich.js';
import { billKey, linkCards, prepare, settle } from './cards.js';
import * as store from './store.js';
import * as files from './files.js';
import { CATEGORIES, GROUPS, METHODS, inWords, outWords, slotOf, useOwnCategories } from './lexicon.js';
import { DAY, MONTHS, SCALES, buckets, cashFlow, day, drivers, findRecurring, groupBy, insights, monthFrom, pivot, sum } from './analyze.js';
import { legend, plot, sparkline, pie } from './charts.js';
import { demoSheet } from './demo.js';
import { report } from './report.js';

const $ = id => document.getElementById(id);
const RULES_KIND = 'spending-dashboard-categories';
const noFilters = () => ({ period: '36', from: null, to: null, cats: null, payee: null, q: '', min: '', max: '', savings: false, returned: false, cards: false });

const noRules = () => ({ payees: [], single: {}, words: [], links: {}, cats: {} });
const noDraft = () => ({ text: '', min: '', max: '', method: '', cat: '' });

// Everything lives in this object. S.rules, your own category choices, is saved by the container (store.js);
// S.sheets, the uploaded files, is kept in this browser until "Clear" (files.js).
const S = {
  sheets: [], raw: [], tx: [], payees: new Map(), recurring: [], rules: noRules(), kept: true, stuck: false, unsaved: false, saving: true, loaded: false,
  currency: null, duplicates: 0, statements: [], bills: [], cardNames: new Map(), start: 0, end: 0, f: noFilters(), tab: 'overview', tables: new Set(), hidden: new Set(), slots: {},
  scale: 'month', yearMode: 'cumulative', yearTable: 'avg', x: { split: 'category', scale: 'month', as: 'stack' }, repeats: new Set(),
  flow: { show: 'both', scale: 'month', start: 1, split: 'none', versus: 'before', only: 'all', at: null },
  answers: new Map(), reading: null, modelFailed: false,
  sort: { payees: ['total', -1], tx: ['t', -1] }, limit: 100, open: null, dir: 'out', todo: 'none', picked: new Set(), several: false, catsAs: 'bars', cardsShow: 'all', txAll: true, zoomedFrom: null, draft: noDraft(), checksBy: 'similar',
};

/* ---------- formatting ---------- */

const formats = new Map();
function money(v, digits = 0) {
  const key = `${S.currency}|${digits}`;
  if (!formats.has(key)) formats.set(key, new Intl.NumberFormat('en', { ...(S.currency ? { style: 'currency', currency: S.currency, currencyDisplay: 'narrowSymbol' } : {}), minimumFractionDigits: digits, maximumFractionDigits: digits }));
  return formats.get(key).format(Math.abs(v) < 0.005 ? 0 : v);
}
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const axis = v => (Math.abs(v) >= 10000 ? compact.format(v) : v.toLocaleString('en'));
const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const iso = t => new Date(t).toISOString().slice(0, 10);

/* ---------- loading ---------- */

async function addFiles(list) {
  const problems = [];
  let added = 0, n = 0;
  for (const file of list) {
    if (list.length > 5) { $('status').textContent = `Reading file ${++n} of ${list.length}…`; await new Promise(r => setTimeout(r)); }
    try {
      if (/\.json$/i.test(file.name)) { loadRules(JSON.parse(await file.text())); added++; continue; }
      const found = (await readWorkbook(file.name, await file.arrayBuffer())).map(sheet => ({ file: file.name, sheet, layout: detectLayout(sheet) }));
      const copy = x => S.sheets.some(y => !y.demo && y.file === x.file && y.sheet.name === x.sheet.name && y.sheet.rows.length === x.sheet.rows.length && JSON.stringify(y.sheet.rows) === JSON.stringify(x.sheet.rows));
      if (found.some(copy)) { problems.push(`${file.name} is already here.`); continue; }
      const good = found.filter(x => x.layout.usable && extract(x.sheet, x.layout, x.file).tx.length);
      if (good.length) S.sheets.push(...good);
      else {
        const biggest = found.sort((a, b) => b.sheet.rows.length - a.sheet.rows.length)[0];
        if (!biggest?.sheet.rows.length) throw new ReadError('No table was found in this file.');
        S.sheets.push(biggest);
      }
      added++;
    } catch (e) {
      problems.push(`${file.name}: ${e instanceof ReadError ? e.message : e instanceof SyntaxError ? 'This is not a categories file saved from this dashboard.' : 'Could not be read. The file may be damaged.'}`);
      if (!(e instanceof ReadError)) console.error(e);
    }
  }
  if (problems.length) toast(problems.join(' '));
  if (added) { rebuild(); keepFiles(); }
}

/** Saves the files as they are now. Made-up data is never saved. */
async function keepFiles() {
  const mine = S.sheets.filter(x => !x.demo);
  if (!mine.length && S.sheets.length) return;
  try {
    await (mine.length ? files.save(mine.map(({ file, sheet, layout, edited }) => ({ file, sheet, layout, edited }))) : files.clear());
    if (!S.kept) { S.kept = true; renderTop(); }
  } catch (e) {
    console.error(e);
    S.kept = false; renderTop();
    toast('Your files could not be saved in this browser, so a refresh will forget them.');
  }
}
/** Brings back the files from last time, or what another tab just changed. */
async function restoreFiles() {
  try {
    const saved = await files.load();
    // Columns are worked out afresh, so a better reader helps old files too, unless they were corrected by hand.
    S.sheets = saved.map(x => ({ ...x, layout: x.edited ? x.layout : detectLayout(x.sheet) }));
    S.stuck = false;
    S.sheets.forEach(readSheet);
    if (S.sheets.length) combine(); else { S.raw = S.tx = []; render(); }
  } catch (e) {
    console.error(e);
    S.sheets = []; S.raw = S.tx = []; S.stuck = true;
    render();
    toast('Your saved files could not be opened. Press Clear, then add them again.');
  }
}
async function clearFiles() {
  if (S.unsaved && !confirm('Your latest category choices could not be saved. Clear everything anyway?')) return;
  try { await files.clear(); } catch (e) { console.error(e); toast('Your files could not be removed. Try again, or clear this site’s data in your browser settings.'); return; }
  S.unsaved = false;
  try { localStorage.removeItem(HUSHED); } catch { /* nothing was kept */ }
  location.reload();
}

/** Accepts only what this dashboard writes, from the container or from a file. */
function readRules(j) {
  if (j?.kind !== RULES_KIND || !Array.isArray(j.payees)) throw new SyntaxError('rules');
  const pick = (o, test) => Object.fromEntries(Object.entries(o).filter(([, v]) => test(v)));
  const str = v => typeof v === 'string' && v !== '', plain = o => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
  const cats = Object.fromEntries(Object.entries(plain(j.cats)).filter(([id, c]) => /^my-[\w-]+$/.test(id) && str(c?.name) && GROUPS[c.group] && c.group !== 'other').map(([id, c]) => [id, { name: c.name.slice(0, 40), group: c.group }]));
  const known = id => Boolean(cats[id] || (CATEGORIES[id] && !CATEGORIES[id].own));
  return {
    cats,
    payees: j.payees.filter(p => Array.isArray(p?.keys)).map(p => ({ keys: p.keys.map(String), ...(p.name ? { name: String(p.name) } : {}), ...(known(p.out) ? { out: p.out } : {}), ...(known(p.in) ? { in: p.in } : {}) })),
    words: (Array.isArray(j.words) ? j.words : []).map(w => ({ ...pick({ text: w?.text, like: w?.like, name: w?.name }, str), ...pick({ min: w?.min, max: w?.max }, Number.isFinite), ...(METHODS[w?.method] ? { method: w.method } : {}), ...(['in', 'out'].includes(w?.dir) ? { dir: w.dir } : {}), ...(known(w?.cat) ? { cat: w.cat } : {}) })).filter(w => (w.cat || w.name) && (w.text || w.like || w.min !== undefined || w.max !== undefined)),
    single: pick(plain(j.single), known),
    links: pick(plain(j.links), str),
  };
}
function loadRules(j) {
  let r = readRules(j);
  // The same category made twice, here and in the file, is one category.
  for (const [id, c] of Object.entries(r.cats)) {
    const twin = Object.entries(S.rules.cats).find(([k, q]) => k !== id && norm(q.name) === norm(c.name) && (q.group === 'income') === (c.group === 'income'))?.[0];
    if (twin) { delete r.cats[id]; r = JSON.parse(JSON.stringify(r).replaceAll(`"${id}"`, `"${twin}"`)); }
  }
  setRules({ cats: { ...S.rules.cats, ...r.cats }, payees: [...S.rules.payees, ...r.payees], single: { ...S.rules.single, ...r.single }, words: r.words.reduce(withRule, S.rules.words), links: { ...S.rules.links, ...r.links } });
  toast(`Loaded ${count(r.payees.length + r.words.length + Object.keys(r.single).length, 'category choice')}.`);
}
const ruleId = w => JSON.stringify([norm(w.text ?? ''), norm(w.like ?? ''), w.min ?? null, w.max ?? null, w.method ?? '', w.dir ?? (CATEGORIES[w.cat]?.group === 'income' ? 'in' : 'out')]);
/** Adds a rule; one with the same conditions is replaced, keeping a name or category the new one does not set. */
const withRule = (words, rule) => { const old = words.find(w => ruleId(w) === ruleId(rule)); return [...words.filter(w => w !== old), { ...old, ...rule }]; };

/** Every change of S.rules goes through here, so the list of categories always fits the rules. */
function adopt(rules) {
  S.rules = rules;
  useOwnCategories(rules.cats);
  if (S.f.cats) { const left = [...S.f.cats].filter(id => CATEGORIES[id]); S.f.cats = left.length ? new Set(left) : null; }
  if (!CATEGORIES[S.draft.cat]) S.draft.cat = '';
}
function setRules(rules) {
  adopt(rules);
  S.unsaved = true;
  if (!S.loaded) return; // what is saved could not be read, so do not write over it
  store.save({ kind: RULES_KIND, ...rules }, ok => {
    S.unsaved = !ok;
    if (S.saving !== ok) { S.saving = ok; renderTop(); if (!ok) toast('Your category choices could not be saved. Is the container running? Download a copy from the Categorize tab to be safe.'); }
  });
}
async function loadSaved() {
  try {
    const j = await store.load(), rules = j ? readRules(j) : noRules(), changed = JSON.stringify(rules) !== JSON.stringify(S.rules);
    adopt(rules); S.saving = S.loaded = true;
    return changed;
  } catch (e) {
    console.error(e);
    if (!S.loaded) { S.saving = false; toast('Your saved categories could not be read, so changes will not be saved. Refresh to try again.'); }
    return false;
  }
}
/** Pick up what another tab or browser changed. */
async function refreshSaved() { if (!S.unsaved && await loadSaved()) S.raw.length ? recompute() : render(); }

const readSheet = x => { x.result = x.layout.usable ? extract(x.sheet, x.layout, x.file) : { tx: [], skipped: [], totals: [], check: { ok: 0, total: 0 } }; };

function combine() {
  const merged = mergeFiles(prepare(S.sheets)), settled = settle(merged.tx);
  S.raw = settled; S.duplicates = merged.duplicates + merged.tx.length - settled.length;
  S.currency = [...S.sheets].sort((a, b) => (a.result.kind === 'bank' ? 0 : 1) - (b.result.kind === 'bank' ? 0 : 1)).map(x => x.layout.currency ?? x.result.currency).find(Boolean) || null;
  recompute();
}

function rebuild() {
  S.sheets.forEach(readSheet);
  combine();
  if (S.sheets.some(x => !x.result.tx.length)) openImport();
}

/* The bundled language model reads what the keywords could not. The dashboard is usable meanwhile. */
let worker, idle;
function askModel() {
  const texts = textsToRead(S.tx).filter(t => !S.answers.has(t));
  if (!texts.length || S.modelFailed || S.reading) return;
  clearTimeout(idle);
  S.reading = { done: 0, total: texts.length };
  const stop = failed => { S.reading = null; S.modelFailed = failed; if (failed) { worker.terminate(); worker = null; renderTop(); } };
  worker ||= new Worker('js/model-worker.js', { type: 'module' });
  worker.onerror = e => { e.preventDefault(); console.error('Model worker:', e.message); stop(true); };
  worker.onmessage = ({ data }) => {
    if (data.error) { console.error('Model:', data.error); stop(true); return; }
    if (!data.answers) { S.reading = data; renderTop(); return; }
    stop(false);
    for (const [t, a] of data.answers) S.answers.set(t, a);
    idle = setTimeout(() => { worker.terminate(); worker = null; }, 60000); // give the memory back
    recompute();
  };
  worker.postMessage(texts);
  renderTop();
}

function recompute() {
  const { tx: all, payees } = enrich(S.raw, S.rules, t => S.answers.get(t));
  const { tx, statements, bills } = linkCards(all, S.rules.links);
  S.statements = statements; S.bills = bills;
  S.cardNames = new Map(statements.map(s => [s.account, s.name]));
  S.tx = tx.sort((a, b) => b.t - a.t || a.id - b.id);
  S.payees = payees;
  S.end = tx.reduce((m, x) => Math.max(m, x.t), -Infinity);
  S.start = tx.reduce((m, x) => Math.min(m, x.t), Infinity);
  S.recurring = findRecurring(tx.filter(x => !x.listed), S.end);
  S.repeats = new Set(S.recurring.map(r => r.payee.id));
  render();
  askModel();
}

/* ---------- filtering ---------- */

function range() {
  const { period, from, to } = S.f, e = new Date(S.end);
  if (period === 'custom') return [from ?? S.start, to ?? S.end].sort((a, b) => a - b);
  if (period === 'all') return [S.start, S.end];
  if (period.startsWith('y')) return [Date.UTC(+period.slice(1), 0, 1), Date.UTC(+period.slice(1), 11, 31)];
  return [Date.UTC(e.getUTCFullYear(), e.getUTCMonth() - period + 1, 1), S.end];
}

function matches(x, f = S.f) {
  return (!f.cats || f.cats.has(x.cat)) && (!f.payee || x.payeeId === f.payee)
    && (f.min === '' || x.abs >= +f.min) && (f.max === '' || x.abs <= +f.max)
    && (!f.q || norm(f.q).split(' ').every(w => x.hay.includes(w)));
}
const alreadyListed = x => Boolean(x.listed); // a card bill whose statement lists the purchases
/** Filtering to nothing but savings means the person wants to see them. Explained card bills stay out: their purchases count. */
const lookingAt = (cats = S.f.cats) => cats && [...cats].every(c => c === 'cards' || CATEGORIES[c].notSpending);
const counted = (x, cats) => x.out && (S.f.cards || !alreadyListed(x)) && (S.f.savings || !CATEGORIES[x.cat].notSpending || lookingAt(cats));
const spending = x => counted(x, S.f.cats);
/** Income leaves out money that was yours already: savings coming back, loans, transfers between your accounts. */
const earned = (x, cats) => !x.out && (S.f.returned || !CATEGORIES[x.cat].notSpending || lookingAt(cats));
const earning = x => earned(x, S.f.cats);
/** The Cards and Recurring tabs are about spending whatever the switch says. */
const side = () => (['cards', 'recurring'].includes(S.tab) ? 'out' : S.dir);
/** Spending or income, for the whole dashboard. Categories differ between the two, so that filter starts over. */
function turn(dir, all = dir === 'out') { S.dir = dir; S.txAll = all; S.picked.clear(); S.hidden.clear(); setFilter({ cats: null }); }

/** Calendar months covered, with part-months as fractions. Never below one, so a few days are not blown up. */
const monthsBetween = (a, b) => Math.max(1, sum(buckets('month', a, b).map(m => (Math.min(b, m.end) - Math.max(a, m.key) + DAY) / (m.end - m.key + DAY))));

function slice() {
  const [from, to] = range();
  const all = S.tx.filter(x => matches(x)), now = all.filter(x => x.t >= from && x.t <= to);
  const a = Math.max(from, S.start), b = Math.min(to, S.end);
  return { all, now, from: a, to: b, months: monthsBetween(a, b), spend: now.filter(spending), income: now.filter(earning) };
}

function setFilter(patch) {
  const p = { ...patch };
  if (p.cats) p.cats = new Set(p.cats);
  if (!p.period && (p.from || p.to)) p.period = 'custom';
  // Leaving a month you clicked into also leaves its weekly view.
  if (p.period && p.period !== 'custom' && S.zoomedFrom) { S.scale = S.zoomedFrom; S.zoomedFrom = null; }
  Object.assign(S.f, p);
  S.limit = 100;
  render();
}

/* ---------- colours: a slot belongs to a thing, not to its rank ---------- */

const slot = n => `var(--s${n})`;
const groupColor = cat => slot(slotOf(cat));

/** Everything spending or income can be divided by. */
const SPLITS = {
  group: { name: 'Group', of: x => CATEGORIES[x.cat].group, title: id => GROUPS[id].name },
  category: { name: 'Category', of: x => x.cat, title: id => CATEGORIES[id].name },
  payee: { name: 'Payee', of: x => x.payeeId, title: id => S.payees.get(id)?.name ?? id },
  method: { name: 'Payment type', of: x => x.method, title: id => METHODS[id].name },
  card: { name: 'Card or account', of: x => (x.isCard ? x.account : '~bank'), title: id => S.cardNames.get(id) ?? 'Bank account' },
  regular: { name: 'Repeating or not', of: x => (S.repeats.has(x.payeeId) ? 'yes' : 'no'), title: id => (id === 'yes' ? 'Repeating payments' : 'Everything else') },
  none: { name: 'Nothing', of: () => 'all', title: () => 'Total' },
};

function seriesFrom(list, split, scale, bs) {
  const { of: idOf, title: nameOf } = SPLITS[split];
  const totals = [...groupBy(list, idOf)].map(([id, r]) => [id, sum(r.map(x => x.abs))]).sort((a, b) => b[1] - a[1]);
  if (split === 'group') {
    const m = pivot(list, scale, bs, idOf);
    return totals.map(([id, t]) => ({ id, name: nameOf(id), slot: GROUPS[id].slot || 9, color: slot(GROUPS[id].slot), values: m.get(id) || [], total: t })).sort((a, b) => a.slot - b.slot);
  }
  const known = S.slots[split] ||= new Map();
  const isGray = id => split === 'category' && id === 'other';
  const top = totals.map(t => t[0]).filter(id => !isGray(id)).slice(0, 7);
  if (split === 'category') for (const id of top) if (CATEGORIES[id].slot) known.set(id, CATEGORIES[id].slot);
  const used = new Set();
  for (const id of top) if (known.has(id)) used.has(known.get(id)) ? known.delete(id) : used.add(known.get(id));
  for (const id of top) if (!known.has(id)) { let n = 1; while (used.has(n)) n++; known.set(id, n); used.add(n); }
  const keep = new Set(top), m = pivot(list, scale, bs, x => (keep.has(idOf(x)) ? idOf(x) : '~rest'));
  const out = top.map(id => ({ id, name: nameOf(id), slot: known.get(id), color: slot(known.get(id)), values: m.get(id) || [], total: totals.find(t => t[0] === id)[1] })).sort((a, b) => a.slot - b.slot);
  if (m.has('~rest')) { const n = totals.length - top.length; out.push({ id: '~rest', name: n === 1 ? nameOf(totals.find(t => !keep.has(t[0]))[0]) : `${n} others`, slot: 9, color: slot(0), values: m.get('~rest'), total: sum(m.get('~rest')) }); }
  return out;
}

/* ---------- building blocks ---------- */

const seg = (label, options, value, pick) => h('div', { class: 'seg', role: 'group', 'aria-label': label }, options.map(([v, name]) => h('button', { type: 'button', 'aria-pressed': String(v === value), onclick: () => { pick(v); renderView(); } }, name)));

/** A titled block whose chart always has a table twin. */
function card(id, title, sub, { tools = [], chart, table } = {}) {
  const asTable = S.tables.has(id);
  return h('section', { class: 'card', 'aria-label': title },
    h('header', {}, h('div', {}, h('h2', {}, title), sub && h('p', {}, sub)),
      h('div', { class: 'tools' }, tools, table && h('button', { type: 'button', class: 'btn', 'aria-pressed': String(asTable), onclick: () => { asTable ? S.tables.delete(id) : S.tables.add(id); renderView(); } }, asTable ? 'Show chart' : 'Show table'))),
    asTable && table ? table() : chart());
}

function matrixTable(first, columns, series, fmt = money) {
  const totals = columns.map((_, i) => sum(series.map(x => x.values[i] || 0)));
  return h('div', { class: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, first), series.map(x => h('th', { class: 'num' }, bdi(x.name))), series.length > 1 && h('th', { class: 'num' }, 'Total'))),
    h('tbody', {}, columns.map((c, i) => h('tr', { class: 'row' }, h('td', {}, c.label), series.map(x => h('td', { class: 'num' }, fmt(x.values[i] || 0))), series.length > 1 && h('td', { class: 'num' }, fmt(totals[i]))))),
    h('tfoot', {}, h('tr', {}, h('td', {}, 'Total'), series.map(x => h('td', { class: 'num' }, fmt(sum(x.values)))), series.length > 1 && h('td', { class: 'num' }, fmt(sum(totals)))))));
}

/** [group id, its categories] for one side of the account, or for both. */
function categoriesFor(dir) {
  return Object.keys(GROUPS).map(g => [g, Object.entries(CATEGORIES).filter(([id, c]) => c.group === g && (dir === 'both' || (g === 'income') === (dir === 'in') || id === 'own'))]).filter(x => x[1].length);
}
const catDot = id => h('i', { class: 'sw', style: { background: slot(slotOf(id)) } });
const dot = group => h('i', { class: 'sw', style: { background: slot(GROUPS[group].slot) } });

/** The button that shows a category and opens the picker. `one` offers changing a single payment instead of all. */
function catButton({ cat, label = 'Choose…', why, dir, one, change }) {
  const c = CATEGORIES[cat];
  return h('button', { type: 'button', class: `catpick ${c ? '' : 'none'}`, 'aria-haspopup': 'dialog', 'aria-label': c ? `Category: ${c.name}` : label, title: why ? `Why: ${why}` : null, onclick: e => openPicker(e.currentTarget, { cat, dir, one, change }) }, c && catDot(cat), h('span', {}, c ? bdi(c.name) : label));
}
const categorySelect = (x, dir, change, one) => catButton({ cat: x.cat, why: x.why, dir, change, one });

const lastPicker = { anchor: null, closed: -1e9 };
/** Every category at once, by group and colour. Typing narrows it down; Enter takes the first. */
function openPicker(anchor, { cat, dir, one, change }) {
  const box = $('picker');
  if (lastPicker.anchor === anchor && performance.now() - lastPicker.closed < 300) return; // this click just closed it
  lastPicker.anchor = anchor;
  const buttons = () => [...document.querySelectorAll('#view .catpick')], place = buttons().indexOf(anchor);
  let only = false;
  // The page is drawn again after a change. Keep the keyboard where it was, which in a to-do list is the next one.
  const finish = id => { change(id, only); const all = buttons(); all[Math.min(place, all.length - 1)]?.focus({ preventScroll: true }); };
  const take = id => { box.hidePopover(); if (id !== cat || anchor.closest('.unsure')) finish(id); else anchor.focus({ preventScroll: true }); };
  const create = () => { const word = clean(search.value); box.hidePopover(); editCategory(null, dir, finish, word); };
  const groups = categoriesFor(dir), all = groups.flatMap(g => g[1]);
  const pill = ([id, c], first) => h('button', { type: 'button', class: `pill ${first ? 'first' : ''}`, 'aria-pressed': String(id === cat), onclick: () => take(id) }, catDot(id), bdi(c.name));
  const find = word => {
    const q = norm(word), meant = [outWords, inWords].map(w => w.best(word)?.value.cat);
    const rank = ([id, c]) => { const n = norm(c.name); return n.startsWith(q) ? 0 : n.includes(q) ? 1 : meant.includes(id) ? 2 : norm(GROUPS[c.group].name).includes(q) ? 3 : 9; };
    return all.map(x => [rank(x), x]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  };
  const list = h('div', { class: 'list' });
  const draw = () => {
    const hits = norm(search.value) ? find(search.value) : null;
    list.classList.toggle('found', Boolean(hits));
    list.replaceChildren(...(hits ? hits.map((x, i) => pill(x, i === 0)) : groups.map(([g, cats]) => h('div', { class: 'group', role: 'group', 'aria-label': GROUPS[g].name }, h('div', { class: 'gname' }, GROUPS[g].name), h('div', { class: 'pills' }, cats.map(x => pill(x)))))));
    if (hits && !hits.length) list.append(h('p', { class: 'muted' }, 'No category like that yet.'));
    make.replaceChildren(clean(search.value) ? h('span', {}, 'New category: ', bdi(clean(search.value))) : 'New category…');
  };
  const search = h('input', { type: 'search', class: 'field', dir: 'auto', placeholder: 'Type to find, or pick one', 'aria-label': 'Find a category', oninput: draw,
    onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); const hit = norm(search.value) && find(search.value)[0]; if (hit) take(hit[0]); else if (clean(search.value)) create(); } } });
  const make = h('button', { type: 'button', class: 'link', onclick: create });
  const scope = one && h('div', { class: 'seg', role: 'group', 'aria-label': 'Apply to' }, [[false, `All ${one} payments`], [true, 'Only this one']].map(([v, name]) => h('button', { type: 'button', 'aria-pressed': String(v === only), onclick: e => { only = v; for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); } }, name)));
  draw();
  box.replaceChildren(h('div', { class: 'head' }, search, scope), list, h('footer', {}, make));
  box.onkeydown = e => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key], at = document.activeElement;
    if (!step || (at === search && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const pills = [...box.querySelectorAll('.pill')], i = pills.indexOf(at);
    (i < 0 ? pills[0] : pills[i + step] || (step < 0 ? search : pills[i]))?.focus();
  };
  box.onbeforetoggle = e => { if (e.newState === 'closed') lastPicker.closed = performance.now(); };
  box.style.maxHeight = '';
  box.showPopover();
  // Below the button or above it, whichever has room, so the row being changed stays in sight.
  const a = anchor.getBoundingClientRect(), w = box.offsetWidth, below = innerHeight - a.bottom - 14, above = a.top - 14;
  const under = box.offsetHeight <= below || below >= above, room = Math.max(below, above);
  if (box.offsetHeight > room) box.style.maxHeight = `${Math.max(240, room)}px`;
  const top = under ? a.bottom + 6 : a.top - 6 - box.offsetHeight;
  box.style.left = `${scrollX + Math.max(8, Math.min(a.left, document.documentElement.clientWidth - w - 8))}px`;
  box.style.top = `${scrollY + top}px`;
  search.focus({ preventScroll: true });
}

const inUse = (group, word) => word && norm(word) && Object.entries(CATEGORIES).find(([, c]) => norm(c.name) === norm(word) && (c.group === 'income') === (group === 'income'));
/** Make a category (id = null) or change one. done(id) runs after it is saved. */
function editCategory(id, dir, done = () => {}, word = '') {
  const d = $('dialog'), old = id && CATEGORIES[id], side = old ? (old.group === 'income' ? 'in' : 'out') : dir;
  const groups = Object.entries(GROUPS).filter(([g]) => g !== 'other' && (side === 'both' || (g === 'income') === (side === 'in')));
  const name = h('input', { class: 'field', dir: 'auto', maxLength: 40, value: old?.name ?? word, 'aria-label': 'Name' });
  const radio = groups.map(([g, v]) => h('label', { class: 'pill' }, h('input', { type: 'radio', name: 'group', value: g, checked: g === old?.group || groups.length === 1, onchange: () => { chosen = true; explain(); } }), dot(g), v.name));
  const group = h('div', { class: 'pills', role: 'radiogroup', 'aria-label': 'Group' }, radio);
  const inGroup = () => group.querySelector('input:checked')?.value;
  const note = h('p', { class: 'muted', role: 'status' });
  let chosen = Boolean(old);
  const explain = () => { note.textContent = inGroup() === 'savings' ? 'Savings are not counted as spending.' : ''; };
  // "Coffee" most likely belongs with food. Only a suggestion, until a group is picked by hand.
  const suggest = () => { const g = !chosen && CATEGORIES[outWords.best(name.value)?.value.cat]?.group, r = g && group.querySelector(`[value="${g}"]`); if (r) { r.checked = true; explain(); } };
  name.addEventListener('input', suggest);
  suggest();
  const submit = e => {
    e.preventDefault();
    const title = clean(name.value), twin = inUse(inGroup(), title);
    if (!title) { note.textContent = 'Give it a name.'; name.focus(); return; }
    if (!inGroup()) { note.textContent = 'Choose a group.'; group.querySelector('input').focus(); return; }
    if (twin && twin[0] !== id) { note.textContent = `There is already a category called ${twin[1].name}.`; name.focus(); return; }
    const key = id || `my-${Date.now().toString(36)}`;
    d.close();
    setRules({ ...S.rules, cats: { ...S.rules.cats, [key]: { name: title, group: inGroup() } } });
    if (S.raw.length) recompute();
    done(key);
  };
  d.onclose = null;
  d.replaceChildren(h('form', { class: 'newcat', onsubmit: submit }, h('h2', {}, old ? 'Change category' : 'New category'),
    h('label', {}, 'Name', name), h('div', {}, h('div', { class: 'gname' }, 'Group'), group), note,
    h('footer', {}, h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel'), h('button', { class: 'btn primary' }, old ? 'Save' : 'Create'))));
  if (!d.open) d.showModal();
  name.focus();
}

const payeeLink = p => h('button', { type: 'button', class: 'link nm', title: p.name, onclick: () => setFilter({ payee: p.id }) }, bdi(p.name));
const unsure = x => x.conf === 'none' || x.conf === 'guess';

function sortable(kind, columns) {
  const [key, dir] = S.sort[kind];
  return h('thead', {}, h('tr', {}, columns.map(([id, name, num]) => h('th', { class: num ? 'num' : null, 'aria-sort': id === key ? (dir > 0 ? 'ascending' : 'descending') : null },
    id ? h('button', { type: 'button', onclick: () => { S.sort[kind] = [id, id === key ? -dir : num || id === 't' ? -1 : 1]; renderView(); } }, name) : name))));
}
const sorted = (list, kind, get) => { const [k, d] = S.sort[kind]; return [...list].sort((a, b) => { const x = get(a, k), y = get(b, k); return d * (typeof x === 'string' ? x.localeCompare(y) : x - y); }); };
const showMore = total => total > S.limit && h('button', { type: 'button', class: 'btn more', onclick: () => { S.limit += 200; renderView(); } }, `Show more (${(total - S.limit).toLocaleString('en')} left)`);

/* ---------- changing categories and names ---------- */

function applyRule(rule, text) {
  const before = structuredClone(S.rules);
  if (rule.single) S.rules.single[rule.single] = rule.cat;
  else if (!Array.isArray(rule) && !rule.keys) {
    S.rules.words = withRule(S.rules.words, rule);
    if (rule.cat && isNarrow(rule)) for (const x of S.tx) if (ruleMatches(rule, x)) delete S.rules.single[txKey(x)];
  } else for (const one of [rule].flat()) {
    const rule = one, mine = new Set(rule.keys);
    // Replace what was said before about the same payee, so the list of changes stays readable.
    for (const old of S.rules.payees) if (old.keys.some(k => mine.has(k))) for (const f of ['name', 'out', 'in']) if (rule[f]) delete old[f];
    S.rules.payees = S.rules.payees.filter(r => r.name || r.out || r.in);
    S.rules.payees.push(rule);
    // A payee-wide choice replaces one-off choices made earlier for the same payee.
    const keys = new Set(rule.keys), dir = rule.out ? 'out' : rule.in ? 'in' : null;
    if (dir) for (const x of S.tx) if (keys.has(x.nameKey) && x.out === (dir === 'out')) delete S.rules.single[txKey(x)];
  }
  setRules(S.rules);
  recompute();
  toast(text, 'Undo', () => { setRules(before); recompute(); });
}
function setPayeeCategory(payee, dir, cat) {
  const n = payee.tx.filter(x => x.out === (dir === 'out')).length;
  applyRule({ keys: [...payee.keys], [dir]: cat }, `${CATEGORIES[cat].name} now applies to ${n === 1 ? 'this payment' : `all ${n} payments`} with ${payee.name}.`);
}
function setOneCategory(x, cat) { applyRule({ single: txKey(x), cat }, `This payment is now ${CATEGORIES[cat].name}.`); }
function changeFrom(x, cat, only) { only || x.nameless ? setOneCategory(x, cat) : setPayeeCategory(x.payee, x.out ? 'out' : 'in', cat); }
/** How many payments a change from this one would reach, when that is more than itself. */
const reach = x => { const n = x.nameless ? 1 : x.payee.tx.filter(q => q.out === x.out).length; return n > 1 ? n : 0; };
function renamePayee(p, name) {
  name = clean(name);
  if (!name || name === p.name) return;
  const other = [...S.payees.values()].find(q => q !== p && norm(q.name) === norm(name));
  S.open = norm(name);
  if (S.f.payee === p.id) S.f.payee = norm(name);
  applyRule({ keys: [...p.keys, ...(other ? other.keys : [])], name: other?.name || name }, other ? `Merged with ${other.name}.` : `Renamed to ${name}.`);
}

/* ---------- views ---------- */

const VIEWS = { overview: ['Overview', overview], flow: ['Cash flow', flowView], years: ['Compare years', years], explore: ['Explore', explore], payees: ['Payees', payees], recurring: ['Recurring', recurringView], cards: ['Cards', cardsView], tx: ['Transactions', transactions], sort: ['Categorize', categorize] };

function delta(now, before, upIsBad = true) {
  if (!before) return 'No earlier period to compare';
  const p = (now - before) / before;
  if (Math.abs(p) < 0.005) return 'Same as the period before';
  return h('span', {}, h('span', { class: (p > 0) === upIsBad ? 'up' : 'down' }, `${p > 0 ? '↑' : '↓'} ${Math.abs(p * 100).toFixed(Math.abs(p) < 0.1 ? 1 : 0)}%`), ' vs the period before');
}

const groupIds = g => { const known = new Set(S.tx.map(x => x.cat)); return Object.keys(CATEGORIES).filter(id => CATEGORIES[id].group === g && known.has(id)); };
/** What clicking one part of a chart filters to, or nothing when that kind of part is not a filter. */
const goTo = split => { const to = { group: id => ({ cats: groupIds(id) }), category: id => ({ cats: [id] }), payee: id => ({ payee: id }) }[split]; return to && (id => { S.hidden.clear(); setFilter(to(id)); }); };

/** What went into savings and what came back, so one is not mistaken for spending nor the other for income. */
function savingsFlow(v) {
  const rest = { ...S.f, cats: null }, rows = S.tx.filter(x => x.t >= v.from && x.t <= v.to && matches(x, rest));
  const put = sum(rows.filter(x => x.out && CATEGORIES[x.cat].group === 'savings' && x.cat !== 'own').map(x => x.abs)), got = sum(rows.filter(x => !x.out && x.cat === 'drawn').map(x => x.abs)), gain = sum(rows.filter(x => !x.out && x.cat === 'returns').map(x => x.abs)), loan = sum(rows.filter(x => !x.out && x.cat === 'borrowed').map(x => x.abs));
  const fig = (label, value) => h('div', {}, h('div', { class: 'muted' }, label), h('strong', {}, value));
  return card('savings', 'Savings, in and out', 'Moving your own money is neither spending nor income', { chart: () => h('div', {}, h('div', { class: 'figs' }, fig('Moved to savings', money(put)), fig('Came back', money(got)), fig(put >= got ? 'Still put aside' : 'More came back than went in', money(Math.abs(put - got))), gain > 0 && fig('Interest & dividends, counted as income', money(gain)), loan > 0 && fig('Loans received', money(loan))),
    h('p', { class: 'muted' }, got ? 'A deposit paid back together with its interest is counted here in full, because the bank does not say how much of it is interest.' : 'No savings coming back were recognized. If some of this income is savings, change its category to Back from savings.')) });
}

/* ---------- notices ---------- */

/** Notices that were dismissed, in this browser. Each comes back once the files change, because it may then say something new. */
const HUSHED = 'dismissed-notices';
const filesNow = () => [S.raw.length, S.statements.length, S.start, S.end].join('|');
function hushed() { try { const j = JSON.parse(localStorage.getItem(HUSHED)); return j?.files === filesNow() && Array.isArray(j.ids) ? j.ids : []; } catch { return S.hushed ?? []; } }
function hush(ids) { S.hushed = ids; try { ids.length ? localStorage.setItem(HUSHED, JSON.stringify({ files: filesNow(), ids })) : localStorage.removeItem(HUSHED); } catch { /* private window: until the next refresh */ } renderView(); }
let tucked = [];
function notice(id, { alert }, ...body) {
  if (hushed().includes(id)) { tucked.push(id); return null; }
  return h('div', { class: `notice ${alert ? 'alert' : ''}` }, body, h('button', { type: 'button', class: 'close', title: 'Dismiss', 'aria-label': 'Dismiss this notice', onclick: () => { hush([...hushed(), id]); document.querySelector('.tucked button')?.focus({ preventScroll: true }); } }, '×'));
}
/** What was dismissed can be brought back, since some of it explains the totals. */
function tuckedLine() {
  const n = tucked.length; tucked = [];
  return n > 0 && h('p', { class: 'tucked muted' }, `${count(n, 'notice')} dismissed. `, h('button', { type: 'button', class: 'link', onclick: () => hush([]) }, 'Show'));
}

/* ---------- income against spending ---------- */

/** Income against spending for the period. The category filter is left out: without both sides there is nothing to compare. */
function flowOf(v, scale) {
  const f = { ...S.f, cats: null }, rows = S.tx.filter(x => x.t <= v.to && matches(x, f));
  return cashFlow(rows.filter(x => earned(x, null)), rows.filter(x => counted(x, null)), scale, { start: S.start, from: v.from, to: v.to });
}
const IN = 'color-mix(in srgb, var(--good) 62%, var(--surface))';
const signed = n => `${n > 0 ? '+' : ''}${money(n)}`;
const better = n => (Math.abs(n) < 0.5 ? null : n > 0 ? 'down' : 'up'); // the class names say how spending moved: "down" is the good one
const leftWord = n => (n < 0 ? 'Overspent' : 'Left over');

/** show: 'both' income up and spending down, 'net' what was left, 'run' the running total. */
function flowChart(flow, { show = 'both', split = 'none', scale, height = 320, onPick, selected }) {
  const { steps } = flow, col = f => steps.map(f), over = col(x => x.net < 0);
  const ins = { id: 'in', name: 'Income', color: IN, values: col(x => x.in) };
  const net = { id: 'net', name: 'Left over', color: 'var(--ink)', values: col(x => x.net), line: true };
  const tip = i => { const x = steps[i], was = flow.versus(x, 'before'); return [{ name: 'Income', value: money(x.in), color: IN }, { name: 'Spending', value: money(x.out), color: 'var(--s0)' }, { name: leftWord(x.net), value: money(Math.abs(x.net)), color: x.net < 0 ? 'var(--bad)' : 'var(--good)' }, ...(x.full && was?.full ? [{ name: 'Against the step before', value: signed(x.net - was.net) }] : []), { name: 'Running total', value: money(x.run) }, ...(x.full ? [] : [{ name: 'Only part of this step is covered', value: '' }])]; };
  const common = { columns: steps, fmt: money, axis, height, onPick, tip, selected };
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

function flowView(v) {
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

function overview(v) {
  const { spend, income, from, to, months } = v;
  const inc = S.dir === 'in', main = inc ? income : spend, spent = sum(spend.map(x => x.abs)), got = sum(income.map(x => x.abs)), whole = inc ? got : spent;
  const len = to - from + DAY, covered = from - len >= S.start - 5 * DAY;
  const before = covered ? v.all.filter(x => x.t >= from - len && x.t < from) : [];
  const was = sum(before.filter(spending).map(x => x.abs)), wasIn = sum(before.filter(earning).map(x => x.abs));
  const live = S.recurring.filter(r => r.active && matchesRecurring(r) && spending({ out: true, cat: r.cat, t: r.last }));
  const kpi = (label, value, sub, cls) => h('div', { class: `kpi ${cls || ''}` }, h('div', { class: 'muted' }, label), h('div', { class: 'v' }, value), h('div', { class: 'd' }, sub));
  const saved = v.now.filter(x => x.out && CATEGORIES[x.cat].notSpending && !spending(x));
  const bills = v.now.filter(x => x.cat === 'cards' && x.out), listed = S.f.cards ? [] : bills.filter(alreadyListed), lump = bills.filter(x => !alreadyListed(x) && !x.rest);

  const bs = buckets(S.scale, from, to);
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
  return [
    h('div', { class: 'kpis' },
      kpi(inc ? (lookingAt() ? 'Came in, not income' : 'Income') : 'Spent', money(whole), `${day(from)} to ${day(to)}`, 'hero'),
      kpi('Per month', money(whole / months), inc ? delta(got, wasIn, false) : delta(spent, was)),
      ...(f.cats && !(inc ? spent : got) ? [] : [inc ? kpi('Spent', money(spent), delta(spent, was)) : kpi('Income', money(got), delta(got, wasIn, false)),
      kpi('Left over', money(got - spent), got ? `${Math.round((1 - spent / got) * 100)}% of income` : '')]),
      !inc && kpi('Recurring now', money(sum(live.map(r => r.perMonth))), h('button', { type: 'button', class: 'link', onclick: () => go('recurring') }, `a month, ${count(live.length, 'payment')}`))),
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
      chart: () => h('div', {}, legend(series, { hidden: S.hidden, toggle: toggleSeries }), plot({ name: inc ? 'Income over time' : 'Spending over time', columns: bs, series: shown, fmt: money, axis, onPick: S.scale === 'week' ? null : zoom })),
      table: () => matrixTable(SCALES[S.scale].name, bs, shown),
    }),
    h('div', { class: 'two' },
      card('cats', inc ? 'Where it comes from' : 'Where it goes', { group: 'Click to look inside', category: 'Click a category to see only that', payee: 'Payees in this category' }[level], {
        tools: [up && h('button', { type: 'button', class: 'btn', onclick: () => { S.hidden.clear(); setFilter(up); } }, '← Back'), seg('Show as', [['bars', 'Bars'], ['pie', 'Pie']], S.catsAs, x => { S.catsAs = x; S.tables.delete('cats'); })],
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
const toggleSeries = id => { S.hidden.has(id) ? S.hidden.delete(id) : S.hidden.add(id); renderView(); };

function years(v) {
  const inc = S.dir === 'in', main = inc ? v.income : v.spend;
  const list = [...new Set(main.map(x => x.y))].sort((a, b) => b - a).slice(0, 4);
  if (!list.length) return nothing();
  // Averages use whole months only: a bill paid on the 2nd of a half-finished month would look like a rise.
  const whole = new Set(buckets('month', v.from, v.to).filter(b => v.from <= b.key + 4 * DAY && v.to >= b.end - 2 * DAY).map(b => b.key));
  const wholeIn = y => [...whole].filter(k => new Date(k).getUTCFullYear() === y).length;
  const cols = MONTHS.map((m, i) => ({ key: i, label: m, tick: m }));
  const series = list.map((y, k) => {
    const vals = cols.map((_, m) => (Date.UTC(y, m + 1, 0) < v.from || Date.UTC(y, m, 1) > v.to ? null : 0));
    for (const x of main) if (x.y === y) vals[x.m] += x.abs;
    if (S.yearMode === 'cumulative') { let acc = 0; vals.forEach((n, i) => { if (n !== null) vals[i] = acc += n; }); }
    return { id: y, name: String(y), color: `var(--y${k + 1})`, width: k ? 2 : 3, values: vals };
  });
  const perMonth = S.yearTable === 'avg';
  const cell = (rows, y) => (perMonth && wholeIn(y) ? sum(rows.filter(x => x.y === y && whole.has(SCALES.month.of(x.t))).map(x => x.abs)) / wholeIn(y) : sum(rows.filter(x => x.y === y).map(x => x.abs)));
  const rows = [...groupBy(main, x => x.cat)].map(([cat, r]) => ({ cat, vals: list.map(y => cell(r, y)) })).sort((a, b) => sum(b.vals) - sum(a.vals));
  const asc = [...list.keys()].reverse();
  const change = vals => { if (list.length < 2) return null; const [a, b] = vals; if (!b) return a ? 'new' : ''; const p = (a - b) / b; return Math.abs(p) < 0.005 ? '0%' : h('span', { class: (p > 0) !== inc ? 'up' : 'down' }, `${p > 0 ? '↑' : '↓'} ${Math.abs(p * 100).toFixed(0)}%`); };
  const partial = list.filter(y => wholeIn(y) < 12).sort().map(y => `${y} has ${count(wholeIn(y), 'full month')}`);

  const bs = buckets('month', v.from, v.to), heat = rows.map(r => ({ ...r, months: pivot(main.filter(x => x.cat === r.cat), 'month', bs, () => 1).get(1) }));
  return [
    card('yl', 'Year against year', S.yearMode === 'cumulative' ? `${inc ? 'Income' : 'Spending'} added up from January` : `${inc ? 'Income' : 'Spending'} in each month`, {
      tools: [seg('Mode', [['cumulative', 'Running total'], ['month', 'Each month']], S.yearMode, x => { S.yearMode = x; })],
      chart: () => h('div', {}, legend(series, { lines: true }), plot({ name: 'Year against year', kind: 'lines', columns: cols, series, fmt: money, axis, endLabels: true })),
      table: () => h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Month'), asc.map(i => h('th', { class: 'num' }, list[i])))), h('tbody', {}, cols.map((c, m) => h('tr', { class: 'row' }, h('td', {}, c.label), asc.map(i => h('td', { class: 'num' }, series[i].values[m] === null ? '' : money(series[i].values[m])))))))),
    }),
    card('yt', 'Categories by year', `${perMonth ? 'Average over full months' : 'Totals'}${partial.length ? `. ${partial.join(', ')}` : ''}`, {
      tools: [seg('Figures', [['avg', 'Per month'], ['total', 'Total']], S.yearTable, x => { S.yearTable = x; })],
      chart: () => h('div', { class: 'scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Category'), asc.map(i => h('th', { class: 'num' }, list[i])), list.length > 1 && h('th', { class: 'num' }, `${list[0]} vs ${list[1]}`))),
        h('tbody', {}, rows.map(r => h('tr', { class: 'row' }, h('td', {}, h('button', { type: 'button', class: 'link', onclick: () => setFilter({ cats: [r.cat] }) }, CATEGORIES[r.cat].name)), asc.map(i => h('td', { class: 'num' }, money(r.vals[i]))), list.length > 1 && h('td', { class: 'num' }, change(r.vals))))),
        h('tfoot', {}, h('tr', {}, h('td', {}, 'All'), asc.map(i => h('td', { class: 'num' }, money(sum(rows.map(r => r.vals[i]))))), list.length > 1 && h('td', { class: 'num' }, change(list.map((_, i) => sum(rows.map(r => r.vals[i])))))))))
    }),
    card('hm', 'Every month at a glance', 'Darkness compares a month with the same category’s own highest month', {
      tools: [h('span', { class: 'scale' }, h('span', {}, 'None'), [0, 1, 2, 3, 4, 5, 6, 7].map(i => h('i', { style: { background: `var(--h${i})` } })), h('span', {}, 'Highest'))],
      chart: () => h('div', { class: 'scroll' }, h('div', { class: 'heat', style: { 'grid-template-columns': `150px repeat(${bs.length}, minmax(12px, 1fr))` } },
        h('span', {}), bs.map((b, i) => h('span', { class: 'hd' }, bs.length <= 12 || /^\d/.test(b.tick) || (i === 0 && !/^\d/.test(bs[1]?.tick + bs[2]?.tick)) ? b.tick : '')),
        heat.map(r => { const top = Math.max(...r.months); return [h('button', { type: 'button', class: 'lab', onclick: () => setFilter({ cats: [r.cat] }) }, CATEGORIES[r.cat].name), r.months.map((x, i) => h('span', { class: 'c', style: { background: `var(--h${x ? Math.max(1, Math.ceil(x / top * 7)) : 0})` }, onpointermove: e => showTip(e.clientX, e.clientY, `${CATEGORIES[r.cat].name}, ${bs[i].label}`, [{ name: inc ? 'Received' : 'Spent', value: money(x) }]), onpointerleave: hideTip }))]; }))),
      table: () => matrixTable('Month', bs, heat.map(r => ({ name: CATEGORIES[r.cat].name, values: r.months }))),
    }),
  ];
}

function explore(v) {
  const x = S.x, inc = S.dir === 'in', list = inc ? v.income : v.spend;
  const split = inc && x.split === 'group' ? 'category' : x.split;
  const bs = buckets(x.scale, v.from, v.to), series = seriesFrom(list, split, x.scale, bs), shown = series.filter(k => !S.hidden.has(k.id));
  const pickers = [['Split by', 'split', [...(inc ? [] : [['group', 'Group']]), ['category', 'Category'], ['payee', 'Payee'], ['method', 'Payment type'], ['regular', 'Repeating or not'], ...(S.statements.length ? [['card', 'Card or account']] : []), ['none', 'Nothing']]], ['Across', 'scale', Object.entries(SCALES).map(([k, s]) => [k, s.name])], ['As', 'as', [['stack', 'Stacked columns'], ['share', 'Share of total'], ['lines', 'Lines'], ['pie', 'Pie']]]].filter(p => !(p[1] === 'scale' && x.as === 'pie'));
  const isTable = S.tables.has('ex');
  return [card('ex', `${inc ? 'Income' : 'Spending'}${split === 'none' ? '' : ` by ${{ group: 'group', category: 'category', payee: 'payee', method: 'payment type', card: 'card', regular: 'repeating or not' }[split]}`}`, `${money(sum(list.map(k => k.abs)))} in ${count(list.length, 'payment')}`, {
    tools: pickers.map(([label, key, opts]) => h('label', { class: 'muted' }, `${label} `, h('select', { class: 'field', onchange: e => { x[key] = e.target.value; S.hidden.clear(); renderView(); } }, opts.map(([id, n]) => h('option', { value: id, selected: id === (key === 'split' ? split : x[key]) }, n))))),
    chart: () => (list.length ? x.as === 'pie' ? pie({ name: 'Explore', parts: series, fmt: money, onPick: goTo(split) }) : h('div', {}, split !== 'none' && legend(series, { hidden: S.hidden, toggle: toggleSeries, lines: x.as === 'lines' }), plot({ name: 'Explore', kind: x.as, columns: bs, series: shown, fmt: money, axis, height: 380 })) : h('p', { class: 'muted' }, 'Nothing matches these filters.')),
    table: () => matrixTable(SCALES[x.scale].name, bs, shown),
  }), !isTable && x.as !== 'pie' && series.length > 1 && h('section', { class: 'card' }, h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Name'), ['Share', 'Per month', 'Total'].map(t => h('th', { class: 'num' }, t)))), h('tbody', {}, [...series].sort((a, b) => b.total - a.total).map(k => h('tr', { class: 'row' }, h('td', {}, h('span', { class: 'sw', style: { background: k.color } }), ' ', bdi(k.name)), h('td', { class: 'num' }, `${(k.total / sum(series.map(z => z.total)) * 100).toFixed(1)}%`), h('td', { class: 'num' }, money(k.total / v.months)), h('td', { class: 'num' }, money(k.total))))))))];
}

function payees(v) {
  const list = S.dir === 'out' ? v.spend : v.income;
  const bs = buckets('month', Math.max(v.from, SCALES.month.of(v.to - 335 * DAY)), v.to), at = new Map(bs.map((b, i) => [b.key, i]));
  let rows = [...groupBy(list, x => x.payeeId).values()].map(r => {
    const trend = bs.map(() => 0);
    for (const x of r) { const i = at.get(SCALES.month.of(x.t)); if (i !== undefined) trend[i] += x.abs; }
    const total = sum(r.map(x => x.abs)), cats = groupBy(r, x => x.cat);
    const main = [...cats.values()].sort((a, b) => b.length - a.length)[0][0];
    return { p: r[0].payee, r, trend, total, n: r.length, avg: total / r.length, last: Math.max(...r.map(x => x.t)), main, mixed: cats.size > 1, name: r[0].payee.name, cat: CATEGORIES[main.cat].name, unsure: r.some(unsure) };
  });
  rows = sorted(rows, 'payees', (r, k) => r[k]);
  return [card('payees', S.dir === 'out' ? 'Who you pay' : 'Who pays you', 'Different spellings of the same name are grouped. Change a category and every payment follows.', {
    chart: () => (rows.length ? h('div', {}, h('div', { class: 'scroll' }, h('table', {},
      sortable('payees', [['name', 'Payee'], ['cat', 'Category'], [null, 'Last 12 months'], ['n', 'Payments', 1], ['avg', 'Average', 1], ['last', 'Last', 1], ['total', 'Total', 1]]),
      h('tbody', {}, rows.slice(0, S.limit).map(r => [
        h('tr', { class: `row ${r.unsure ? 'unsure' : ''}` },
          h('td', { class: 'grow' }, h('button', { type: 'button', class: 'link nm', 'aria-expanded': String(S.open === r.p.id), title: r.name, onclick: () => { S.open = S.open === r.p.id ? null : r.p.id; renderView(); } }, bdi(r.name))),
          h('td', {}, categorySelect(r.main, S.dir, cat => setPayeeCategory(r.p, S.dir, cat)), r.mixed && h('span', { class: 'muted', title: 'Some payments have another category' }, ' mixed')),
          h('td', {}, sparkline(r.trend, `Monthly totals for ${r.name}`)),
          h('td', { class: 'num' }, r.n.toLocaleString('en')), h('td', { class: 'num' }, money(r.avg)), h('td', { class: 'num' }, day(r.last)), h('td', { class: 'num' }, money(r.total))),
        S.open === r.p.id && h('tr', { class: 'inner' }, h('td', { colspan: '7' },
          h('form', { class: 'inline', onsubmit: e => { e.preventDefault(); renamePayee(r.p, e.target.elements.nm.value); } },
            h('label', {}, 'Name ', h('input', { class: 'field', name: 'nm', dir: 'auto', value: r.name, list: 'names' })), h('button', { class: 'btn' }, 'Rename'), h('span', { class: 'muted' }, 'Use another payee’s name to merge them.'),
            h('button', { type: 'button', class: 'btn', onclick: () => setFilter({ payee: r.p.id }) }, 'Filter dashboard to this payee')),
          h('datalist', { id: 'names' }, [...S.payees.values()].map(p => h('option', { value: p.name }))),
          txTable(r.r.slice(0, 50)), r.r.length > 50 && h('p', { class: 'muted' }, `Showing the latest 50 of ${r.r.length}.`))),
      ])))), showMore(rows.length)) : h('p', { class: 'muted' }, 'Nothing matches these filters.')),
  })];
}

const matchesRecurring = r => r.payee.tx.some(x => matches(x));

function recurringView(v) {
  const all = S.recurring.filter(matchesRecurring), live = all.filter(r => r.active), gone = all.filter(r => !r.active).sort((a, b) => b.last - a.last);
  const bills = live.filter(r => spending({ out: true, cat: r.cat, t: r.last }));
  const typical = sum(v.spend.map(x => x.abs)) / v.months, per = sum(bills.map(r => r.perMonth));
  const table = (rows, stopped) => h('div', { class: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, 'Payee'), h('th', {}, 'Category'), h('th', {}, 'How often'), h('th', { class: 'num' }, 'Amount'), h('th', {}, 'Price change'), h('th', { class: 'num' }, stopped ? 'Last paid' : 'Next expected'), h('th', { class: 'num' }, stopped ? 'Paid in total' : 'Per year'))),
    h('tbody', {}, rows.map(r => h('tr', { class: 'row' }, h('td', { class: 'grow' }, payeeLink(r.payee)), h('td', {}, CATEGORIES[r.cat].name), h('td', {}, r.cadence),
      h('td', { class: 'num' }, `${r.fixed ? '' : 'about '}${money(r.typical, r.typical < 1000 ? 2 : 0)}`),
      h('td', {}, r.change ? h('span', { class: r.change.to > r.change.from ? 'up' : 'down' }, `${r.change.to > r.change.from ? '↑' : '↓'} from ${money(r.change.from, r.change.from < 1000 ? 2 : 0)}`) : ''),
      h('td', { class: 'num' }, day(stopped ? r.last : r.next)), h('td', { class: 'num' }, money(stopped ? sum(r.values) : r.perMonth * 12)))))));
  return [
    card('rec', 'Repeating payments', live.length ? `${money(per)} a month, ${money(per * 12)} a year${typical ? `. That is ${Math.round(per / typical * 100)}% of your average month` : ''}${bills.length < live.length ? '. Savings transfers are listed but not added up' : ''}` : null, { chart: () => (live.length ? table(live) : h('p', { class: 'muted' }, 'No repeating payments found in this selection.')) }),
    gone.length > 0 && card('gone', 'Stopped or finished', 'These used to repeat, but the last expected payment never came', { chart: () => table(gone, true) }),
  ];
}

function txTable(rows, sort) {
  const cols = [['t', 'Date'], ['name', 'Payee'], ['cat', 'Category'], ['method', 'Paid by'], ['amount', 'Amount', 1]];
  return h('div', { class: 'scroll' }, h('table', {}, sort ? sortable('tx', cols) : h('thead', {}, h('tr', {}, cols.map(([, n, num]) => h('th', { class: num && 'num' }, n)))),
    h('tbody', {}, rows.map(x => h('tr', { class: `row ${unsure(x) ? 'unsure' : ''}` }, h('td', { class: 'num', style: { 'text-align': 'left' } }, day(x.t)),
      h('td', { class: 'grow' }, payeeLink(x.payee), h('div', { class: 'sub' }, bdi([x.desc === x.payee.name ? '' : x.desc, x.details, x.memo].filter(Boolean).join(' · '), 'full'))),
      h('td', {}, categorySelect(x, x.out ? 'out' : 'in', (cat, only) => changeFrom(x, cat, only), reach(x))), h('td', {}, x.method === 'other' ? '' : METHODS[x.method].name),
      h('td', { class: `num ${x.out ? '' : 'down'}` }, `${x.out ? '' : '+'}${money(x.abs, 2)}`))))));
}

function transactions(v) {
  const rows = sorted(S.txAll ? v.now : v.now.filter(x => x.out === (S.dir === 'out')), 'tx', (x, k) => ({ name: x.payee.name, cat: CATEGORIES[x.cat].name, method: METHODS[x.method].name }[k] ?? x[k]));
  const save = () => {
    const safe = c => { const t = String(c); return `"${(/^[=+@\t]|^-(?!\d)/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`; };
    download(`transactions-${iso(v.from)}-to-${iso(v.to)}.csv`, 'text/csv', '\ufeff' + [['Date', 'Payee', 'Category', 'Group', 'Paid by', 'Amount', 'Description', 'Details', 'Note', 'Reference'], ...rows.map(x => [iso(x.t), x.payee.name, CATEGORIES[x.cat].name, GROUPS[x.group].name, METHODS[x.method].name, x.amount, x.desc, x.details, x.memo, x.ref])].map(r => r.map(safe).join(',')).join('\r\n'));
  };
  return [card('tx', count(rows.length, 'transaction'), `${money(sum(rows.filter(x => x.out).map(x => x.abs)))} out, ${money(sum(rows.filter(x => !x.out).map(x => x.abs)))} in. Pick another category to change it. Dashed ones are guesses; hover one to see why.`, {
    tools: [h('button', { type: 'button', class: 'btn', onclick: save }, 'Download CSV')],
    chart: () => h('div', {}, txTable(rows.slice(0, S.limit), true), showMore(rows.length)),
  })];
}

/* ---------- the Categorize tab ---------- */

function categorize(v) {
  const isOut = S.dir === 'out', cards = [];
  const groups = [...groupBy(v.now.filter(x => x.out === isOut && x.method !== 'check' && !x.listed), x => x.payeeId).values()].map(r => ({ p: r[0].payee, r, total: sum(r.map(x => x.abs)), kind: r.some(x => x.conf === 'none') ? 'none' : r.some(x => x.conf === 'guess') ? 'guess' : 'done' })).sort((a, b) => b.total - a.total);
  const n = k => groups.filter(g => g.kind === k).length, rows = S.todo === 'all' ? groups : groups.filter(g => g.kind === S.todo);
  const chosen = rows.filter(g => S.picked.has(g.p.id));
  const apply = (list, catOf, text) => {
    S.picked.clear();
    applyRule(list.map(g => ({ keys: [...g.p.keys], [S.dir]: catOf(g) })), text);
  };
  const main = g => g.r.find(x => x.conf === (g.kind === 'done' ? x.conf : g.kind)) || g.r[0];
  const example = g => { const x = main(g); return [x.desc, x.details, x.memo].filter(t => t && t !== g.p.name).join(' · '); };
  const chooser = (label, change) => catButton({ label, dir: S.dir, change });
  cards.push(h('section', { class: 'card', 'aria-label': 'Categorize payees' },
    h('header', {}, h('div', {}, h('h2', {}, 'Choose a category'), h('p', {}, 'Your choice applies to every payment with that payee. Largest amounts first.')),
      h('div', { class: 'tools' }, h('button', { type: 'button', class: 'btn', onclick: () => editCategory(null, S.dir, id => toast(`${CATEGORIES[id].name} is now in every category menu.`)) }, 'New category'), seg('Show', [['none', `No category (${n('none')})`], ['guess', `Guesses (${n('guess')})`], ['all', `All (${groups.length})`]], S.todo, x => { S.todo = x; S.limit = 100; S.picked.clear(); }))),
    chosen.length > 0 && h('div', { class: 'notice bulk' }, h('strong', {}, `${chosen.length} selected`), chooser('Set category to…', cat => apply(chosen, () => cat, `${CATEGORIES[cat].name} now applies to ${count(chosen.length, 'payee')}.`)),
      chosen.some(g => g.kind === 'guess') && h('button', { type: 'button', class: 'btn', onclick: () => { const list = chosen.filter(g => g.kind === 'guess'); apply(list, g => main(g).cat, `Kept the guess for ${count(list.length, 'payee')}.`); } }, 'Guesses are right'),
      h('button', { type: 'button', class: 'link', onclick: () => { S.picked.clear(); renderView(); } }, 'Clear selection')),
    rows.length ? h('div', {}, h('div', { class: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, h('input', { type: 'checkbox', 'aria-label': 'Select all', checked: chosen.length === rows.length, onchange: e => { S.picked = new Set(e.target.checked ? rows.map(g => g.p.id) : []); renderView(); } })), ['Payee', 'Category', ''].map(t => h('th', {}, t)), ['Payments', 'Total'].map(t => h('th', { class: 'num' }, t)))),
      h('tbody', {}, rows.slice(0, S.limit).map(g => h('tr', { class: 'row' },
        h('td', {}, h('input', { type: 'checkbox', 'aria-label': `Select ${g.p.name}`, checked: S.picked.has(g.p.id), onchange: e => { e.target.checked ? S.picked.add(g.p.id) : S.picked.delete(g.p.id); renderView(); } })),
        h('td', { class: 'grow' }, h('button', { type: 'button', class: 'link nm', title: 'See these payments', onclick: () => { S.tab = 'tx'; setFilter({ payee: g.p.id }); } }, bdi(g.p.name)), h('div', { class: 'sub' }, bdi(example(g), 'full'))),
        h('td', {}, g.kind === 'none' ? chooser('Choose…', cat => setPayeeCategory(g.p, S.dir, cat)) : h('div', { class: g.kind === 'guess' ? 'unsure' : null }, categorySelect(main(g), S.dir, cat => setPayeeCategory(g.p, S.dir, cat)))),
        h('td', {}, g.kind === 'guess' && h('button', { type: 'button', class: 'btn', title: main(g).why, onclick: () => setPayeeCategory(g.p, S.dir, main(g).cat) }, 'That’s right')),
        h('td', { class: 'num' }, g.r.length.toLocaleString('en')), h('td', { class: 'num' }, money(g.total))))))), showMore(rows.length))
      : h('p', { class: 'muted' }, S.todo === 'none' ? 'Everything here has a category.' : 'Nothing to show.')));

  cards.push(checksCard(v, chooser));

  // "Anything that says X, or costs Y, is Z"
  const d = S.draft, hint = h('span', { class: 'muted', role: 'status' });
  const amount = t => (t === '' || !Number.isFinite(+t) ? undefined : Math.abs(+t));
  const fromDraft = () => { const [a, b] = [amount(d.min), amount(d.max)], flip = a !== undefined && b !== undefined && a > b; return JSON.parse(JSON.stringify({ text: clean(d.text) || undefined, min: flip ? b : a, max: flip ? a : b, method: d.method || undefined, cat: d.cat })); };
  const usable = r => norm(r.text ?? '').length > 1 || r.min !== undefined || r.max !== undefined;
  const recount = () => { const r = fromDraft(), hit = usable(r) && r.cat ? S.tx.filter(x => ruleMatches(r, x)) : null; hint.textContent = !hit ? '' : hit.length ? `Matches ${count(hit.length, 'payment')}, ${money(sum(hit.map(x => x.abs)))}` : 'Matches nothing yet'; };
  recount();
  const payeeName = keys => [...S.payees.values()].find(p => keys.some(k => p.keys.has(k)))?.name ?? keys[0];
  const drop = (change, text) => { const before = structuredClone(S.rules); change(); setRules(S.rules); recompute(); toast(text, 'Undo', () => { setRules(before); recompute(); }); };
  const changes = [
    ...S.rules.words.map(w => [describeRule(w), [w.name && ['named ', { name: w.name }], w.cat && [CATEGORIES[w.cat].name]].filter(Boolean).flatMap((t, i) => (i ? [', ', ...t] : t)), () => { S.rules.words = S.rules.words.filter(q => q !== w); }]),
    ...[...S.rules.payees].reverse().map(p => [[{ name: payeeName(p.keys) }], [[p.name && 'renamed', p.out && CATEGORIES[p.out].name, p.in && `${CATEGORIES[p.in].name} (income)`].filter(Boolean).join(', ')], () => { S.rules.payees = S.rules.payees.filter(q => q !== p); }]),
    ...Object.entries(S.rules.single).map(([key, cat]) => { const x = S.tx.find(q => txKey(q) === key); return [x ? [{ name: x.payee.name }, `, ${day(x.t)}, ${money(x.abs)}`] : ['One payment'], [CATEGORIES[cat]?.name ?? cat], () => { delete S.rules.single[key]; }]; }),
  ];
  const rich = list => list.map(t => (t.name ? bdi(t.name) : t));
  const field = (key, props) => h('input', { class: 'field', value: d[key], oninput: e => { d[key] = e.target.value; recount(); }, ...props });
  const made = Object.entries(S.rules.cats);
  // Deleting a category lets go of everything that pointed to it; those payments are categorized automatically again.
  const remove = id => drop(() => {
    const { [id]: _, ...cats } = S.rules.cats, gone = v => v === id;
    S.rules = { ...S.rules, cats, single: Object.fromEntries(Object.entries(S.rules.single).filter(([, v]) => !gone(v))),
      payees: S.rules.payees.map(p => Object.fromEntries(Object.entries(p).filter(([k, v]) => k === 'keys' || k === 'name' || !gone(v)))).filter(p => p.name || p.out || p.in),
      words: S.rules.words.map(({ cat, ...w }) => (gone(cat) || !cat ? w : { ...w, cat })).filter(w => w.cat || w.name) };
  }, `${CATEGORIES[id].name} is deleted. Its payments are categorized automatically again.`);
  if (made.length) cards.push(h('section', { class: 'card', 'aria-label': 'Your categories' },
    h('header', {}, h('div', {}, h('h2', {}, 'Your categories'), h('p', {}, 'The ones you added. They are in every category menu.'))),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Category'), h('th', {}, 'Group'), h('th', { class: 'num' }, 'Payments'), h('th', { class: 'num' }, 'Total'), h('th', {}))),
      h('tbody', {}, made.map(([id, c]) => { const r = v.now.filter(x => x.cat === id); return h('tr', { class: 'row' }, h('td', {}, bdi(c.name)), h('td', {}, GROUPS[c.group].name), h('td', { class: 'num' }, r.length.toLocaleString('en')), h('td', { class: 'num' }, money(sum(r.map(x => x.abs)))),
        h('td', { class: 'num' }, h('button', { type: 'button', class: 'link', onclick: () => editCategory(id, null) }, 'Change'), ' ', h('button', { type: 'button', class: 'link', onclick: () => remove(id) }, 'Delete'))); }))))));
  cards.push(h('section', { class: 'card', 'aria-label': 'Your rules' },
    h('header', {}, h('div', {}, h('h2', {}, 'Your rules'), h('p', {}, 'Fill in text, an amount, or both. Text is looked for in the payee, description and comment, in any language.')), hasRules() && h('div', { class: 'tools' },
      h('button', { type: 'button', class: 'btn', onclick: backUp }, 'Download a copy'), h('button', { type: 'button', class: 'btn', title: 'Removes your choices, rules and names. Your own categories stay.', onclick: () => drop(() => { S.rules = { ...noRules(), links: S.rules.links, cats: S.rules.cats }; }, 'All your category choices are gone.') }, 'Forget all'))),
    h('form', { class: 'inline', onsubmit: e => { e.preventDefault(); const rule = fromDraft(); if (!usable(rule) || !rule.cat) { toast('Enter some text or an amount, and choose a category.'); return; } S.draft = noDraft(); applyRule(rule, `${CATEGORIES[rule.cat].name} now applies to everything this rule matches.`); } },
      h('label', {}, 'Contains ', field('text', { dir: 'auto' })),
      h('label', {}, 'Amount from ', field('min', { type: 'number', step: 'any', min: 0, class: 'field amt' })), h('label', {}, 'to ', field('max', { type: 'number', step: 'any', min: 0, class: 'field amt' })),
      h('label', {}, 'Paid by ', h('select', { class: 'field', onchange: e => { d.method = e.target.value; recount(); } }, h('option', { value: '' }, 'Anything'), Object.entries(METHODS).filter(([id]) => id !== 'other').map(([id, m]) => h('option', { value: id, selected: id === d.method }, m.name)))),
      h('span', { class: 'is' }, 'is ', catButton({ cat: d.cat, label: 'Choose a category', dir: 'both', change: id => { d.cat = id; renderView(); } })),
      h('button', { class: 'btn primary' }, 'Add rule'), hint),
    changes.length > 0 && h('table', {}, h('thead', {}, h('tr', {}, ['Your changes', 'Category', ''].map(t => h('th', {}, t)))), h('tbody', {}, changes.map(([what, cat, remove]) => h('tr', { class: 'row' }, h('td', {}, rich(what)), h('td', {}, rich(cat)), h('td', { class: 'num' }, h('button', { type: 'button', class: 'link', onclick: () => drop(remove, 'Change removed.') }, 'Remove')))))),
    h('p', { class: 'muted' }, 'When choices disagree, the narrower one wins: a single payment, then a rule with an amount or payment type, then a payee, then text alone. ', S.saving ? 'Your choices are saved on this computer.' : 'Your choices are not being saved right now.')));
  return cards;
}

function describeRule(w) {
  const about = w.min !== undefined && w.max !== undefined ? (w.min === w.max ? ` of ${money(w.min, w.min % 1 ? 2 : 0)}` : ` from ${money(w.min)} to ${money(w.max)}`) : w.min !== undefined ? ` of ${money(w.min)} or more` : w.max !== undefined ? ` up to ${money(w.max)}` : '';
  return [`${w.method ? `Paid by ${METHODS[w.method].name.toLowerCase()}` : 'Payments'}${about}`, ...(w.text ? [' containing ', { name: w.text }] : []), ...(w.like ? [' with a comment like ', { name: w.like }] : []), w.dir === 'in' ? ' (income)' : ''];
}

/* Checks name nobody, so they are sorted by what they do have: the comment, the amount, or one at a time. */
function checksCard(v, chooser) {
  const list = v.now.filter(x => x.out === (S.dir === 'out') && x.method === 'check');
  if (!list.length) return null;
  const groups = groupChecks(list, S.checksBy).map(g => {
    // Keep using the wording of the rule you already have, so changing it does not add a second one.
    const mine = g.kind === 'each' ? null : S.rules.words.findLast(w => w.method === 'check' && w.dir === g.rule.dir && (g.kind === 'note' ? w.like && alike(w.like, g.label) : w.min === g.rule.min && w.max === g.rule.max));
    const { cat, name, ...rule } = mine || g.rule, x = g.rows[0];
    return { ...g, rule, name: mine?.name ?? '', total: sum(g.rows.map(q => q.abs)), main: x, mixed: new Set(g.rows.map(q => q.cat)).size > 1, open: g.rows.some(unsure) };
  }).sort((a, b) => b.open - a.open || b.total - a.total);
  const dates = g => { const t = g.rows.map(x => x.t), a = Math.min(...t), b = Math.max(...t); return a === b ? day(a) : `${day(a)} to ${day(b)}`; };
  const setCat = (g, cat) => (g.kind === 'each' ? setOneCategory(g.main, cat) : applyRule({ ...g.rule, cat }, `${CATEGORIES[cat].name} now applies to ${count(g.rows.length, 'check')}.`));
  return h('section', { class: 'card', 'aria-label': 'Checks' },
    h('header', {}, h('div', {}, h('h2', {}, 'Checks'), h('p', {}, { similar: 'Grouped by similar comment, or by amount when there is no comment.', amount: 'Grouped by amount: checks for the same sum are often the same thing.', each: 'Every check on its own.' }[S.checksBy], S.checksBy === 'each' ? '' : ' Your choice also applies to future checks like these.')),
      h('div', { class: 'tools' }, seg('Group checks by', [['similar', 'Similar comment'], ['amount', 'Amount'], ['each', 'One by one']], S.checksBy, x => { S.checksBy = x; S.limit = 100; }))),
    h('div', { class: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Check', 'Category', S.checksBy !== 'each' && 'Who it is for'].filter(Boolean).map(t => h('th', {}, t)), ['Checks', 'Total'].map(t => h('th', { class: 'num' }, t)))),
      h('tbody', {}, groups.slice(0, S.limit).map(g => h('tr', { class: 'row' },
        h('td', { class: 'grow' }, g.kind === 'note' ? bdi(g.label, 'nm') : h('span', { class: 'nm' }, money(g.main.abs, g.main.abs % 1 ? 2 : 0)), h('div', { class: 'sub' }, bdi([dates(g), g.rows.length === 1 ? [g.main.details, g.main.memo, g.main.ref && `no. ${g.main.ref}`].filter(Boolean).join(' · ') : ''].filter(Boolean).join(' · '), 'full'))),
        h('td', {}, g.open && g.main.conf === 'guess' && g.main.cat === 'people' && !g.mixed ? chooser('Choose…', cat => setCat(g, cat)) : h('div', { class: g.open ? 'unsure' : null }, categorySelect(g.main, S.dir, cat => setCat(g, cat)), g.mixed && h('span', { class: 'muted', title: 'Some of these checks have another category' }, ' mixed'))),
        S.checksBy !== 'each' && h('td', {}, h('input', { class: 'field', dir: 'auto', 'aria-label': 'Who it is for', placeholder: 'Optional name', value: g.name, onchange: e => { const name = clean(e.target.value); if (name) applyRule({ ...g.rule, name }, `${count(g.rows.length, 'check')} now listed under ${name}.`); else if (g.name) { const before = structuredClone(S.rules); S.rules.words = S.rules.words.map(w => (ruleId(w) === ruleId(g.rule) ? (({ name: _, ...rest }) => rest)(w) : w)).filter(w => w.cat || w.name); setRules(S.rules); recompute(); toast('Name removed.', 'Undo', () => { setRules(before); recompute(); }); } } })),
        h('td', { class: 'num' }, g.rows.length.toLocaleString('en')), h('td', { class: 'num' }, money(g.total))))))), showMore(groups.length));
}

/* ---------- the Cards tab ---------- */

function cardsView(v) {
  const spent = v.spend.filter(x => x.isCard), bs = buckets('month', v.from, v.to), out = [];
  const billDay = q => (q.charge ? (q.charge.from === q.charge.to ? day(q.charge.to) : SCALES.month.label(q.charge.from)) : `after ${day(q.last)}`);
  const list = [...S.statements].sort((a, b) => b.when - a.when || a.name.localeCompare(b.name)), lost = list.filter(q => q.state === 'missing');
  if (spent.length) {
    const series = seriesFrom(spent, 'card', 'month', bs), shown = series.filter(x => !S.hidden.has(x.id));
    out.push(card('cc', 'Spending by card', null, {
      chart: () => h('div', {}, legend(series, { hidden: S.hidden, toggle: toggleSeries }), plot({ name: 'Spending by card', columns: bs, series: shown, fmt: money, axis })), table: () => matrixTable('Month', bs, shown),
    }), h('section', { class: 'card' }, h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Card'), ['Payments', 'Average payment', 'Per month', 'Total'].map(t => h('th', { class: 'num' }, t)))),
      h('tbody', {}, [...groupBy(spent, x => x.account)].map(([id, r]) => [id, r, sum(r.map(x => x.abs))]).sort((a, b) => b[2] - a[2]).map(([id, r, t]) => h('tr', { class: 'row' }, h('td', {}, h('button', { type: 'button', class: 'link', title: 'See these payments', onclick: () => { S.tab = 'tx'; setFilter({ q: S.cardNames.get(id) }); } }, bdi(S.cardNames.get(id)))), h('td', { class: 'num' }, r.length.toLocaleString('en')), h('td', { class: 'num' }, money(t / r.length)), h('td', { class: 'num' }, money(t / v.months)), h('td', { class: 'num' }, money(t)))))))));
  }
  const tell = q => ({
    matched: () => `Matches ${q.bills.length > 1 ? `${q.bills.length} bills` : `the bill of ${day(q.bills[0].t)}`}${q.how === 'together' ? ', paid together with another card' : ''}`,
    near: () => [`Bill of ${day(q.bills[0].t)}. `, q.diff > 0 ? 'The unlisted part still counts, as a card bill.' : 'Everything listed counts, so your spending is higher than the charge.', q.clue && h('div', {}, 'Same amount as ', bdi(q.clue.payee.name), `, ${day(q.clue.bought ?? q.clue.t)}${q.diff > 0 ? ', listed in another statement' : ''}`)],
    missing: () => 'No bill with this amount found, so it may be counted twice', upcoming: () => 'Not charged yet', before: () => 'Charged before your bank file starts',
    alone: () => 'Add your bank file to match it', skipped: () => 'Not paid from this account', credit: () => 'Nothing to pay',
  }[q.state]());
  const pick = (q, value) => { const before = structuredClone(S.rules); if (value) S.rules.links[q.key] = value; else delete S.rules.links[q.key]; setRules(S.rules); recompute(); toast('Match changed.', 'Undo', () => { setRules(before); recompute(); }); };
  if (list.length) {
    const off = list.filter(q => q.state === 'near'), wrong = [...lost, ...off], billed = new Set(list.flatMap(q => q.bills)), linked = list.filter(q => q.bills.length);
    const only = S.cardsShow === 'off' && wrong.length > 0, rows = only ? wrong : [...wrong, ...list.filter(q => !wrong.includes(q))];
    const fig = (label, value, bad) => h('div', { class: bad ? 'bad' : null }, h('div', { class: 'muted' }, label), h('strong', {}, value));
    const gapOf = q => (q.state === 'near' ? h('span', { class: 'tag' }, `${money(Math.abs(q.diff), 2)} ${q.diff > 0 ? 'not listed' : 'not charged'}`) : q.state === 'missing' ? h('span', { class: 'tag' }, 'No bill') : q.bills.length ? h('span', { class: 'muted' }, 'None') : '');
    out.unshift(h('section', { class: 'card', 'aria-label': 'Card statements' },
      h('header', {}, h('div', {}, h('h2', {}, 'Bank bills against statements'), h('p', {}, wrong.length ? `${count(wrong.length, 'statement')} ${wrong.length === 1 ? 'needs' : 'need'} a look. Open one to see its payments.` : linked.length ? 'Everything adds up. A bill is left out of your spending, and its listed payments count instead.' : 'No statement is matched to a bank bill yet.')),
        wrong.length > 0 && h('div', { class: 'tools' }, seg('Show statements', [['all', `All (${list.length})`], ['off', `Differences (${wrong.length})`]], only ? 'off' : 'all', x => { S.cardsShow = x; S.limit = 100; }))),
      linked.length > 0 && h('div', { class: 'figs' }, fig('Charged by the bank', money(sum([...billed].map(b => b.billed)), 2)), fig('Listed in statements', money(sum(linked.map(q => q.total)), 2)),
        off.some(q => q.diff > 0) && fig('Charged, not listed', money(sum(off.map(q => Math.max(0, q.diff))), 2), true), off.some(q => q.diff < 0) && fig('Listed, not charged', money(sum(off.map(q => Math.max(0, -q.diff))), 2), true), !off.length && fig('Difference', 'None')),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Charged', 'Card'].map(t => h('th', {}, t)), ['Payments', 'Statement', 'Bank bill', 'Difference'].map(t => h('th', { class: 'num' }, t)), ['', ''].map(t => h('th', {}, t)))),
        h('tbody', {}, rows.slice(0, S.limit).map(q => { const key = `st:${q.key}`, isOpen = S.open === key; return [h('tr', { class: `row ${wrong.includes(q) ? 'off' : ''}` }, h('td', {}, billDay(q)), h('td', {}, bdi(q.name)),
          h('td', { class: 'num' }, h('button', { type: 'button', class: 'link', 'aria-expanded': String(isOpen), title: 'Show the payments', onclick: () => { S.open = isOpen ? null : key; renderView(); } }, q.rows.length.toLocaleString('en'))), h('td', { class: 'num' }, money(q.total, 2)), h('td', { class: 'num' }, q.billed === null ? '' : money(q.billed, 2)), h('td', { class: 'num' }, gapOf(q)),
          h('td', { class: 'why' }, tell(q)), h('td', {}, (['missing', 'near', 'skipped'].includes(q.state) || q.how === 'yours') && h('select', { class: 'field pickbill', 'aria-label': `Bank bill for ${q.name}, ${billDay(q)}`, onchange: e => pick(q, e.target.value) },
            h('option', { value: '' }, q.how === 'yours' || q.state === 'skipped' ? 'Work it out' : q.bills.length ? 'Change the bill…' : 'Choose a bill…'), q.choices.map(b => h('option', { value: billKey({ ...b, amount: -(b.billed ?? b.abs) }), selected: q.how === 'yours' && q.bills.includes(b) }, `${day(b.t)}, ${b.payee.name}, ${money(b.billed ?? b.abs, 2)}`)), h('option', { value: 'none', selected: q.state === 'skipped' }, 'Not paid from this account')))),
          isOpen && h('tr', { class: 'inner' }, h('td', { colspan: '8' }, txTable([...q.rows].sort((a, b) => b.t - a.t))))]; })))), showMore(rows.length)));
  }
  const bare = [...S.bills].sort((a, b) => b.t - a.t), table = bare.slice(0, 60);
  if (bare.length || S.tx.some(x => !x.isCard)) out.push(h('section', { class: 'card', 'aria-label': 'Bills without a statement' },
    h('header', {}, h('div', {}, h('h2', {}, bare.length ? `${count(bare.length, 'card bill')} without a statement` : 'Every card bill has its statement'), h('p', {}, bare.length ? 'These count as one lump sum until you add the statement for that month.' : list.length ? '' : 'No card bills were found in your bank file.')), bare.length > 0 && h('div', { class: 'tools' }, h('button', { type: 'button', class: 'btn', onclick: () => $('file').click() }, 'Add card statements'))),
    bare.length > 0 && h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Charged'), h('th', {}, 'Bill'), h('th', { class: 'num' }, 'Amount'))), h('tbody', {}, table.map(b => h('tr', { class: 'row' }, h('td', {}, day(b.t)), h('td', {}, bdi(b.payee.name)), h('td', { class: 'num' }, money(b.abs, 2))))))),
    bare.length > 60 && h('p', { class: 'muted' }, `Showing the latest 60 of ${bare.length}.`)));
  return out.length ? out : [h('section', { class: 'card' }, h('p', { class: 'muted' }, 'Nothing here yet. Add your card statements together with your bank file.'))];
}

const nothing = () => [h('section', { class: 'card' }, h('p', {}, 'Nothing matches these filters. '), h('button', { type: 'button', class: 'btn more', onclick: () => resetFilters() }, 'Reset filters'))];
const resetFilters = () => { S.f = noFilters(); S.scale = 'month'; S.zoomedFrom = null; render(); };
const openFlow = (at = null) => { if (S.flow.scale !== S.scale) S.flow.scale = S.scale; S.flow.start = 1; S.flow.at = at; go('flow'); };
const go = tab => { S.tab = tab; S.limit = 100; renderView(); scrollTo(0, 0); };

/* ---------- frame ---------- */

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
  if (S.tab === 'flow') return f.payee || changed ? [h('div', { class: 'cats' }, f.payee && off(S.payees.get(f.payee)?.name ?? f.payee, { payee: null }), f.savings && off('Savings counted', { savings: false }), f.returned && off('Returned savings counted', { returned: false }), f.cards && off('Card bills counted', { cards: false }), h('button', { type: 'button', class: 'link', onclick: resetFilters }, 'Reset'))] : [];
  return [
    h('div', { class: 'cats', role: 'group', 'aria-label': 'Category groups' }, side() === S.dir && !['cards', 'recurring'].includes(S.tab) && way,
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

const hasRules = () => S.rules.payees.length + S.rules.words.length + Object.keys(S.rules.single).length > 0;
const backUp = () => download('my-categories.json', 'application/json', JSON.stringify({ kind: RULES_KIND, ...S.rules }, null, 1));

/* ---------- the PDF ---------- */

/** What is filtered, in words. The period is always in the report's title. */
function filterWords() {
  const f = S.f, words = [];
  if (f.cats) { const left = new Set(f.cats); for (const g of Object.keys(GROUPS)) { const ids = groupIds(g); if (ids.length && ids.every(id => left.has(id))) { words.push(GROUPS[g].name); ids.forEach(id => left.delete(id)); } } for (const id of left) words.push(CATEGORIES[id].name); }
  if (f.payee) words.push(S.payees.get(f.payee)?.name ?? f.payee);
  if (f.q) words.push(`containing “${f.q}”`);
  if (f.min !== '') words.push(`from ${money(+f.min)}`);
  if (f.max !== '') words.push(`up to ${money(+f.max)}`);
  if (f.savings) words.push('savings counted as spending');
  if (f.returned) words.push('returned savings and loans counted as income');
  if (f.cards) words.push('card bills counted as well as their purchases');
  return words;
}
const TITLE = document.title;
/** Runs for the button and for the browser's own Print command alike. */
function buildReport() {
  const v = S.tx.length ? slice() : null;
  if (!v?.now.length) { $('report').replaceChildren(); return; }
  document.title = `Spending ${iso(v.from)} to ${iso(v.to)}`; // becomes the file name
  $('report').replaceChildren(...report(v, { money, spending, earning, statements: S.statements, loneBills: S.bills, filters: filterWords(), made: Date.now(),
    recurring: S.recurring.filter(r => r.active && matchesRecurring(r) && spending({ out: true, cat: r.cat, t: r.last })) }));
}
function exportPdf() {
  if (!slice().now.length) { toast('Nothing matches these filters, so there is nothing to export.'); return; }
  toast('In the print window, choose “Save as PDF”. Long reports take a moment.');
  setTimeout(() => print(), 60);
}

function renderTop() {
  const status = $('status'), actions = $('actions');
  const isDark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = h('button', { type: 'button', class: 'btn', onclick: () => { document.documentElement.dataset.theme = isDark ? 'light' : 'dark'; renderTop(); } }, isDark ? 'Light' : 'Dark');
  if (!S.sheets.length) { status.replaceChildren(); actions.replaceChildren(...(S.stuck ? [h('button', { type: 'button', class: 'btn', onclick: clearFiles }, 'Clear')] : []), theme); return; }
  const ok = sum(S.sheets.map(x => x.result.check.ok)), total = sum(S.sheets.map(x => x.result.check.total)), skipped = sum(S.sheets.map(x => x.result.skipped.length));
  const bits = [count(S.raw.length, 'transaction')];
  if (S.tx.length) bits.push(`${day(S.start)} to ${day(S.end)}`);
  if (total) bits.push(ok === total ? 'running balance checks out' : `running balance breaks in ${count(total - ok, 'place')}`);
  if (skipped) bits.push(`${count(skipped, 'row')} skipped`);
  if (S.duplicates) bits.push(`${count(S.duplicates, 'duplicate')} removed`);
  if (S.reading) bits.push(`reading ${count(S.reading.total, 'unclear description')}${S.reading.done ? `, ${S.reading.done} done` : ''}…`);
  const off = S.sheets.filter(x => x.result.totals.some(q => Math.abs(q.said - q.got) > 0.05)).length, foreign = S.sheets.filter(x => x.foreign).length;
  if (off) bits.push(`${count(off, 'statement')} ${off === 1 ? 'does' : 'do'} not add up to the printed total`);
  if (foreign) bits.push(`${count(foreign, 'file')} in another currency left out`);
  if (!S.kept) bits.push('files are not being saved');
  if (!S.saving) bits.push('category choices are not being saved');
  if (S.modelFailed) bits.push('language model unavailable, using keywords only');
  status.replaceChildren(bits.join(' · '));
  actions.replaceChildren(
    h('button', { type: 'button', class: 'btn', onclick: () => $('file').click() }, 'Add file'),
    h('button', { type: 'button', class: 'btn', onclick: openImport }, 'Check import'),
    h('button', { type: 'button', class: 'btn', title: 'Everything in the current filter, as a document', onclick: exportPdf }, 'Export PDF'),
    h('button', { type: 'button', class: 'btn', title: 'Removes your files from this browser. Your category choices stay.', onclick: clearFiles }, 'Clear'),
    theme);
}

function render() {
  hideTip();
  renderTop();
  const main = $('main');
  if (!S.sheets.length) {
    main.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'zone' },
      h('h2', {}, 'Drop your Bank Leumi files here'),
      h('p', {}, 'The account movements (.xlsx) and the card statements (.xls, one per card and month), as downloaded from Leumi’s website. Add them all at once, overlapping periods are fine.'),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn primary', onclick: () => $('file').click() }, 'Choose files'), h('button', { type: 'button', class: 'btn', onclick: () => { const sheet = demoSheet(); S.sheets = [{ demo: true, file: 'Made-up data', sheet, layout: detectLayout(sheet) }]; rebuild(); } }, 'Try it with made-up data'))),
      h('p', { class: 'after' }, 'Your files stay on this computer. They are read and kept in this browser, so they are still here after a refresh, until you press Clear.'),
      hasRules() && h('p', { class: 'after' }, `${count(S.rules.payees.length + S.rules.words.length + Object.keys(S.rules.single).length, 'saved category choice')} will be applied.`)));
    return;
  }
  if (!S.tx.length) { main.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'zone' }, h('h2', {}, 'No transactions found yet'), h('p', {}, 'Tell the dashboard which columns hold the date and the amount.'), h('button', { type: 'button', class: 'btn primary', onclick: openImport }, 'Choose columns')))); return; }
  const focus = document.activeElement?.closest?.('.filters') ? document.activeElement.getAttribute('aria-label') : null;
  main.replaceChildren(h('div', { class: 'filterbox' }, filterBar(), h('div', { id: 'catbar' })), h('div', { class: 'tabs', role: 'tablist' }, Object.entries(VIEWS).map(([id, [name]]) => h('button', { type: 'button', role: 'tab', id: `tab-${id}`, onclick: () => go(id), onkeydown: e => { const ids = Object.keys(VIEWS), d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = ids[(ids.indexOf(id) + d + ids.length) % ids.length]; go(n); $(`tab-${n}`).focus(); } } }, name))), h('div', { id: 'view', role: 'tabpanel' }));
  if (focus) document.querySelector(`.filters [aria-label="${focus}"]`)?.focus();
  renderView();
}

function renderView() {
  hideTip();
  for (const id of Object.keys(VIEWS)) { const b = $(`tab-${id}`); b.setAttribute('aria-selected', String(id === S.tab)); b.tabIndex = id === S.tab ? 0 : -1; }
  const v = slice(), loose = v.now.filter(x => x.method === 'check' && unsure(x));
  const todo = new Set(v.now.filter(x => x.conf === 'none' && x.method !== 'check').map(x => `${x.payeeId}|${x.out}`)).size + groupChecks(loose, S.checksBy).length;
  $('tab-sort').textContent = todo ? `Categorize (${todo})` : 'Categorize';
  const wrong = S.statements.filter(q => ['near', 'missing'].includes(q.state)).length;
  $('tab-cards').textContent = wrong ? `Cards (${wrong})` : 'Cards';
  $('catbar').replaceChildren(...categoryBar());
  $('view').replaceChildren(...(v.now.length || S.tab === 'flow' ? VIEWS[S.tab][1](v) : nothing()).flat().filter(Boolean));
}

/* ---------- import check ---------- */

const ROLE_NAMES = { date: 'Date', description: 'Description', details: 'More details', memo: 'Note', debit: 'Money out', credit: 'Money in', amount: 'Amount (one column)', charged: 'Amount charged', balance: 'Balance', bankCategory: 'Bank’s own category', type: 'Transaction type', ref: 'Reference', chargeDate: 'Date the card was charged', card: 'Card number' };
function openImport() {
  const d = $('dialog');
  const draw = () => {
    d.replaceChildren(h('h2', {}, 'Check import'), h('p', { class: 'muted' }, 'This is how each file was understood. Change a column if something looks wrong.'),
      ...S.sheets.map((x, i) => {
        const { layout: l, sheet, result: r } = x, width = Math.max(...sheet.rows.slice(0, 300).map(q => q.length), 1);
        const name = c => clean(sheet.rows[l.header]?.[c]) || `Column ${c + 1}`;
        const redo = () => { l.usable = 'date' in l.cols && ['debit', 'credit', 'amount', 'charged'].some(k => k in l.cols); x.edited = true; readSheet(x); dirty = true; draw(); };
        const opts = [['', 'Not in this file'], ...Array.from({ length: Math.min(width, 60) }, (_, c) => [c, name(c)])];
        const many = S.sheets.length > 3, bad = !r.tx.length || r.skipped.length > 0 || r.totals.some(q => Math.abs(q.said - q.got) > 0.05) || x.foreign;
        const kind = x.isCard ? 'card statement' : 'bank account';
        return h(many ? 'details' : 'div', { class: 'file', ...(many ? { open: shown.has(x) || Boolean(bad && i < 40 && !closed.has(x)), ontoggle: e => { e.target.open ? (shown.add(x), closed.delete(x)) : (closed.add(x), shown.delete(x)); } } : {}) }, h(many ? 'summary' : 'h3', {}, bdi(x.file), many && h('span', { class: 'muted' }, ` ${count(r.tx.length, 'transaction')}, ${kind}`)),
          r.totals.length > 0 && h('p', { class: 'muted' }, r.totals.every(q => Math.abs(q.said - q.got) <= 0.05) ? `Adds up to the printed total, ${money(sum(r.totals.map(q => q.said)), 2)}` : `The printed total is ${money(sum(r.totals.map(q => q.said)), 2)}, but the rows add up to ${money(sum(r.totals.map(q => q.got)), 2)}`),
          x.foreign && h('p', { class: 'muted' }, `This statement is in ${x.foreign}, so it is left out. If that is wrong, set the currency code below.`),
          h('p', { class: 'muted' }, [count(r.tx.length, 'transaction'), r.check.total ? `balance follows in ${r.check.ok} of ${r.check.total} rows` : null, r.skipped.length ? `${count(r.skipped.length, 'row')} skipped because the date or amount is missing` : null].filter(Boolean).join(' · ')),
          h('div', { class: 'maps' }, Object.entries(ROLE_NAMES).map(([role, n]) => h('label', {}, n, h('select', { class: 'field', onchange: e => { if (e.target.value === '') delete l.cols[role]; else l.cols[role] = +e.target.value; redo(); } }, opts.map(([v, t]) => h('option', { value: v, selected: String(l.cols[role] ?? '') === String(v) }, t))))),
            h('label', {}, 'This file is', h('select', { class: 'field', onchange: e => { l.kind = e.target.value || undefined; redo(); } }, [['', `Work it out (${kind})`], ['bank', 'A bank account'], ['card', 'A card statement']].map(([v, t]) => h('option', { value: v, selected: v === (l.kind ?? '') }, t)))),
            h('label', {}, 'Positive numbers in the amount column', h('select', { class: 'field', onchange: e => { l.signs = e.target.value; redo(); } }, [['auto', 'Work it out'], ['keep', 'Are money in'], ['flip', 'Are money out']].map(([v, t]) => h('option', { value: v, selected: v === l.signs }, t)))),
            h('label', {}, 'Currency code', h('input', { class: 'field', value: l.currency ?? r.currency ?? '', maxLength: 3, placeholder: 'ILS', onchange: e => { const c = e.target.value.trim().toUpperCase(); try { if (c) new Intl.NumberFormat('en', { style: 'currency', currency: c }); l.currency = c || undefined; redo(); } catch { toast('Use a three-letter code such as ILS, EUR or USD.'); } } }))),
          r.tx.length > 0 && h('div', { class: 'scroll sample' }, h('table', {}, h('thead', {}, h('tr', {}, ['Date', 'Description', 'Details', 'Amount'].map((t, k) => h('th', { class: k === 3 && 'num' }, t)))), h('tbody', {}, r.tx.slice(0, 4).map(q => h('tr', {}, h('td', {}, day(q.t)), h('td', {}, bdi(q.desc)), h('td', {}, bdi(q.details)), h('td', { class: 'num' }, q.amount.toLocaleString('en', { minimumFractionDigits: 2 }))))))),
          r.skipped.length > 0 && h('details', {}, h('summary', { class: 'muted' }, 'Skipped rows'), r.skipped.slice(0, 20).map(q => h('p', { class: 'muted' }, `Row ${q.row}: `, bdi(q.cells.join(' · '))))),
          h('button', { type: 'button', class: 'link more', onclick: () => { S.sheets.splice(i, 1); dirty = true; S.sheets.length ? draw() : d.close(); } }, 'Remove this file'));
      }),
      h('footer', {}, h('button', { type: 'button', class: 'btn primary', onclick: () => d.close() }, 'Done')));
  };
  let dirty = false;
  const shown = new Set(), closed = new Set();
  draw();
  d.onclose = () => { if (dirty) { keepFiles(); if (S.sheets.length) { const keep = d.onclose; d.onclose = null; combine(); d.onclose = keep; } else { S.raw = S.tx = []; render(); } } };
  if (!d.open) d.showModal();
}
/* ---------- wiring ---------- */

$('file').addEventListener('change', e => { const list = [...e.target.files]; e.target.value = ''; addFiles(list); });
let depth = 0;
const hasFiles = e => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; $('drop').hidden = false; } });
addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('drop', e => { if (!hasFiles(e)) return; e.preventDefault(); depth = 0; $('drop').hidden = true; addFiles([...e.dataTransfer.files]); });
addEventListener('beforeprint', buildReport);
addEventListener('afterprint', () => { document.title = TITLE; });
addEventListener('scroll', hideTip, { passive: true });
addEventListener('beforeunload', e => { if (S.unsaved) e.preventDefault(); });
store.onChange(refreshSaved);
files.onChange(() => { if (S.sheets.some(x => x.demo)) return; const d = $('dialog'); d.onclose = null; d.close(); restoreFiles(); });
addEventListener('visibilitychange', () => { if (!document.hidden) refreshSaved(); });
await loadSaved();
await restoreFiles();
