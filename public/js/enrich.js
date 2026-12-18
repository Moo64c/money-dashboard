// Raw transactions -> who it was with, how it was paid, and what it was for.
import { clean, norm, similarity, variants, UNSPACED } from './text.js';
import { ACTIONS, CATEGORIES, CHANNELS, METHODS, WHOLE_NAMES, brands, filler, inWords, methodWords, outWords } from './lexicon.js';

/* ---------- payee ---------- */

// "Transfer to: NAME 12-345-XXXX end date: ... purpose"
const PARTY = new RegExp('(?:' + [
  'העברה\\s+(?:ל|אל|מאת|מ)(?=[\\s:])', 'לטובת', 'שם המוטב', 'שם המעביר',
  '(?:bank\\s+)?(?:transfer|payment|paid|sent|credit)\\s+(?:to|from)', 'received from', 'beneficiary', 'payee',
  '(?:sepa[- ])?(?:überweisung|ueberweisung|zahlung|gutschrift|lastschrift|dauerauftrag)\\s+(?:an|von)', 'empfänger', 'auftraggeber',
  'virement\\s+(?:en faveur de|vers|pour|de|à|a)', 'bénéficiaire',
  'transferencia\\s+(?:a favor de|para|a|de)', 'bizum\\s+(?:a|de)', 'beneficiario', 'bonifico\\s+(?:a favore di|da|a)',
  'transferência\\s+(?:para|de)', 'pix\\s+(?:enviado|recebido)(?:\\s+(?:para|de))?',
  'перевод\\s+(?:на имя|клиенту|для|от)', 'получатель', 'отправитель', 'przelew\\s+(?:do|od|dla)', 'overboeking\\s+(?:naar|van)', 'naam',
  'تحويل\\s+(?:الى|إلى|من)', 'المستفيد',
].join('|') + ')\\s*:?\\s+', 'iu');
const ACCOUNT = /(?:\b[A-Z]{2}\d{2}[\dA-Z ]{10,30}\b)|[\dXx*•]+(?:[-/ ][\dXx*•]{2,})+|\b[\dXx*•]{5,}\b/;
const DATE = /\d{1,4}[./-]\d{1,2}[./-]\d{1,4}/g;
const LABEL_DATE = /(?:[\p{L}]+\s+){0,2}[\p{L}]+\s*:\s*\d{1,4}[./-]\d{1,2}[./-]\d{1,4}/gu;
const LABEL = /\s+(?:[\p{L}]+\s)?[\p{L}]{2,}\s*:/u;

/** Split free text into the other party's name and whatever purpose follows. */
export function parseParty(text) {
  const m = PARTY.exec(text);
  if (!m || /\p{L}/u.test(text[m.index - 1] || '')) return null;
  const before = text.slice(0, m.index), rest = text.slice(m.index + m[0].length);
  const cuts = [ACCOUNT.exec(rest), LABEL.exec(rest), /\s+[-–|]\s+|[;|,]/.exec(rest)].filter(Boolean).map(x => x.index);
  const end = cuts.length ? Math.min(...cuts) : rest.length;
  const name = clean(rest.slice(0, end));
  if (!/\p{L}{2}/u.test(name)) return null;
  const purpose = clean(`${before} ${rest.slice(end)}`.replace(LABEL_DATE, ' ').replace(DATE, ' ').replace(new RegExp(ACCOUNT, 'g'), ' ').replace(/(^|\s)[:|,;-]+(?=\s|$)/g, ' '));
  return { name, purpose };
}

const methodVocabulary = new Set([
  ...[...methodWords.exact.values()], ...[...methodWords.phrase.values()].flat(),
].filter(e => e.value !== 'fee').flatMap(e => e.key.split(' ')).filter(w => w.length > 1));
const fillerNorm = new Set([...filler].map(norm));

const isWord = (set, w) => variants(w).some(([v]) => set.has(v));
/** "Purchase via internet", "transfer by phone": how it was done, not what or who. */
function isMovement(text) {
  const words = norm(text).split(' ').filter(w => w && !/^\d+$/.test(w) && (isWord(ACTIONS, w) || !fillerNorm.has(w)));
  return words.length > 0 && words.every(w => isWord(ACTIONS, w) || isWord(CHANNELS, w) || methodVocabulary.has(w)) && words.some(w => isWord(ACTIONS, w) || /^ב/.test(w));
}
/** Here "internet" is the way the order was placed, not an internet bill. */
const channelOnly = text => norm(text).split(' ').some(w => isWord(ACTIONS, w) || (/^ב/.test(w) && CHANNELS.has(w.slice(1))));

