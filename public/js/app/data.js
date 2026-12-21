// From files to categorized transactions: loading, saving, category choices, the language model.
import { LINE_KINDS } from '../lines.js';
import { findAccounts } from '../accounts.js';
import { day, findRecurring, groupBy } from '../analyze.js';
import { ownMoves, foreignAccounts, foreignPlaces } from '../foreign.js';
import { foreignBanks, homeCurrency, linkCards, prepare, settle } from '../cards.js';
import { toast } from '../dom.js';
import { enrich, textsToRead, txKey } from '../enrich.js';
import * as files from '../files.js';
import { CATEGORIES, GROUPS, METHODS, useOwnCategories } from '../lexicon.js';
import { isSymbol } from '../market.js';
import { ReadError, readWorkbook } from '../readers.js';
import { SECTORS } from '../sectors.js';
import * as store from '../store.js';
import { detectLayout, extract, mergeFiles } from '../table.js';
import { norm } from '../text.js';
import { newerCopy, unchanged } from '../versions.js';
import { render, renderTop } from './frame.js';
import { openImport } from './import-check.js';
import { askReplace, replacedText } from './replace.js';
import { importRules } from './backup.js';
import { HUSHED } from './notices.js';
import { addReport, isPdf, openReport } from './reports.js';
import { $, RULES_KIND, S, count, money, noAccounts, noRules } from './state.js';

export async function addFiles(list) {
  const problems = [], offers = [], passwords = [];
  let added = 0, reports = 0, n = 0;
  for (const file of list) {
    if (list.length > 5) { $('status').textContent = `Reading file ${++n} of ${list.length}…`; await new Promise(r => setTimeout(r)); }
    try {
      if (/\.json$/i.test(file.name)) { await importRules(file); continue; }
      const buffer = await file.arrayBuffer(), bytes = new Uint8Array(buffer);
      if (isPdf(file.name, bytes)) { const r = await addReport(file.name, bytes, passwords); if (r.added) reports++; if (r.text) problems.push(r.text); continue; }
      const found = (await readWorkbook(file.name, buffer)).map(sheet => ({ file: file.name, sheet, layout: detectLayout(sheet) }));
      const copy = x => S.sheets.some(y => !y.demo && y.file === x.file && y.sheet.name === x.sheet.name && y.sheet.rows.length === x.sheet.rows.length && JSON.stringify(y.sheet.rows) === JSON.stringify(x.sheet.rows));
      if (found.some(copy)) { problems.push(`${file.name} is already here.`); continue; }
      found.forEach(readSheet);
      let fresh = found.filter(x => x.result.tx.length);
      if (!fresh.length) {
        const biggest = found.sort((a, b) => b.sheet.rows.length - a.sheet.rows.length)[0];
        if (!biggest?.sheet.rows.length) throw new ReadError('No table was found in this file.');
        fresh = [biggest];
      }
      // Downloaded again: the same rows, an older download, or a newer one that may replace what is here.
      const mine = S.sheets.filter(o => !o.demo && o.result);
      const newer = fresh.map(x => mine.find(o => newerCopy(x, o))).find(Boolean);
      if (newer) { problems.push(`${file.name} is an older download of ${newer.file}, which is already here, so it was left out.`); continue; }
      const olds = fresh.map(x => ({ next: x, olds: mine.map(old => ({ old, diff: newerCopy(old, x) })).filter(q => q.diff) }));
      const same = olds.flatMap(o => o.olds).find(q => unchanged(q.diff));
      if (same) { problems.push(`${file.name} has the same rows as ${same.old.file}, which is already here.`); continue; }
      S.sheets.push(...fresh);
      offers.push(...olds.filter(o => o.olds.length));
      added++;
    } catch (e) {
      problems.push(`${file.name}: ${e instanceof ReadError ? e.message : e instanceof SyntaxError ? 'This is not a categories file saved from this dashboard.' : 'Could not be read. The file may be damaged.'}`);
      if (!(e instanceof ReadError)) console.error(e);
    }
  }
  if (offers.length) {
    const before = S.sheets.slice(), chosen = await askReplace(offers, problems);
    if (chosen.size) {
      S.sheets = S.sheets.filter(x => !chosen.has(x));
      toast(replacedText(offers, chosen), 'Undo', () => { S.sheets = before; rebuild(); keepFiles(); });
    }
  } else if (problems.length) toast(problems.join(' '));
  if (reports) S.tab = 'investments';
  if (added) rebuild(); else if (reports) render(); else if (list.length > 5) renderTop();
  if (added || reports) keepFiles();
}

