// Script-agnostic text helpers. Everything that compares words goes through norm().

const FOLD = { 'ß': 'ss', 'ø': 'o', 'ł': 'l', 'đ': 'd', 'ı': 'i', 'æ': 'ae', 'œ': 'oe', 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ', 'ى': 'ي', 'ة': 'ه', 'ё': 'е' };
const FOLD_RE = new RegExp(`[${Object.keys(FOLD).join('')}]`, 'g');
const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u00ad]/g;

/** Trim, drop invisible direction marks, collapse whitespace. Keeps case and punctuation. */
export const clean = v => String(v ?? '').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();

/** Comparison form: lower case, no accents/niqqud, no quotes, punctuation to spaces. */
export function norm(v) {
  return clean(v)
    .normalize('NFKD').replace(/\p{M}/gu, '').normalize('NFC')
    .toLowerCase()
    .replace(/["'`´’‘“”„׳״]/g, '')
    .replace(FOLD_RE, c => FOLD[c])
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Languages written without spaces between words need substring matching. */
export const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Hangul}]/u;

const bigrams = s => {
  const out = new Map();
  for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); out.set(g, (out.get(g) || 0) + 1); }
  return out;
};

/** Dice coefficient on character pairs, 0..1. Works for any script. */
export function similarity(a, b) {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const A = bigrams(a), B = bigrams(b);
  let hit = 0;
  for (const [g, n] of A) hit += Math.min(n, B.get(g) || 0);
  return (2 * hit) / (a.length + b.length - 2);
}

/**
 * Keyword index. Entries: "word" (whole word), "stem*" (word start), "two words" (phrase).
 * Hebrew/Arabic one-letter prefixes (ב/ל/ה/... , ال) are tolerated.
 */
export class Matcher {
  constructor() { this.exact = new Map(); this.stem = new Map(); this.phrase = new Map(); this.loose = []; }

  add(raw, value, weight = 1) {
    const isStem = raw.endsWith('*');
    const key = norm(raw);
    if (!key) return this;
    const entry = { key, value, weight };
    if (UNSPACED.test(key)) { entry.key = key.replace(/ /g, ''); this.loose.push(entry); }
    else if (key.includes(' ')) {
      const first = key.slice(0, key.indexOf(' '));
      entry.isStem = isStem;
      if (!this.phrase.has(first)) this.phrase.set(first, []);
      this.phrase.get(first).push(entry);
    } else (isStem ? this.stem : this.exact).set(key, entry);
    return this;
  }

  /** All hits as {value, key, score}. Longer matches score higher. */
  find(text) {
    const t = norm(text);
    if (!t) return [];
    const hits = [];
    const push = (e, penalty = 0) => hits.push({ value: e.value, key: e.key, score: (e.key.length + 2) * e.weight - penalty });
    const words = t.split(' ');
    words.forEach((w, i) => {
      for (const [form, penalty] of variants(w)) {
        if (this.exact.has(form)) push(this.exact.get(form), penalty);
        for (let n = 2; n <= form.length; n++) {
          const e = this.stem.get(form.slice(0, n));
          if (e) push(e, penalty);
        }
        const phrases = this.phrase.get(form);
        if (phrases) {
          const rest = [form, ...words.slice(i + 1)].join(' ');
          for (const e of phrases) if (rest.startsWith(e.key) && (e.isStem || rest.length === e.key.length || rest[e.key.length] === ' ')) push(e, penalty);
        }
      }
    });
    if (this.loose.length && UNSPACED.test(t)) {
      const joined = t.replace(/ /g, '');
      // These scripts pack more meaning per character, so each counts double.
      for (const e of this.loose) if (joined.includes(e.key)) hits.push({ value: e.value, key: e.key, score: (e.key.length * 2 + 2) * e.weight });
    }
    return hits.sort((a, b) => b.score - a.score);
  }

  best(text) { return this.find(text)[0] || null; }
}

/** A word as written, plus the word without a one-letter Hebrew or Arabic prefix. */
export function variants(w) {
  const out = [[w, 0]];
  if (/^[בלהמושכ][א-ת]{3,}$/.test(w)) out.push([w.slice(1), 1]);
  if (/^ال[؀-ۿ]{3,}$/.test(w)) out.push([w.slice(2), 0.5]);
  return out;
}
