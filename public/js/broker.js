// An investment account's monthly report (PDF) -> what it holds. Works on pieces of text with their place on the page:
// {x, right, top, bottom, text}, one list per page, Hebrew as it is drawn (left to right). Reading the PDF itself is
// done elsewhere, so this runs the same in the browser and in scripts/mask-report.mjs.

const SINGLE = t => [...t].length === 1;
const isNumber = t => /^-?[\d,]*\d(\.\d+)?-?$/.test(t);
const toNumber = t => (isNumber(t) ? Number(t.replace(/[,-]/g, '')) * (t.includes('-') ? -1 : 1) : null);
const wide = p => (p.right - p.x) / p.text.length;
const HEBREW = /[\u05D0-\u05EA]/;

/** A drawn word in reading order: Hebrew is turned around, the numbers and Latin words inside it are not. */
export const reading = t => (HEBREW.test(t) ? [...t].reverse().join('').replace(/[\dA-Za-z][\dA-Za-z.,]*/g, m => [...m].reverse().join('')) : t);

/** Words of one cell, left to right as drawn, in reading order: in a Hebrew text, Latin words next to each other keep theirs. */
function phrase(words) {
  if (!words.some(w => HEBREW.test(w.text))) return words.map(w => w.text).join(' ');
  const out = [];
  let run = [];
  for (const w of [...words].reverse()) { if (HEBREW.test(w.text)) { out.push(...run, reading(w.text)); run = []; } else run.unshift(w.text); }
  return [...out, ...run].join(' ');
}

/** Pieces on one line, top to bottom. */
export function linesOf(pieces) {
  const lines = [], mid = p => (p.top + p.bottom) / 2, tall = p => p.bottom - p.top;
  for (const p of [...pieces].sort((a, b) => mid(a) - mid(b))) {
    const line = lines.at(-1);
    if (line && mid(p) - mid(line[0]) < Math.min(tall(p), tall(line[0])) / 2) line.push(p); else lines.push([p]);
  }
  return lines;
}

/**
 * Some reports carry a second layer of text, the same on most pages and not part of the report. Takes out every piece
 * found with the same text in the same place on more than half of the pages (two at least). A number stays if its line
 * has another number of the same letter width that is not repeated: a 0.00 column may fall in the same place by chance.
 */
export function withoutRepeats(pages) {
  const key = p => `${p.x.toFixed(1)} ${p.top.toFixed(1)} ${p.text}`, on = new Map();
  for (const page of pages) for (const k of new Set(page.map(key))) on.set(k, (on.get(k) || 0) + 1);
  const repeated = p => on.get(key(p)) >= Math.max(2, Math.floor(pages.length / 2) + 1);
  return pages.map(page => linesOf(page).flatMap(line => {
    const own = line.filter(p => !repeated(p) && !SINGLE(p.text) && isNumber(p.text));
    return line.filter(p => !repeated(p) || (!SINGLE(p.text) && isNumber(p.text) && own.some(q => Math.abs(wide(q) / wide(p) - 1) < 0.15)));
  }));
}

/** Lines from left to right, with words that were stored letter by letter put together again. */
export const wordsOf = page => linesOf(page).map(line => line.sort((a, b) => a.x - b.x).reduce((out, p) => {
  const last = out.at(-1), gap = last ? p.x - last.right : Infinity;
  if (gap < 0.07 * (p.bottom - p.top) && gap > -1 && (last.loose || SINGLE(p.text))) Object.assign(last, { right: p.right, text: last.text + p.text, loose: SINGLE(p.text) });
  else out.push({ ...p, loose: SINGLE(p.text) });
  return out;
}, []));

