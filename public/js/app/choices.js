// Changing categories and names, with undo.
import { toast } from '../dom.js';
import { isNarrow, ruleMatches, txKey } from '../enrich.js';
import { CATEGORIES } from '../lexicon.js';
import { clean, norm } from '../text.js';
import { recompute, setRules, withRule } from './data.js';
import { S, noAccounts } from './state.js';

export function applyRule(rule, text) {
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
export function setPayeeCategory(payee, dir, cat) {
  const n = payee.tx.filter(x => x.out === (dir === 'out')).length;
  applyRule({ keys: [...payee.keys], [dir]: cat }, `${CATEGORIES[cat].name} now applies to ${n === 1 ? 'this payment' : `all ${n} payments`} with ${payee.name}.`);
}
export function setOneCategory(x, cat) { applyRule({ single: txKey(x), cat }, `This payment is now ${CATEGORIES[cat].name}.`); }
export function changeFrom(x, cat, only) { only || x.nameless ? setOneCategory(x, cat) : setPayeeCategory(x.payee, x.out ? 'out' : 'in', cat); }
/** How many payments a change from this one would reach, when that is more than itself. */
export const reach = x => { const n = x.nameless ? 1 : x.payee.tx.filter(q => q.out === x.out).length; return n > 1 ? n : 0; };
export function renamePayee(p, name) {
  name = clean(name);
  if (!name || name === p.name) return;
  const other = [...S.payees.values()].find(q => q !== p && norm(q.name) === norm(name));
  S.open = norm(name);
  if (S.f.payee === p.id) S.f.payee = norm(name);
  applyRule({ keys: [...p.keys, ...(other ? other.keys : [])], name: other?.name || name }, other ? `Merged with ${other.name}.` : `Renamed to ${name}.`);
}

export const hasRules = () => S.rules.payees.length + S.rules.words.length + Object.keys(S.rules.single).length > 0;

/** Your choices about accounts (accounts.js), saved with the categories and undone the same way. */
export function changeAccounts(change, text) {
  const before = structuredClone(S.rules);
  S.rules.accounts ??= noAccounts();
  change(S.rules.accounts);
  setRules(S.rules);
  recompute();
  toast(text, 'Undo', () => { setRules(before); recompute(); });
}