/** Strip references, dates, store numbers and "card purchase"-style words; keep the name. */
export function nameFrom(text) {
  if (isMovement(text)) return '';
  const words = clean(text)
    .replace(/https?:\/\/|www\./gi, '').replace(DATE, ' ').replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, ' ')
    .replace(/(\p{Script=Hebrew})-\p{Script=Hebrew}$/u, '$1')
    .split(/[\s*/|,;:_()[\]]+|(?<=\p{L})\.(?=\p{L}{3,})|(?<=\p{L}{3,})\.|\s-\s/u);
  const keep = words.map(w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.'"׳״]+$/gu, '')).filter(w => {
    const k = norm(w);
    if (!k || !/\p{L}/u.test(k)) return false;
    if (/\d{3,}/.test(k) || /^[x\d]+$/.test(k) || (/\d/.test(k) && k.length > 6)) return false;
    return !fillerNorm.has(k) && !methodVocabulary.has(k);
  });
  const name = keep.slice(0, 5).join(' ');
  if ([...norm(name)].length < 2) return '';
  if (/^ל[\u05d0-\u05ea]{3,}$/.test(name) && words.length < 6) return clean(text); // "העברה לחיסכון" reads better whole
  return /\p{Ll}/u.test(name) ? name : name.replace(/[\p{Lu}][\p{Lu}'’]+/gu, w => w[0] + w.slice(1).toLowerCase());
}

/** A name that merely contains a keyword ("Harel Cohen") is still a person. */
function covers(name, hits) {
  const n = norm(name).replace(/ /g, '').length;
  const hit = [...new Set(hits.map(h => h.key))].reduce((s, k) => s + k.replace(/ /g, '').length, 0);
  return n > 0 && hit / n >= 0.6;
}

function methodOf(x) {
  const weak = { card: 0.5, fee: 0.4 };
  const rank = text => methodWords.find(text).map(h => ({ ...h, score: h.score * (weak[h.value] || 1) })).sort((a, b) => b.score - a.score)[0];
  return (rank(x.type) || rank(x.desc) || rank(x.details))?.value || 'other';
}

/* ---------- category ---------- */

const EXPLAIN = { purpose: 'comment says', name: 'payee name has', desc: 'description has', sector: 'statement sector' };

/**
 * The comment is what the person or payer wrote about this payment, so any clue in it beats
 * every clue in the payee name, which beats the bank's own name for the movement.
 */
const EVERYDAY = new Set(['next', 'target', 'action', 'boots', 'shell', 'orange', 'lime', 'grab', 'apple', 'אפל', 'hot', 'הוט', 'golf', 'גולפ', 'פז', 'dan', 'jumbo', 'mega', 'o2', 'ee', 'bp', 'fox', 'פוקס'].map(norm)); // brands that are also ordinary words, or shares people buy
const PRIORITY = { purpose: 2, name: 1, desc: 0, sector: 0 };

function evidence(fields, isOut, hasParty) {
  const hits = [];
  for (const [field, text, weight, guard] of fields) {
    if (!text) continue;
    // Next to another party's name this is just the bank their account is at.
    const whole = isOut && !(hasParty && field !== 'name') && norm(nameFrom(text));
    if (whole && WHOLE_NAMES.has(whole)) hits.push({ cat: WHOLE_NAMES.get(whole), key: whole, field, whole: true, score: (whole.length + 2) * weight });
    const viaChannel = channelOnly(text);
    const real = h => !(viaChannel && h.value.cat === 'telecom' && CHANNELS.has(h.key));
    const alone = norm(text);
    const out = outWords.find(text).filter(real), brand = brands.find(text).filter(h => field !== 'purpose' || h.key === alone || !EVERYDAY.has(h.key)), inc = isOut ? [] : inWords.find(text);
    if (guard && !covers(text, [...out, ...brand, ...inc])) continue;
    for (const h of inc) hits.push({ cat: h.value.cat, key: h.key, field, score: h.score * weight * 1.8 + 3 });
    for (const h of [...out, ...brand]) hits.push({ cat: h.value.cat, brand: h.value.brand, key: h.key, field, score: h.score * weight * (h.value.cat === 'cards' ? 0.6 : 1) });
  }
  // "Credit card" in a comment is how it was paid, so it gets no priority.
  // "Apple shares" is an investment, not an Apple bill; "fee on shares" or "dividend" is still a fee or a dividend.
  const investing = new Set(hits.filter(h => h.cat === 'savings' && !h.brand).map(h => h.field));
  const about = h => (!investing.has(h.field) || h.brand ? 0 : ['fees', 'taxes', 'returns'].includes(h.cat) ? 0.4 : h.cat === 'savings' ? 0.2 : 0);
  const rank = h => (h.cat === 'cards' ? 0 : PRIORITY[h.field] + about(h));
  return hits.sort((a, b) => rank(b) - rank(a) || b.score - a.score);
}

/* ---------- the language model's opinion ---------- */

/** What the model gets to read: words only, no numbers, dates or account digits. */
export const plain = text => clean(clean(text).replace(DATE, ' ').replace(new RegExp(ACCOUNT, 'g'), ' ').replace(/\d{4,}/g, ' ').replace(/[·|*_#:;]+/g, ' ')).slice(0, 120);
const SURE_ENOUGH = 0.42; // below this the payment stays in "Needs review"
const OVERRULE = 0.6;     // needed to go against a keyword found in the name of the movement
const readable = text => /\p{L}{2}/u.test(text);

/** Texts worth asking the model about, given what the keywords already settled. */
export function textsToRead(tx) {
  const out = new Set();
  for (const x of tx) for (const t of [x.askComment, x.askName]) if (t) out.add(t);
  return [...out];
}

const toIncome = cat => ({ savings: 'drawn', loans: 'borrowed', own: 'own', people: 'received', cash: 'otherIncome' })[cat] || (CATEGORIES[cat].group === 'income' ? cat : 'refunds');

// "Deposit repaid with interest" is mostly the deposit, so it is not interest income.
const REPAID = ['פירעון', 'פרעון', 'פדיון', 'נפרע', 'שבירת', 'משיכת', 'משיכה', 'מכירת', 'מימוש', 'קרן וריבית', 'קרן + ריבית', 'redemption', 'matured', 'maturity', 'principal'].map(norm);

const CARD_NOTES = /(?:עסקה ב)?תשלומים|(?:תשלום|installment|payment)?\s*-?\s*\d{1,3}\s*(?:מתוך|מ\s*-|of)\s*-?\s*\d{1,3}\.?/giu;

function classify(x) {
  const isOut = x.amount < 0;
  // On a card statement every row was paid by card, and "payment 3 of 12" says nothing about what was bought.
  const own = x;
  if (x.isCard) x = { ...x, details: x.details.replace(CARD_NOTES, ' '), memo: x.memo.replace(CARD_NOTES, ' ') };
  const party = parseParty(x.details) || parseParty(x.desc) || parseParty(x.memo);
  x.method = methodOf(x);
  if (x.isCard && !['standing', 'cash', 'wallet', 'fee'].includes(x.method)) x.method = 'card';
  // "Including VAT" is not a tax payment.
  const said = t => t.replace(/(?:כולל|incl(?:uding|\.)?|inkl\.?)\s+\S+/giu, ' ');
  x.comment = clean([party ? party.purpose : x.details, x.memo].filter(Boolean).join(' · '));
  const fields = party
    ? [['purpose', said(party.purpose), 1.5], ['purpose', said(x.memo), 1.5], ['name', party.name, 1, true], ['desc', parseParty(x.desc) ? '' : x.desc, 0.8, x.method === 'transfer']]
    : [['desc', x.desc, 1], ['purpose', said(x.details), 1], ['purpose', said(x.memo), 1.2]];
  fields.push(['sector', x.bankCategory, 1.1]);
  let hits = evidence(fields, isOut, Boolean(party));
  const settles = x.isCard && !isOut && hits.some(h => h.cat === 'cards');
  if (x.isCard) hits = hits.filter(h => h.cat !== 'cards');
  // A "loan" comment on the mortgage payment is still the mortgage.
  const top = (hits[0]?.cat === 'loans' && hits.find(h => h.whole && h.cat === 'housing')) || hits[0];
  x.byComment = top?.field === 'purpose';
  // One keyword inside a longer sentence is a weak clue; the model may know better.
  x.weakComment = x.byComment && !top.brand && top.cat !== 'savings' && !top.key.includes(' ') && top.key.length / norm(x.comment).length < 0.5;

  const named = hits.filter(h => h.brand);
  const brand = named.find(h => h.cat !== 'cards' && h.field !== 'purpose') || named.find(h => h.cat !== 'cards') || named[0];
  const name = (party ? nameFrom(party.name) || party.name : nameFrom(x.desc) || nameFrom(x.details) || nameFrom(x.memo));
  if (brand && !(party && brand.field === 'purpose')) { x.rawName = brand.brand; x.brand = brand.brand; }
  else x.rawName = name;
  x.isPerson = Boolean(party) && !hits.some(h => h.field === 'name');
  if (x.method === 'fee' && !party && !brand) x.rawName = clean(x.desc).slice(0, 50);
  x.nameless = !x.rawName;
  if (!x.rawName) x.rawName = x.method === 'other' ? clean(x.desc || x.details).slice(0, 40) || 'No description' : METHODS[x.method].name;

  x.cat = null; x.conf = 'none'; x.why = '';
  const set = (cat, conf, why) => { x.cat = cat; x.conf = conf; x.why = why; };
  const say = h => `${EXPLAIN[h.field]} “${h.key}”`;
  if (isOut) {
    const fee = hits.find(h => h.cat === 'fees');
    if (x.method === 'cash' && !(fee && fee === top) && !(top?.field === 'purpose' && !top.brand)) set('cash', 'sure', 'cash withdrawal');
    else if (top) set(top.cat, 'sure', say(top));
  } else if (top && toIncome(top.cat) === 'refunds' && top.cat !== 'refunds' && ['transfer', 'wallet'].includes(x.method)) set('received', 'guess', 'a transfer to you');
  else if (top) set(toIncome(top.cat), CATEGORIES[top.cat].group === 'income' || ['savings', 'own'].includes(top.cat) ? 'sure' : 'guess', say(top));
  if (!isOut && x.cat === 'returns') { const t = ` ${norm(`${x.desc} ${x.details} ${x.memo}`)} `, w = REPAID.find(r => t.includes(` ${r} `)); if (w) set('drawn', 'sure', 'savings paid back, together with their interest'); }
  if (settles) set('own', 'sure', 'you paying the card bill');
  else if (x.isCard && !isOut && (!x.cat || x.cat === 'received')) set('refunds', 'guess', 'money back on a card');
  if (own !== x) { const { details, memo, ...rest } = x; Object.assign(own, rest); }
}

/** A comment the keywords could not read still comes before the name of the movement. */
function readComment(x, read) {
  const isOut = x.amount < 0, comment = plain(x.comment);
  x.askComment = (!x.byComment || x.weakComment) && readable(comment) && !isMovement(comment) ? comment : '';
  x.askName = isOut && !x.isPerson && !x.nameless && x.conf !== 'sure' && x.desc && !isMovement(x.desc) && readable(plain(x.desc)) ? plain(x.desc) : '';
  const m = x.askComment && read(x.askComment);
  if (!m || m.p < (x.conf === 'sure' ? OVERRULE : SURE_ENOUGH)) return;
  if (!isOut && m.cat !== 'savings') return;
  x.cat = isOut ? m.cat : 'drawn'; x.conf = 'guess'; x.byModel = true;
  x.why = `model read the comment “${x.askComment}”, ${Math.round(m.p * 100)}% sure`;
}

const FALLBACK = {
  out: { transfer: 'people', wallet: 'people', check: 'people', fee: 'fees' },
  in: { transfer: 'received', wallet: 'received' },
};

/* ---------- grouping the same payee together ---------- */

function sameName(a, b) {
  if (a.compact === b.compact) return true;
  const [s, l] = a.compact.length <= b.compact.length ? [a, b] : [b, a];
  const strict = s.person || l.person;
  const extra = l.compact.length - s.compact.length;
  // Banks cut names at a fixed width, so a long prefix is the same payee.
  if (l.compact.startsWith(s.compact)) {
    if (s.compact.length >= 7 && extra <= 3) return true;
    if (!strict && s.compact.length >= 7 && s.words.length >= 2) return true;
    if (!strict && s.words.length === 1 && s.compact.length >= 6 && l.words[0] === s.compact && !outWords.best(s.key)) return true;
  }
  if (UNSPACED.test(s.compact)) return false;
  return s.compact.length >= 7 && similarity(s.compact, l.compact) >= (strict ? 0.92 : 0.86);
}

function groupPayees(tx) {
  const names = new Map();
  for (const x of tx) {
    const key = norm(x.rawName) || x.rawName;
    let n = names.get(key);
    if (!n) names.set(key, n = { key, compact: key.replace(/ /g, ''), words: key.split(' '), count: 0, shown: new Map(), person: false });
    n.count++;
    n.person ||= x.isPerson;
    n.shown.set(x.rawName, (n.shown.get(x.rawName) || 0) + 1);
    x.nameKey = key;
  }
  const blocks = new Map(), payees = new Map();
  for (const n of [...names.values()].sort((a, b) => b.count - a.count || b.key.length - a.key.length)) {
    const block = n.compact.slice(0, 2);
    const peers = blocks.get(block) || blocks.set(block, []).get(block);
    const home = peers.find(p => p.members.some(m => sameName(m, n)));
    if (home) { home.members.push(n); payees.set(n.key, home); continue; }
    const name = [...n.shown].sort((a, b) => b[1] - a[1])[0][0];
    const payee = { id: n.key, name, members: [n] };
    peers.push(payee);
    payees.set(n.key, payee);
  }
  return payees;
}

/* ---------- rules the person makes ---------- */

// "Kindergarten March" and "kindergarten April" are the same thing.
const MONTH_WORDS = new Set(['he', 'en', 'ar', 'ru', 'de', 'fr', 'es'].flatMap(loc => Array.from({ length: 12 }, (_, m) => norm(new Intl.DateTimeFormat(loc, { month: 'long', timeZone: 'UTC' }).format(Date.UTC(2024, m, 15))))));
/** What somebody wrote about a payment, without numbers and words such as "check" or "for". */
export const remark = x => clean([x.desc, x.details, x.memo].map(nameFrom).filter(Boolean).join(' '));
export function alike(a, b) {
  const words = t => norm(t).split(' ').filter(w => w.length > 1 && !MONTH_WORDS.has(w) && !variants(w).some(([v]) => MONTH_WORDS.has(v)));
  let [s, l] = [words(a), words(b)];
  if (!s.length || !l.length) return false;
  if (similarity(s.join(''), l.join('')) >= 0.8) return true;
  if (s.length > l.length) [s, l] = [l, s];
  const same = (p, q) => variants(p).some(([v]) => variants(q).some(([w]) => v === w)) || (p.length > 4 && similarity(p, q) >= 0.8);
  return s.filter(p => l.some(q => same(p, q))).length / s.length >= 0.6;
}

/**
 * Does one of your rules apply to this payment? Every condition it has must hold:
 * text (contained anywhere), like (a similar comment), min/max (amount), method (how it was paid).
 * Income categories only touch incoming money and the other way round.
 */
export function ruleMatches({ text, like, min, max, method, cat, dir }, x) {
  const t = norm(text ?? ''), abs = Math.abs(x.amount), incoming = x.amount > 0;
  if (t.length < 2 && !like && min === undefined && max === undefined) return false;
  if (dir ? (dir === 'in') !== incoming : cat !== 'own' && (CATEGORIES[cat]?.group === 'income') !== incoming) return false;
  return (!method || x.method === method) && (min === undefined || abs > min - 0.005) && (max === undefined || abs < max + 0.005)
    && (!t || norm(`${x.desc} ${x.details} ${x.memo} ${x.payee?.name ?? ''}`).includes(t)) && (!like || alike(like, remark(x)));
}
/** A rule about an amount or a way of paying is narrower than a choice for the whole payee. */
export const isNarrow = w => w.method !== undefined || w.min !== undefined || w.max !== undefined;

/**
 * Checks say little about themselves, so group them by what they do have: a similar comment, or the same amount.
 * Each group: {label, kind, rows, rule} where rule holds the conditions that describe it.
 */
export function groupChecks(list, by = 'similar') {
  const groups = [];
  for (const x of list) {
    const note = remark(x), dir = x.amount < 0 ? 'out' : 'in', abs = Math.abs(x.amount);
    const kind = by === 'each' ? 'each' : by === 'similar' && note ? 'note' : 'amount';
    let g = kind === 'each' ? null : groups.find(q => q.kind === kind && (kind === 'note' ? alike(q.label, note) : Math.abs(q.rule.min - abs) < 0.005));
    if (!g) groups.push(g = { kind, label: kind === 'note' ? note : '', rows: [], rule: { method: 'check', dir, ...(kind === 'note' ? { like: note } : { min: abs, max: abs }) } });
    g.rows.push(x);
  }
  return groups;
}

/** Names one payment. By the amount the bank moved: a row whose gain was split off keeps the key it had before. */
export const txKey = x => [x.t, x.moved ?? x.amount, x.ref, norm(x.desc), norm(x.details)].join('|');

/**
 * read(text) -> {cat, p} | null is the language model's answer, when there is one.
 * rules: { payees: [{keys, name?, out?, in?}], single: {txKey: category}, words: [{cat?, name?, ...conditions}] }
 * The narrower choice wins: one payment, then a rule with an amount or payment type, then a payee,
 * then a rule with text alone, then the automatic answer.
 * Later payee rules win.
 */
export function enrich(raw, rules = { payees: [], single: {} }, read = () => null) {
  const tx = raw.map((r, i) => ({ ...r, id: i }));
  for (const x of tx) { classify(x); readComment(x, read); }
  const words = (rules.words || []).filter(w => CATEGORIES[w.cat] || w.name);
  // "Checks of 1,200 are Dana's piano lessons": a name given by rule makes a payee of its own.
  for (const x of tx) { const w = words.findLast(w => w.name && ruleMatches(w, x)); if (w) { x.rawName = w.name; x.nameless = false; } }
  const payees = groupPayees(tx);
  const ruleFor = new Map();
  for (const r of rules.payees) for (const k of r.keys) ruleFor.set(k, { ...ruleFor.get(k), ...r });

  // Members renamed to the same name become one payee.
  const byPayee = new Map();
  for (const x of tx) {
    const p = payees.get(x.nameKey);
    const rule = ruleFor.get(x.nameKey) || p.members.map(m => ruleFor.get(m.key)).find(Boolean);
    const name = rule?.name || p.name;
    x.payeeId = rule?.name ? norm(rule.name) || rule.name : p.id;
    x.rule = rule;
    if (!byPayee.has(x.payeeId)) byPayee.set(x.payeeId, { id: x.payeeId, name, keys: new Set(), tx: [] });
    const g = byPayee.get(x.payeeId);
    p.members.forEach(m => g.keys.add(m.key));
    g.tx.push(x);
    x.payee = g;
  }

  for (const g of byPayee.values()) for (const dir of ['out', 'in']) {
    const rows = g.tx.filter(x => (x.amount < 0) === (dir === 'out'));
    if (!rows.length) continue;
    // One labelled row explains its unlabelled siblings.
    const votes = new Map();
    let known = 0;
    for (const x of rows) if (x.cat && !x.byModel) { votes.set(x.cat, (votes.get(x.cat) || 0) + 1); known++; }
    const [cat, n] = [...votes].sort((a, b) => b[1] - a[1])[0] || [];
    const nameless = rows.every(x => x.nameless);
    for (const x of rows) {
      if (!x.cat && cat && n / known >= 0.6 && !nameless) { x.cat = cat; x.conf = 'group'; x.why = `same payee as ${n} categorized ${n === 1 ? 'transaction' : 'transactions'}`; }
      const m = !x.cat && x.askName && read(x.askName);
      if (m && m.p >= SURE_ENOUGH) { x.cat = m.cat; x.conf = 'guess'; x.why = `model read the name “${x.askName}”, ${Math.round(m.p * 100)}% sure`; }
      if (!x.cat) {
        const f = FALLBACK[dir][x.method];
        x.cat = f || (dir === 'out' ? 'other' : 'otherIncome');
        x.conf = f ? 'guess' : 'none';
        x.why = f ? `no clue in the text, sent by ${METHODS[x.method].name.toLowerCase()}` : 'no clue in the text';
      }
    }
  }
  inferSalary(byPayee);

  for (const x of tx) {
    const dir = x.amount < 0 ? 'out' : 'in';
    const byRule = narrow => { const w = words.findLast(w => w.cat && isNarrow(w) === narrow && ruleMatches(w, x)); if (w) { x.cat = w.cat; x.conf = 'set'; x.why = w.text ? `your rule for “${w.text}”` : 'your rule'; } };
    byRule(false);
    if (x.rule?.[dir] && CATEGORIES[x.rule[dir]]) { x.cat = x.rule[dir]; x.conf = 'set'; x.why = 'set by you for this payee'; }
    byRule(true);
    const one = rules.single[txKey(x)];
    if (one && CATEGORIES[one]) { x.cat = one; x.conf = 'set'; x.why = 'set by you for this transaction'; }
    const d = new Date(x.t);
    x.y = d.getUTCFullYear(); x.m = d.getUTCMonth(); x.wd = d.getUTCDay();
    x.abs = Math.abs(x.amount);
    x.out = x.amount < 0;
    delete x.rule;
  }
  comingBack(tx, byPayee, words);
  for (const x of tx) {
    x.group = CATEGORIES[x.cat].group;
    x.hay = norm([x.payee.name, x.desc, x.details, x.memo, x.ref, x.cardName ?? '', CATEGORIES[x.cat].name].join(' '));
  }
  return { tx, payees: byPayee };
}

/**
 * Savings coming home are not income. When the text of an incoming payment does not settle it, look at where money went:
 * the same payee, the same rule, or exactly the same amount. Always a guess, so it shows up for a check.
 */
function comingBack(tx, byPayee, words) {
  const saves = cat => CATEGORIES[cat]?.group === 'savings', back = cat => (cat === 'own' ? 'own' : 'drawn');
  const open = x => x.amount > 0 && !x.isCard && x.conf !== 'set' && (['received', 'otherIncome', 'refunds'].includes(x.cat) || (x.cat === 'salary' && x.conf === 'guess'));
  const put = (x, cat, why) => { x.cat = cat; x.conf = 'guess'; x.why = why; };
  for (const g of byPayee.values()) {
    const out = g.tx.filter(x => x.amount < 0), saved = out.filter(x => saves(x.cat));
    if (saved.length && saved.length * 2 > out.length && !out[0].nameless) for (const x of g.tx) if (open(x)) put(x, back(saved[0].cat), 'money you sent to this payee is savings, so this looks like savings coming back');
  }
  const rules = words.filter(w => w.text && saves(w.cat));
  for (const x of tx) if (open(x)) { const w = rules.findLast(w => ruleMatches({ text: w.text, dir: 'in' }, x)); if (w) put(x, back(w.cat), `your rule says “${w.text}” is savings, so this looks like savings coming back`); }
  // A sum that left for savings once or twice and later returned to the cent.
  const gone = new Map();
  for (const x of tx) if (x.amount <= -2000 && x.cat !== 'own' && saves(x.cat)) { const k = Math.round(-x.amount * 100); (gone.get(k) || gone.set(k, []).get(k)).push(x); }
  for (const x of [...tx].sort((a, b) => a.t - b.t)) {
    const list = open(x) && x.cat !== 'salary' && !x.isPerson ? gone.get(Math.round(x.amount * 100)) : null;
    if (!list || list.length > 2) continue;
    const from = list.find(o => !o.returned && o.t < x.t);
    if (from) { from.returned = true; put(x, 'drawn', `exactly what you moved to savings on ${new Date(from.t).toISOString().slice(0, 10)}`); }
  }
}

/** No "salary" word anywhere, but one payer sends a large sum every month. */
function inferSalary(byPayee) {
  const monthly = new Map();
  const ym = x => Math.floor(x.t / 864e5 / 30.44);
  for (const g of byPayee.values()) for (const x of g.tx) if (x.amount > 0) monthly.set(ym(x), (monthly.get(ym(x)) || 0) + x.amount);
  const typical = [...monthly.values()].sort((a, b) => a - b)[Math.floor(monthly.size / 2)] || 0;
  for (const g of byPayee.values()) {
    const rows = g.tx.filter(x => x.amount > 0 && ['guess', 'none'].includes(x.conf) && ['received', 'otherIncome'].includes(x.cat));
    if (rows.length < 4) continue;
    const months = new Set(rows.map(ym));
    const span = Math.max(...months) - Math.min(...months) + 1;
    const mid = rows.map(x => x.amount).sort((a, b) => a - b)[rows.length >> 1];
    if (months.size / span > 0.8 && rows.length / months.size < 1.5 && mid > typical * 0.4)
      for (const x of rows) { x.cat = 'salary'; x.conf = 'guess'; x.why = 'large regular monthly income from one payer'; }
  }
}
