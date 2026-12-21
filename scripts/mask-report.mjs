// Hides what is private in a PDF report and keeps its layout, so a reader for it can be written without seeing the
// report itself. Runs on this computer only, and needs pdftotext (brew install poppler):
//   node scripts/mask-report.mjs ~/Downloads/report.pdf
// Writes masked-report.txt next to the PDF. Every digit becomes 9. Every word that is not in the lists below (general
// report words, no names) has its letters replaced: a Hebrew letter by \u05D0, any other by x. Positions, punctuation and
// the number of characters stay, so how long a name or an amount is can still be seen. Read the result before you share it.
import { execFileSync } from 'node:child_process';
import { realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkHoldings, readHoldings, readReport, withoutRepeats, wordsOf } from '../public/js/broker.js';

const set = text => new Set(text.trim().split(/\s+/));
const HEBREW = set(`
  דוח דוחות דף עמוד מתוך תאריך תאריכי יום ימים חודש חודשי חודשית שנה שנתי שנתית רבעון רבעוני תקופה תקופת לתאריך נכון
  ינואר פברואר מרץ אפריל מאי יוני יולי אוגוסט ספטמבר אוקטובר נובמבר דצמבר
  חשבון חשבונות לקוח מספר מס שם סוג סוגי תיאור תאור פירוט פרטים פרוט הערות הערה אסמכתא סניף כתובת לכבוד
  תיק השקעות השקעה אחזקות החזקות אחזקה החזקה נכסים נכס הרכב פילוח ריכוז סיכום מצב יתרה יתרות יתרת פתיחה סגירה קודמת נוכחית
  נייר ניירות ערך ניע מניה מניות אגח אגרת אגרות חוב ממשלתי ממשלתיות קונצרני קונצרניות מקמ קרן קרנות נאמנות סל תעודת תעודות
  אופציה אופציות חוזים עתידיים נגזרים פיקדון פיקדונות פקדון פקדונות מזומן מזומנים כספית כספיות מדד צמוד שקלי זר זרים
  כמות יחידות שער שערי מחיר עלות ממוצע ממוצעת קנייה קניה מכירה קניות מכירות שווי שוק אחוז שיעור משקל שינוי
  רווח רווחים הפסד הפסדים ממומש ממומשים תשואה תשואות מצטבר מצטברת נומינלי ריאלי
  תנועה תנועות פעולה פעולות פעילות עסקה עסקאות ביצוע ערכים הפקדה הפקדות משיכה משיכות העברה העברות המרה זיכוי חיוב זכות חובה
  דיבידנד דיבידנדים ריבית קופון פדיון הטבה פיצול תקבול תקבולים תשלום תשלומים סכום סכומים ברוטו נטו
  עמלה עמלות דמי ניהול משמרת טיפול הוצאות הכנסות ניכוי במקור מסים מיסים רווחי הון זיכויים קיזוז מגן חבות
  שעת מועד נוכחי אחרון מקורי רכישה כוללת קני מכי לחיוב לזיכוי אחרי דיב מסח הפ מש
  מטבע מטבעות מטח שח בשח שקל שקלים דולר דולרים אירו יורו ישראל ארהב חול בארץ בורסה סהכ כולל כללי לפי של עד על לא או
`);
const LATIN = set(`
  isin usd eur gbp ils nis etf date page of total account description quantity qty price value market cost average currency
  cash balance buy sell dividend dividends interest tax fee fees commission gross net amount type security securities name
  symbol number no transaction transactions holdings portfolio summary statement report period from to opening closing
  profit loss gain unrealized realized rate exchange stock stocks bond bonds fund funds
`);
const PREFIX = /^[\u05D5\u05D1\u05DC\u05D4\u05DE\u05DB\u05E9]/; // and, in, to, the, from, as, that
const WORD = /[\p{L}\p{M}]+(?:["'\u05F3\u05F4\u2019\u201D][\p{L}\p{M}]+)*/gu; // marks inside a word belong to it, as in initials
const flip = w => [...w].reverse().join('');

const inList = w => HEBREW.has(w) || (w.length > 3 && PREFIX.test(w) && HEBREW.has(w.slice(1)));
/** 'as is', 'backwards' (pdftotext -bbox gives Hebrew as it is drawn, left to right) or null for a word that must be hidden. */
export function known(word) {
  const w = word.replace(/["'\u05F3\u05F4\u2019\u201D]/g, '').toLowerCase();
  if (LATIN.has(w) || inList(w)) return 'as is';
  return /^[\u05D0-\u05EA]+$/.test(w) && inList(flip(w)) ? 'backwards' : null;
}

/** Text safe to show: known words, 9 for every digit, a stand-in for every other letter, and punctuation. */
export function mask(text, seen = () => {}) {
  const letters = w => w.replace(/[\p{L}\p{M}]/gu, c => (/[\u0590-\u05FF\uFB1D-\uFB4F]/.test(c) ? '\u05D0' : 'x'));
  return text
    .replace(WORD, w => { const how = known(w); seen(w, how); return how ? w : letters(w); })
    .replace(/\p{N}/gu, '9')
    // What is not a letter, digit, punctuation or ordinary symbol is shown as a code or a box: a broken font puts text there.
    .replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, c => `<${c.codePointAt(0).toString(16)}>`)
    .replace(/[^\p{L}\p{N}\p{P}\p{S} ]/gu, '\u25A1');
}

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = s => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENTITY[e] ?? m));

/** What pdftotext -bbox wrote -> its pages, each a list of pieces of text with their place. Only words are read from it. */
export const piecesOf = xml => [...xml.matchAll(/<page width="([\d.]+)" height="([\d.]+)"\s*(?:\/>|>([\s\S]*?)<\/page>)/g)].map(page => ({
  width: +page[1], height: +page[2],
  pieces: [...(page[3] ?? '').matchAll(/<word xMin="([-\d.]+)" yMin="([-\d.]+)" xMax="([-\d.]+)" yMax="([-\d.]+)">([\s\S]*?)<\/word>/g)]
    .map(m => ({ x: +m[1], top: +m[2], right: +m[3], bottom: +m[4], text: plain(m[5]) })),
}));

/** -> {text, pages, words, repeated, kept, hidden, backwards}. */
export function maskPages(xml) {
  const pages = piecesOf(xml), own = withoutRepeats(pages.map(p => p.pieces)), count = list => list.reduce((s, p) => s + p.length, 0);
  const n = { pages: pages.length, words: count(pages.map(p => p.pieces)), kept: 0, hidden: 0, backwards: 0 }, out = [];
  n.repeated = n.words - count(own);
  const seen = (w, how) => { n[how ? 'kept' : 'hidden']++; if (how === 'backwards') n.backwards++; };
  own.forEach((pieces, i) => {
    out.push('', `== page ${i + 1}, ${Math.round(pages[i].width)} x ${Math.round(pages[i].height)}`);
    for (const line of wordsOf(pieces)) out.push(`y${Math.round(line[0].top)} h${Math.round(line[0].bottom - line[0].top)} | ${line.map(w => `${Math.round(w.x)}-${Math.round(w.right)}:${mask(w.text, seen)}`).join(' | ')}`);
  });
  return { ...n, text: out.join('\n') };
}

/** Which columns multiply into which, on how many lines. Columns are named by their right edge; no amounts are given. */
export function sums(pages) {
  const found = new Map();
  for (const line of pages.flatMap(wordsOf)) {
    const cells = line.filter(w => /^-?[\d,]+\.\d+$/.test(w.text)).map(w => ({ at: Math.round(w.right), v: Math.abs(Number(w.text.replace(/,/g, ''))) })).filter(c => c.v > 0);
    cells.forEach((a, i) => cells.slice(i + 1).forEach(b => cells.forEach(c => {
      if (c === a || c === b || c.v < 10) return;
      for (const per of [1, 100]) if (Math.abs(a.v * b.v / per - c.v) <= Math.max(0.02, c.v * 0.0002)) { const k = `${a.at} x ${b.at}${per > 1 ? ' / 100' : ''} = ${c.at}`; found.set(k, (found.get(k) || 0) + 1); }
    })));
  }
  return [...found].filter(([, n]) => n > 1).sort((p, q) => q[1] - p[1]).map(([k, n]) => `${k}: ${n} lines`);
}

/** What the dashboard's own reader makes of the holdings, as counts and yes or no. */
export function holdingsReport(pages) {
  const h = readHoldings(pages);
  if (!h) return 'Holdings table: not found.';
  const c = checkHoldings(h), report = readReport(pages), m = report?.checks.moves;
  return [
    `Holdings table: ${h.rows.length} rows, ${h.rows.filter(r => r.due).length} of them a dividend or interest on its way.`,
    `Quantity x price, at the report's own exchange rate = value: ${c.good} of ${c.priced} rows${c.odd.length ? ` (not row ${c.odd.map(r => h.rows.indexOf(r) + 1).join(', ')})` : ''}.`,
    `Rows add up to the total: ${h.total === null ? 'no total found' : c.adds ? 'yes' : 'NO'}.`,
    `Share of the total: right on ${c.sharesGood} of ${c.shares} rows.`,
    report ? `Transactions: ${report.moves.length}. Not recognised: ${m.unknown}. Trades abroad that match what was paid: ${m.paid} of ${m.trades}. What was held follows: ${m.follow} of ${m.steps}. Ends at the holdings: ${m.endsGood} of ${m.ends}.` : 'Date of the report: not found.',
  ].join('\n');
}

/* ---------- the command ---------- */

const MAX = 256 * 1024 * 1024;
const run = (tool, args) => execFileSync(tool, args, { encoding: 'utf8', maxBuffer: MAX, stdio: ['ignore', 'pipe', 'pipe'] });

function askPassword() {
  if (!process.stdin.isTTY) throw new Error('This PDF needs a password. Run the script in a terminal, so it can ask for it.');
  process.stdout.write('Password of the PDF (not shown, not kept): ');
  return new Promise((done, stop) => {
    let typed = '';
    const { stdin } = process;
    stdin.setRawMode(true); stdin.setEncoding('utf8'); stdin.resume();
    const end = () => { stdin.setRawMode(false); stdin.pause(); stdin.off('data', read); process.stdout.write('\n'); };
    const read = chunk => {
      for (const c of chunk) {
        if (c === '\r' || c === '\n') { end(); return done(typed); }
        if (c === '\u0003') { end(); return stop(new Error('Stopped.')); }
        typed = c === '\u007F' ? typed.slice(0, -1) : typed + c;
      }
    };
    stdin.on('data', read);
  });
}

async function main(file) {
  if (!file) throw new Error('Usage: node scripts/mask-report.mjs /path/to/report.pdf');
  const pdf = realpathSync(file);
  let password = [], xml;
  const read = () => run('pdftotext', ['-bbox', '-enc', 'UTF-8', ...password, pdf, '-']);
  try { xml = read(); } catch (e) {
    if (e.code === 'ENOENT') throw new Error('pdftotext was not found. Install it with: brew install poppler');
    if (!/password/i.test(e.stderr ?? '')) throw new Error('pdftotext could not read this file. Is it a PDF?');
    password = ['-upw', await askPassword()];
    try { xml = read(); } catch { throw new Error('The PDF did not open with that password.'); }
  }
  const r = maskPages(xml);
  if (!r.words) throw new Error(`No text in ${r.pages} page(s): the report is a picture, so reading it needs text recognition (OCR). Nothing was written.`);
  // Only how fonts are stored, not their names: whether their letters can be told apart is what matters.
  let fonts = '';
  try { fonts = run('pdffonts', [...password, pdf]).split('\n').slice(2).map(l => /(\S+)\s+(yes|no)\s+(yes|no)\s+(yes|no)\s+\d+\s+\d+\s*$/.exec(l)).filter(Boolean).map(m => `${m[1]}, embedded ${m[2]}, has letter table ${m[4]}`).join('\n'); } catch { fonts = 'unknown'; }
  const counts = `${r.pages} pages, ${r.words} pieces of text. Words kept: ${r.kept} (${r.backwards} of them in left-to-right letter order). Words hidden: ${r.hidden}. Left out because they repeat on most pages: ${r.repeated}.`;
  const own = withoutRepeats(piecesOf(xml).map(p => p.pieces)), checks = `${holdingsReport(own)}\nColumns that multiply, by right edge:\n${sums(own).join('\n') || 'none'}`;
  const body = `Masked report. ${counts}\nEach line: y from the top, height | left-right:text\n\nFonts:\n${fonts}\n\n${checks}\n${r.text}\n`;
  for (let i = 1; ; i++) {
    const to = join(dirname(pdf), `masked-report${i > 1 ? `-${i}` : ''}.txt`);
    try { writeFileSync(to, body, { flag: 'wx', mode: 0o600 }); } catch (e) { if (e.code === 'EEXIST') continue; throw e; }
    console.log(`${counts}\n\n${holdingsReport(own)}\n\nWritten to ${to}\nRead it before you share it.`);
    return;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv[2]).catch(e => { console.error(e.message); process.exitCode = 1; });
