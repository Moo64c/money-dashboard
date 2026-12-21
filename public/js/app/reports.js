// Investment reports (PDF): opening one, keeping it next to the other files, and what several say together.
import { accountOf, readReport, withoutRepeats } from '../broker.js';
import { day, sum } from '../analyze.js';
import { bdi, h } from '../dom.js';
import { readPdf } from '../pdf-read.js';
import { ReadError } from '../readers.js';
import { settled } from '../lines.js';
import { $, S, count } from './state.js';

export const isPdf = (name, bytes) => /\.pdf$/i.test(name) || String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-';

/** Saved small: the text of each page without its second layer, so a better reader helps old reports too. The password is never kept. */
const pack = pages => pages.map(page => page.map(p => [p.x, p.right, p.top, p.bottom].map(n => Math.round(n * 10) / 10).concat(p.text)));
const unpack = pages => pages.map(page => page.map(([x, right, top, bottom, text]) => ({ x, right, top, bottom, text })));
export const openReport = x => ({ ...x, result: readReport(unpack(x.report.pages)) });

/** Asks for a PDF's own password. tried: the ones given for other files added together, which are often the same. */
function askPassword(name, wrong) {
  return new Promise(done => {
    const d = $('dialog'), input = h('input', { class: 'field', type: 'password', autocomplete: 'off', required: true });
    let given = null;
    d.onclose = () => { d.onclose = null; done(given); };
    d.replaceChildren(h('form', { class: 'newcat', onsubmit: e => { e.preventDefault(); given = input.value; d.close(); } },
      h('h2', {}, 'This PDF has a password'), h('p', {}, bdi(name), ' is locked with the password your broker gave it. It is used here to open the file, and is not kept.'),
      h('label', {}, 'Password of the PDF', input), h('p', { class: 'muted', role: 'alert' }, wrong ? 'That password did not open it. Try again.' : ''),
      h('footer', {}, h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Skip this file'), h('button', { class: 'btn primary' }, 'Open'))));
    if (!d.open) d.showModal();
    input.focus();
  });
}

/** Adds one report. Returns what to say about it, or nothing. passwords: those that worked for the files before it. */
export async function addReport(name, bytes, passwords) {
  const untried = [...passwords];
  let used = null, asked = false;
  const pages = await readPdf(bytes, async wrong => { used = untried.pop() ?? await askPassword(name, wrong && asked).then(p => { asked = true; return p; }); return used; });
  if (used !== null && !passwords.includes(used)) passwords.push(used);
  if (!pages.some(p => p.length)) throw new ReadError('This PDF is a picture, with no text to read.');
  const x = openReport({ file: name, report: { account: accountOf(pages), pages: pack(withoutRepeats(pages)) } });
  if (!x.result) throw new ReadError('No holdings table was found. Only monthly investment reports can be read from a PDF; for bank files, use Excel or CSV.');
  const same = S.reports.find(y => y.report.account === x.report.account && y.result?.t === x.result.t);
  if (same && JSON.stringify(same.report) === JSON.stringify(x.report)) return { text: `${name} is already here.` };
  S.reports = [...S.reports.filter(y => y !== same), x].sort((a, b) => (a.result?.t ?? 0) - (b.result?.t ?? 0));
  return { added: true, text: same ? `${name} took the place of the report of ${day(x.result.t)}.` : null };
}

/** The reports by account: the newest one, all of them in order, and every transaction once though two reports may overlap. */
export function investments() {
  const by = new Map();
  for (const x of S.reports) if (x.result) by.set(x.report.account, [...(by.get(x.report.account) ?? []), x]);
  return [...by].map(([no, list]) => {
    const moves = [], had = new Map();
    for (const { result } of list) {
      const here = new Map();
      for (const m of result.moves) {
        const key = JSON.stringify([m.settled, m.date, m.no, m.type, m.name, m.quantity, m.price, m.amount, m.after]), n = (here.get(key) ?? 0) + 1;
        here.set(key, n);
        if (n > (had.get(key) ?? 0)) { had.set(key, n); moves.push(settled(m, S.rules.accounts?.lines)); }
      }
    }
    return { no, list, now: list.at(-1).result, moves: moves.sort((a, b) => b.date - a.date) };
  });
}

/** What a holding is called in your choices: its number, or its name when it has none. */
export const idOfRow = r => r.no.replace(/^0+/, '') || r.name;
export const worth = r => r.total ?? sum(r.rows.map(x => x.value));

/** How well a report was read: [{good, text}]. */
export function checksOf({ checks: { holdings: c, moves: m }, total, rows, moves }) {
  const unknown = moves.map(x => settled(x, S.rules.accounts?.lines)).filter(x => x.kind === 'other' && !x.sorted);
  const all = (n, of, text) => of > 0 && { good: n === of, text: `${text}: ${n} of ${of}` };
  return [
    total === null ? { good: false, text: 'The table has no total to check against' } : { good: c.adds, text: c.adds ? `${count(rows.length, 'row')} add up to the printed total` : 'The rows do not add up to the printed total' },
    all(c.sharesGood, c.shares, 'Percentages that are right'), all(c.good, c.priced, 'Quantity × price gives the value'),
    all(m.paid, m.trades, 'Trades abroad that match what was paid'), all(m.follow, m.steps, 'Quantities that follow from row to row'), all(m.endsGood, m.ends, 'Transactions that end at the holdings'),
    unknown.length > 0 && { good: false, text: `${count(unknown.length, 'transaction')} of ${moves.length} of a kind not recognised: ${[...new Set(unknown.map(x => x.type || x.name || 'no name'))].join(', ')}` },
  ].filter(Boolean);
}