/** Saves the files as they are now. Made-up data is never saved. */
export async function keepFiles() {
  if (S.guest) return;
  const mine = S.sheets.filter(x => !x.demo);
  if (!mine.length && S.sheets.length && !S.reports.length) return;
  try {
    const all = [...mine.map(({ file, sheet, layout, edited }) => ({ file, sheet, layout, edited })), ...S.reports.map(({ file, report }) => ({ file, report }))];
    await (all.length ? files.save(all) : files.clear());
    if (!S.kept) { S.kept = true; renderTop(); }
  } catch (e) {
    console.error(e);
    S.kept = false; renderTop();
    toast('Your files could not be saved in this browser, so a refresh will forget them.');
  }
}
/** Brings back the files from last time, or what another tab just changed. */
export async function restoreFiles() {
  try {
    const saved = await files.load();
    // Columns are worked out afresh, so a better reader helps old files too, unless they were corrected by hand.
    S.reports = saved.filter(x => x.report).map(openReport);
    S.sheets = saved.filter(x => !x.report).map(x => ({ ...x, layout: x.edited ? x.layout : detectLayout(x.sheet) }));
    S.stuck = false;
    S.sheets.forEach(readSheet);
    if (S.sheets.length) combine(); else { S.raw = S.tx = []; render(); }
  } catch (e) {
    console.error(e);
    S.sheets = []; S.reports = []; S.raw = S.tx = []; S.stuck = true;
    render();
    toast('Your saved files could not be opened. Press Clear, then add them again.');
  }
}
export async function clearFiles() {
  if (S.guest) { location.reload(); return; } // a visit that saves nothing has nothing to erase; the saved data stays
  if (S.unsaved && !confirm('Your latest category choices could not be saved. Clear everything anyway?')) return;
  try { await files.clear(); } catch (e) { console.error(e); toast('Your files could not be removed. Try again, or clear this site’s data in your browser settings.'); return; }
  S.unsaved = false;
  try { localStorage.removeItem(HUSHED); } catch { /* nothing was kept */ }
  location.reload();
}