const bare = t => reading(t).replace(/["'\u05F3\u05F4]/g, '');
const COLUMNS = { no: 'מספר', name: 'שם', quantity: 'כמות', price: 'שער', cost: 'עלות', value: 'שווי' };

/**
 * pages: lists of pieces. Returns null if there is no holdings table, or {rows, total}. Each row: {no, name, quantity,
 * price, cost, value, share, due}; due is a dividend or interest on its way, which has a value and no quantity.
 * Cells and headings end at the same right edge, so that is what ties a cell to its column.
 */
export function readHoldings(pages) {
  const rows = [];
  let at = null;
  for (const page of pages) {
    for (const line of wordsOf(page)) {
      const found = Object.entries(COLUMNS).map(([k, word]) => [k, line.find(w => bare(w.text) === word)?.right]);
      if (found.every(([, right]) => right !== undefined)) { at = Object.fromEntries(found); continue; }
      if (!at) continue;
      const cell = k => line.find(w => Math.abs(w.right - at[k]) < 2.5)?.text;
      const value = toNumber(cell('value') ?? '');
      if (value === null) continue;
      if (line.some(w => bare(w.text) === 'סהכ')) return { rows, total: value };
      const quantity = cell('quantity') ?? '', name = line.filter(w => w.right < at.name + 2.5 && w.x > at.quantity + 2);
      const no = cell('no') ?? '', share = line.find(w => w.right < at.value - 40 && isNumber(w.text));
      rows.push({
        no: /^\d+$/.test(no) ? no : '',
        name: phrase(name),
        quantity: toNumber(quantity), price: toNumber(cell('price') ?? ''), cost: toNumber(cell('cost') ?? ''), value,
        share: share ? toNumber(share.text) : null,
        due: /דיבידנד|ריבית/.test(reading(quantity)),
      });
    }
  }
  return at && rows.length ? { rows, total: null } : null;
}

const CURRENCIES = { USD: /דולר|USD/, EUR: /אירו|יורו|EUR/, GBP: /שטרלינג|GBP/ };
const plainNo = no => no.replace(/^0+/, '');

/**
 * Does the table agree with itself? Prices are in hundredths: agorot, or cents that are then changed into shekels at
 * the rate on the table's own row for that currency (agorot for one dollar). Sets each row's currency, and cash for a
 * row that is money. What fits neither way is in odd.
 */
export function checkHoldings({ rows, total }) {
  const rates = [];
  for (const r of rows) {
    const code = Object.keys(CURRENCIES).find(c => CURRENCIES[c].test(r.name));
    r.cash = !r.due && (!r.no || Boolean(code && HEBREW.test(r.name)));
    r.currency = r.cash ? (r.no ? code : 'ILS') : null; // the dollar row may have no price, as when it is empty
    if (r.cash && code && r.price) { r.currency = code; rates.push({ code, rate: r.price }); }
  }
  const priced = rows.filter(r => !r.due && r.quantity && r.price), odd = [];
  for (const r of priced) {
    // Everything is printed rounded, which matters for a fraction of a share.
    const near = (v, ...parts) => Math.abs(v - r.value) <= 0.02 + Math.abs(v) * parts.reduce((s, p) => s + 0.0051 / Math.abs(p), 0), inAgorot = r.quantity * r.price / 100;
    if (r.cash) { if (!near(inAgorot, r.quantity, r.price)) odd.push(r); continue; }
    const abroad = rates.find(q => near(inAgorot * q.rate / 100, r.quantity, r.price, q.rate));
    r.currency = near(inAgorot, r.quantity, r.price) ? 'ILS' : abroad?.code ?? null;
    if (!r.currency) odd.push(r);
  }
  const sum = rows.reduce((s, r) => s + r.value, 0), shared = rows.filter(r => r.share !== null);
  return {
    priced: priced.length, good: priced.length - odd.length, odd, rates,
    adds: total !== null && Math.abs(sum - total) <= 0.005 * rows.length + 0.005,
    shares: shared.length, sharesGood: total ? shared.filter(r => Math.abs(r.value / total * 100 - r.share) <= 0.0101).length : 0,
  };
}

/* ---------- transactions ---------- */

const dayOf = t => { const m = /^(\d\d)\/(\d\d)\/(\d{2}|\d{4})$/.exec(t ?? ''); if (!m) return null; const at = Date.UTC(m[3].length === 2 ? 2000 + +m[3] : +m[3], m[2] - 1, +m[1]); return new Date(at).getUTCDate() === +m[1] ? at : null; };

/** Where each column ends, if this line is the heading of the transactions. Two columns are called quantity, and two start with the same short word. */
function moveColumns(line) {
  const all = word => line.filter(w => bare(w.text) === word).map(w => w.right).sort((a, b) => a - b);
  const one = { settled: all('יום')[0], name: all('שם')[0], type: all('סוג')[0], price: all('שער')[0], amount: all('סכום')[0], fee: all('עמלה')[0], date: all('תאריך')[0] };
  const quantity = all('כמות'), short = all('מס');
  return Object.values(one).some(x => x === undefined) || quantity.length < 2 ? null : { ...one, quantity: quantity.at(-1), after: quantity[0], no: short.at(-1), tax: short.length > 1 ? short[0] : undefined };
}

/** What a row is. Dividends and the tax kept from them are written as credits and debits of money, and tax as if it were a security. */
function kindOf(type, name, quantity) {
  const taxed = /(^|[\s/\\])מס([\s/\\]|$)/.test(type); // מש/מס: money taken out for tax
  if (/דיב/.test(`${type} ${name}`)) return taxed ? 'withheld' : 'dividend';
  if (/מסח/.test(`${type} ${name}`)) return 'withheld';
  if (taxed || /^מס([\s/\\]|$)/.test(name)) return 'tax';
  // Money from your main account, and back to it. Tax can be a withdrawal too, and was told apart above by its name.
  if (/^(הפקדה|העברה)([\s/\\]|$)|^הפ?[/\\]הע/.test(type)) return quantity < 0 ? 'withdraw' : 'deposit';
  if (/^משיכה([\s/\\]|$)/.test(type)) return 'withdraw';
  if (/^ק(ניה|נייה)?(\/|$)/.test(type)) return 'buy';
  if (/^מ(כירה)?(\/|$)/.test(type)) return 'sell';
  if (/ריבית/.test(`${type} ${name}`)) return quantity < 0 ? 'charged' : 'interest';
  return 'other';
}

/**
 * Every transaction: {settled, date, no, name, type, kind, quantity, price, amount, fee, after, leg}. leg is the second
 * line of a trade abroad: the money it moved, {currency, amount}, negative when paid. after is how much of it was held then.
 */
export function readMoves(pages) {
  const moves = [];
  let carried = null; // a trade at the end of a page, whose second line may open the next one
  for (const page of pages) {
    let at = null, last = null, y = 0;
    for (const line of wordsOf(page)) {
      const heading = moveColumns(line);
      if (heading) { at = heading; last = null; continue; }
      if (!at) continue;
      // A long name runs into the type, with nothing between them.
      const words = line.flatMap(w => {
        const cut = w.x < at.type - 4 && w.right > at.type + 2.5 && /^[\u05D0-\u05EA"'\u05F3\u05F4/.]+/.exec(w.text)?.[0];
        return cut && cut.length < w.text.length ? [{ ...w, text: cut, right: at.type }, { ...w, text: w.text.slice(cut.length), x: at.type }] : [w];
      });
      const cell = k => words.find(w => Math.abs(w.right - at[k]) < 2.5)?.text ?? '', num = k => toNumber(cell(k)), top = line[0].top;
      const named = words.filter(w => w.right < at.name + 2.5 && w.x > at.type - 0.5), name = phrase(named);
      const settled = dayOf(cell('settled'));
      const second = /^[A-Z]{3}$/.exec(cell('type'))?.[0];
      if (!last && carried && settled === null && second && num('quantity') !== null) { last = carried; y = top; }
      carried = null;
      if (settled !== null && num('quantity') !== null) {
        const type = reading(cell('type')), quantity = num('quantity');
        last = { settled, date: dayOf(cell('date')) ?? settled, no: /^\d+$/.test(cell('no')) ? cell('no') : '', name, type, kind: '', quantity, price: num('price'), amount: num('amount'), fee: num('fee'), after: num('after'), leg: null };
        moves.push(last); y = top;
      } else if (last && top - y < 26) {
        const currency = second;
        if (currency && num('quantity') !== null) last.leg = { currency, amount: (/חיוב/.test(name) ? -1 : 1) * Math.abs(num('quantity')) };
        else if (name && !last.leg) last.name = `${last.name} ${name}`.trim();
        y = top;
      } else last = null;
    }
    carried = last && !last.leg && last.price ? last : null;
  }
  for (const m of moves) m.kind = kindOf(m.type, m.name, m.quantity);
  return moves;
}

/** Are the trades' sums right, does what was held follow from row to row, and does it end at what the holdings say? */
export function checkMoves(moves, rows) {
  // What was paid includes the commission, which on a small trade is a fixed sum.
  const trades = moves.filter(m => m.leg && m.price), paid = trades.filter(m => Math.abs(Math.abs(m.quantity * m.price / 100) - Math.abs(m.leg.amount)) <= 0.02 * Math.abs(m.leg.amount) + 10);
  const byNo = Map.groupBy ? Map.groupBy(moves.filter(m => m.no && m.after !== null), m => m.no) : moves.filter(m => m.no && m.after !== null).reduce((all, m) => all.set(m.no, [...(all.get(m.no) ?? []), m]), new Map());
  const held = new Map(rows.filter(r => !r.due && r.no && r.quantity !== null).map(r => [plainNo(r.no), r.quantity]));
  const same = (a, b) => Math.abs(a - b) < 0.011, ends = [], steps = { down: 0, up: 0, total: 0 };
  for (const [no, list] of byNo) {
    // Money also moves with the trades it pays for, which are rows of something else.
    if (list.some(m => ['dividend', 'withheld'].includes(m.kind))) continue;
    for (let i = 1; i < list.length; i++) { steps.total++; if (same(list[i - 1].after + list[i].quantity, list[i].after)) steps.down++; if (same(list[i].after + list[i - 1].quantity, list[i - 1].after)) steps.up++; }
    if (list[0].kind === 'tax') continue;
    ends.push(same(held.get(plainNo(no)) ?? 0, list.at(-1).after) || same(held.get(plainNo(no)) ?? 0, list[0].after));
  }
  return { trades: trades.length, paid: paid.length, steps: steps.total, follow: Math.max(steps.down, steps.up), ends: ends.length, endsGood: ends.filter(Boolean).length, unknown: moves.filter(m => m.kind === 'other').length };
}

/* ---------- the whole report ---------- */

/** The account's number, from the line at the top of each page. That line repeats, so read it before withoutRepeats. */
export function accountOf(pages) {
  for (const page of pages) for (const line of wordsOf(page)) if (line.some(w => bare(w.text) === 'לחשבון')) { const no = line.find(w => /^\d{4,}$/.test(w.text)); if (no) return no.text; }
  return '';
}

/** pages without their repeats -> {t, rows, total, moves, checks}, or null when this is not such a report. t is the day the holdings are of. */
export function readReport(pages) {
  const holdings = readHoldings(pages);
  if (!holdings) return null;
  const dated = wordsOf(pages[0] ?? []).map(line => ({ line, t: line.map(w => (/^\d\d\/\d\d\/\d{4}$/.test(w.text) ? dayOf(w.text) : null)).find(t => t !== null) })).filter(q => q.t !== undefined);
  const t = (dated.find(q => q.line.some(w => bare(w.text).replace(/\W*:$|^:/g, '') === 'ליום')) ?? dated[0])?.t ?? null;
  if (t === null) return null;
  const moves = readMoves(pages), holdingsCheck = checkHoldings(holdings), checks = { holdings: holdingsCheck, moves: checkMoves(moves, holdings.rows) };
  // A dividend is in the currency whose rate stands where a price would be. The rate moves a little within a month.
  const { rates } = holdingsCheck, numbered = new Map(holdings.rows.filter(r => r.cash && r.no).map(r => [plainNo(r.no), r.currency]));
  const securities = new Set(holdings.rows.filter(r => !r.cash && r.no).map(r => plainNo(r.no)));
  for (const m of moves) {
    // Shares moved in or out, not money: what they cost is not here, so this is for you to say.
    if (['deposit', 'withdraw'].includes(m.kind) && m.no && securities.has(plainNo(m.no))) { m.kind = 'other'; checks.moves.unknown++; }
    const money = ['dividend', 'withheld', 'interest', 'charged', 'tax', 'deposit', 'withdraw', 'other'].includes(m.kind);
    m.currency = m.leg?.currency ?? (money ? numbered.get(plainNo(m.no)) ?? (m.price === 100 || m.price === 1 ? 'ILS' : rates.map(q => ({ ...q, off: Math.abs(m.price / q.rate - 1) })).filter(q => q.off < 0.15).sort((a, b) => a.off - b.off)[0]?.code ?? null) : null);
  }
  return { t, ...holdings, moves, checks };
}
