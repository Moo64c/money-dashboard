// Checks for a public repository that reads bank statements. CI runs it on every push and pull request:
//   node scripts/check-repo.mjs
// 1. No statements: spreadsheets and PDFs are never committed, except the invented test file pinned below.
// 2. No account or card numbers: account-number shapes, card numbers that pass the Luhn check, IBANs that pass mod 97.
// 3. No real names: every Hebrew word in the tests, the made-up data, the docs and the model's phrases is either in
//    the code's own word lists or in .github/invented.txt, the list of invented names and numbers.
// 4. No invisible or direction characters, which can make code read differently from how it runs.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

const ALLOWED_FILES = { 'test/old-format.xls': '1f7af6e8e5d96e6c0a92aea591f239f0c4d1fef965d97dde7a2ee0634da341eb' };
const STATEMENT = /\.(xlsx?|xlsm|xlsb|ods|csv|tsv|pdf|numbers|ofx|qif|qfx)$/i;
const PEOPLE_LIVE_IN = /^(test\/|public\/js\/demo\.js$|model\/.*\.txt$|.*\.md$)/;
const ALLOWLIST = '.github/invented.txt';
const HIDDEN = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
const HEBREW = /[\u05D0-\u05EA]{2,}/g;

// Tracked files and new ones git does not ignore, so a file is checked before it is added. A file deleted but not yet committed is skipped.
const files = [...new Set(execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\0').filter(Boolean))].filter(f => existsSync(f));
const invented = new Set(readFileSync(ALLOWLIST, 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')));
const problems = [];
const say = (file, text) => problems.push(`${file}: ${text}`);

const luhn = digits => { let s = 0; [...digits].reverse().forEach((c, i) => { let d = +c; if (i % 2) { d *= 2; if (d > 9) d -= 9; } s += d; }); return s % 10 === 0; };
const iban = text => { const t = text.replace(/ /g, ''), r = (t.slice(4) + t.slice(0, 4)).replace(/[A-Z]/g, c => c.charCodeAt(0) - 55); let m = 0; for (const c of r) m = (m * 10 + +c) % 97; return m === 1; };
const NUMBERS = [
  ['an account number', /(?<![\d-])\d{2,3}-\d{3}-\d{4,9}(?![\d-])/g, () => true],
  ['a card number', /(?<!\d)(?:\d{4}[ -]?){3}\d{4}(?!\d)/g, m => luhn(m.replace(/\D/g, ''))],
  ['an IBAN', /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/g, iban],
];

const texts = new Map();
for (const file of files) {
  const bytes = readFileSync(file);
  if (STATEMENT.test(file)) {
    const sum = createHash('sha256').update(bytes).digest('hex');
    if (ALLOWED_FILES[file] !== sum) say(file, ALLOWED_FILES[file] ? `changed (sha256 ${sum}). If it is still invented, update its checksum in scripts/check-repo.mjs.` : 'statements and spreadsheets are never committed.');
    continue;
  }
  if (bytes.subarray(0, 8000).includes(0)) continue; // binary
  texts.set(file, bytes.toString('utf8'));
}

const known = new Set();
for (const [file, text] of texts) if (!PEOPLE_LIVE_IN.test(file)) for (const w of text.match(HEBREW) ?? []) known.add(w);

for (const [file, text] of texts) {
  text.split('\n').forEach((line, i) => {
    const at = `${file}:${i + 1}`;
    for (const m of line.matchAll(HIDDEN)) say(at, `invisible character U+${m[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}. Write it as an escape, such as \\u200e.`);
    for (const [what, re, real] of NUMBERS) for (const [m] of line.matchAll(re)) if (real(m) && !invented.has(m)) say(at, `"${m}" looks like ${what}.`);
    if (PEOPLE_LIVE_IN.test(file)) for (const w of new Set(line.match(HEBREW) ?? [])) if (!known.has(w) && !invented.has(w)) say(at, `"${w}" is not a known word.`);
  });
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} problem(s). This repository is public. If a name or number above is invented, add it to ${ALLOWLIST}, one per line. If it is real, remove it, and rewrite the commit that added it.`);
  process.exit(1);
}
console.log(`Checked ${files.length} files: no statements, account numbers, unknown names or hidden characters.`);
