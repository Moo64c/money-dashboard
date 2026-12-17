// The Categorize tab.
import { day, groupBy, sum } from '../../analyze.js';
import { bdi, h, toast } from '../../dom.js';
import { alike, groupChecks, ruleMatches, txKey } from '../../enrich.js';
import { CATEGORIES, GROUPS, METHODS } from '../../lexicon.js';
import { clean, norm } from '../../text.js';
import { applyRule, backUp, hasRules, setOneCategory, setPayeeCategory } from '../choices.js';
import { recompute, ruleId, setRules } from '../data.js';
import { setFilter } from '../filter.js';
import { renderView } from '../frame.js';
import { catButton, categorySelect, editCategory } from '../picker.js';
import { S, count, money, noDraft, noRules } from '../state.js';
import { seg, showMore, unsure } from '../ui.js';

export function categorize(v) {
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
      h('button', { type: 'button', class: 'btn', title: 'Not encrypted: keep it somewhere safe', onclick: backUp }, 'Download a copy (not encrypted)'), h('button', { type: 'button', class: 'btn', title: 'Removes your choices, rules and names. Your own categories stay.', onclick: () => drop(() => { S.rules = { ...noRules(), links: S.rules.links, cats: S.rules.cats }; }, 'All your category choices are gone.') }, 'Forget all'))),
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