/** Accepts only what this dashboard writes, from the container or from a file. */
export function readRules(j) {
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
    accounts: readAccounts(plain(j.accounts)),
  };
}
const ACCOUNT_KINDS = ['deposit', 'savings', 'securities', 'treasury', 'pension', 'own', 'loan', 'other'];
function readAccounts(a) {
  const plain = o => (o && typeof o === 'object' && !Array.isArray(o) ? o : {}), str = v => typeof v === 'string' && v !== '';
  const only = (o, test) => Object.fromEntries(Object.entries(plain(o)).filter(([k, v]) => str(k) && test(v)));
  return {
    names: Object.fromEntries(Object.entries(only(a.names, str)).map(([k, v]) => [k, v.slice(0, 60)])),
    kinds: only(a.kinds, v => ACCOUNT_KINDS.includes(v)),
    rates: Object.fromEntries(Object.entries(only(a.rates, Array.isArray)).filter(([k]) => /^[A-Z]{3}$/.test(k)).map(([k, list]) => [k, list.filter(r => Number.isFinite(r?.t) && r.value > 0 && Number.isFinite(r.value)).map(r => ({ t: r.t, value: r.value }))]).filter(([, l]) => l.length)),
    sectors: only(a.sectors, v => Boolean(SECTORS[v])),
    symbols: only(a.symbols, isSymbol),
    lines: Object.fromEntries(Object.entries(only(a.lines, v => LINE_KINDS.includes(v?.kind) || str(v?.of))).map(([k, v]) => [k, { ...(LINE_KINDS.includes(v.kind) ? { kind: v.kind } : {}), ...(str(v.of) ? { of: v.of } : {}) }])),
    outside: a.outside === true, // not the older "live", which was switched on without asking first
    merged: only(a.merged, str),
    moved: only(a.moved, str),
    balances: Object.fromEntries(Object.entries(only(a.balances, Array.isArray)).map(([k, list]) => [k, list.filter(b => Number.isFinite(b?.t) && Number.isFinite(b?.value)).map(b => ({ t: b.t, value: b.value }))]).filter(([, l]) => l.length)),
  };
}
/** Choices from a file added to mine. Where both say something about the same payee, rule or payment, the file wins. */
export function mergeRules(mine, theirs) {
  let r = theirs;
  // The same category made twice, here and in the file, is one category.
  for (const [id, c] of Object.entries(r.cats)) {
    const twin = Object.entries(mine.cats).find(([k, q]) => k !== id && norm(q.name) === norm(c.name) && (q.group === 'income') === (c.group === 'income'))?.[0];
    if (twin) { r = JSON.parse(JSON.stringify(r).replaceAll(`"${id}"`, `"${twin}"`)); delete r.cats[twin]; }
  }
  // As when choosing by hand: a newer word about a payee replaces the older one, so importing twice adds nothing.
  const payees = mine.payees.map(p => ({ ...p }));
  for (const p of r.payees) {
    const keys = new Set(p.keys);
    for (const old of payees) if (old.keys.some(k => keys.has(k))) for (const f of ['name', 'out', 'in']) if (p[f]) delete old[f];
    payees.push(p);
  }
  const a = mine.accounts ?? noAccounts(), b = r.accounts ?? noAccounts(), both = k => ({ ...a[k], ...b[k] });
  return { cats: { ...mine.cats, ...r.cats }, payees: payees.filter(p => p.name || p.out || p.in), single: { ...mine.single, ...r.single }, words: r.words.reduce(withRule, mine.words), links: { ...mine.links, ...r.links }, accounts: { names: both('names'), kinds: both('kinds'), merged: both('merged'), moved: both('moved'), balances: both('balances'), rates: both('rates'), sectors: both('sectors'), symbols: both('symbols'), lines: both('lines'), outside: a.outside === true } };
}
export const ruleId = w => JSON.stringify([norm(w.text ?? ''), norm(w.like ?? ''), w.min ?? null, w.max ?? null, w.method ?? '', w.dir ?? (CATEGORIES[w.cat]?.group === 'income' ? 'in' : 'out')]);
/** Adds a rule; one with the same conditions is replaced, keeping a name or category the new one does not set. */
export const withRule = (words, rule) => { const old = words.find(w => ruleId(w) === ruleId(rule)); return [...words.filter(w => w !== old), { ...old, ...rule }]; };

/** Every change of S.rules goes through here, so the list of categories always fits the rules. */
function adopt(rules) {
  S.rules = rules;
  useOwnCategories(rules.cats);
  if (S.f.cats) { const left = [...S.f.cats].filter(id => CATEGORIES[id]); S.f.cats = left.length ? new Set(left) : null; }
  if (!CATEGORIES[S.draft.cat]) S.draft.cat = '';
}
export function setRules(rules) {
  adopt(rules);
  if (S.guest) return;
  S.unsaved = true;
  if (!S.loaded) return; // what is saved could not be read, so do not write over it
  store.save({ kind: RULES_KIND, ...rules }, ok => {
    S.unsaved = !ok;
    if (S.saving !== ok) { S.saving = ok; renderTop(); if (!ok) toast('Your category choices could not be saved. Is the container running? Download a copy from the Categorize tab to be safe.'); }
  });
}
export async function loadSaved() {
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
export async function refreshSaved() { if (!S.unsaved && await loadSaved()) S.raw.length ? recompute() : render(); }

export const readSheet = x => { x.result = x.layout.usable ? extract(x.sheet, x.layout, x.file) : { tx: [], skipped: [], totals: [], check: { ok: 0, total: 0 } }; };

export function combine() {
  const abroad = mergeFiles(foreignBanks(S.sheets));
  const merged = mergeFiles(prepare(S.sheets)), settled = settle(merged.tx);
  S.raw = settled; S.foreignRows = abroad.tx; S.duplicates = merged.duplicates + merged.tx.length - settled.length + abroad.duplicates;
  // A main file that does not say its currency is in shekels when another account is in a foreign one.
  S.currency = homeCurrency(S.sheets) ?? (abroad.tx.length ? 'ILS' : S.sheets.filter(x => !x.abroad).map(x => x.layout.currency ?? x.result.currency).find(Boolean)) ?? null;
  recompute();
}

export function rebuild() {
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
  worker ||= new Worker(new URL('../model-worker.js', import.meta.url), { type: 'module' });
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

/**
 * Accounts other than the bank's, built from the transfers (accounts.js), and each bank file's own account with its
 * running balance. A gain on savings becomes a row of its own, Interest & investment gains, so it counts as income.
 */
function placeMoney(tx) {
  const order = new Map(S.sheets.map(s => [s.file, s.result?.check?.newestFirst ? -1 : 1])), accountOf = new Map(S.sheets.map(s => [s.file, s.result?.account || '']));
  const bankRows = tx.filter(x => !x.isCard && !x.fx).sort((a, b) => a.t - b.t || (order.get(a.file) ?? 1) * (a.id - b.id));
  const { accounts, gains, moves } = findAccounts(tx.filter(x => !x.fx && !(x.conversion && x.cat === 'own')), { choices: S.rules.accounts ?? noAccounts(), keyOf: txKey, groupOf: id => CATEGORIES[id].group, start: bankRows[0]?.t ?? 0 });
  for (const x of moves) Object.assign(x, { cat: x.out ? 'savings' : 'drawn', conf: 'sure', why: x.out ? 'a treasury bill' : 'a treasury bill paid back' });
  const extra = [];
  for (const { x, gain, lot } of gains) {
    const why = lot ? `${money(gain, 2)} more than the ${money(lot.left, 2)} put in on ${day(lot.t)}${lot.more ? ` and ${count(lot.more, 'later purchase')}` : ''}` : 'more came back than went in';
    if (gain >= x.abs - 0.005) { Object.assign(x, { cat: 'returns', conf: 'sure', why }); continue; }
    x.moved = x.amount;
    extra.push({ ...x, id: x.id + 0.25, amount: gain, abs: gain, cat: 'returns', conf: 'sure', why, gainOf: x });
    Object.assign(x, { amount: x.amount - gain, abs: x.abs - gain, gained: gain });
  }
  // The same for money that left an account in another currency. Each place follows the one of the same name in the main currency.
  const abroad = foreignPlaces(tx, { accounts: S.foreign, rates: S.rates, home: accounts, choices: S.rules.accounts, groupOf: id => CATEGORIES[id].group, keyOf: txKey });
  extra.push(...abroad.extra);
  S.accounts = accounts.flatMap(a => [a, ...abroad.accounts.filter(b => b.id === `${a.id}@${b.currency}`)]);
  S.accounts.push(...abroad.accounts.filter(b => !S.accounts.includes(b)));
  S.banks = [...groupBy(bankRows, x => accountOf.get(x.file) || '')].map(([no, rows]) => ({ id: `bank:${no}`, no, rows, balance: [...rows].reverse().find(x => Number.isFinite(x.balance)) ?? null }));
  return [...tx, ...extra];
}

export function recompute() {
  const other = foreignAccounts(S.foreignRows, S.raw.filter(x => !x.isCard), S.currency, S.rules.accounts?.rates, x => Boolean(S.rules.accounts?.moved[txKey(x)]));
  S.foreign = other.accounts; S.rates = other.rates;
  const raw = [...S.raw.map(x => (other.pairs.has(x) ? { ...x, conversion: { currency: other.pairs.get(x).currency, amount: other.pairs.get(x).amount } } : x)), ...other.joining];
  const { tx: all, payees } = enrich(raw, S.rules, t => S.answers.get(t));
  ownMoves(all, CATEGORIES);
  const { tx: linked, statements, bills } = linkCards(all, S.rules.links);
  S.statements = statements; S.bills = bills;
  const tx = placeMoney(linked);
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
