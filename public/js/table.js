// Finds the transaction table inside an arbitrary sheet and turns rows into transactions.
import { clean, norm } from './text.js';

/** What each column can mean. Compared after norm(), in order of specificity. */
const HEADERS = {
  valueDate: ['תאריך ערך', 'יום ערך', 'value date', 'valuta', 'valutadatum', 'wertstellung', 'date de valeur', 'date valeur', 'fecha valor', 'data valuta', 'data valor', 'дата валютирования', 'تاريخ القيمة', 'data waluty', 'valör tarihi', 'rentedatum', 'posting date', 'posted date', 'settlement date'],
  chargeDate: ['תאריך חיוב', 'תאריך החיוב', 'מועד חיוב', 'מועד החיוב', 'charge date', 'billing date', 'statement date'],
  card: ['4 ספרות אחרונות', '4 ספרות אחרונות של כרטיס האשראי', 'מספר כרטיס', 'כרטיס', 'card', 'card number', 'card no', 'last 4 digits'],
  date: ['תאריך', 'תאריך עסקה', 'תאריך העסקה', 'תאריך רכישה', 'תאריך פעולה', 'תאריך ביצוע', 'date', 'transaction date', 'trans date', 'booking date', 'datum', 'buchungstag', 'buchungsdatum', 'fecha', 'fecha operacion', 'data', 'data operazione', 'data contabile', 'data movimento', 'date operation', 'date de l operation', 'date comptable', 'дата', 'дата операции', 'дата проводки', 'التاريخ', 'تاريخ', 'تاريخ العملية', 'data operacji', 'data transakcji', 'tarih', 'islem tarihi', 'dato', 'bokforingsdatum', 'paivamaara', 'datum provedeni', 'ημερομηνια', '日付', '取引日', '利用日', 'ご利用日', '交易日期', '日期', '记账日期', '거래일', '거래일자', '거래일시', '날짜', 'दिनांक', 'तारीख', 'วันที่', 'ngay giao dich', 'tanggal'],
  debit: ['חובה', 'בחובה', 'סכום חובה', 'הוצאה', 'debit', 'debits', 'debit amount', 'withdrawal', 'withdrawals', 'money out', 'paid out', 'out', 'soll', 'belastung', 'lastschrift', 'débit', 'montant debit', 'cargo', 'cargos', 'debe', 'adeudo', 'dare', 'addebiti', 'uscite', 'débito', 'debito', 'расход', 'списание', 'дебет', 'مدين', 'السحب', 'obciazenia', 'wydatki', 'borc', 'af', '出金', 'お支払金額', '支出', '借方', '支出金额', '출금', '출금액', '찾으신금액', 'ถอน', 'ghi no'],
  credit: ['זכות', 'בזכות', 'סכום זכות', 'הכנסה', 'credit', 'credits', 'credit amount', 'deposit', 'deposits', 'money in', 'paid in', 'in', 'haben', 'gutschrift', 'crédit', 'montant credit', 'abono', 'abonos', 'haber', 'avere', 'accrediti', 'entrate', 'crédito', 'credito', 'приход', 'зачисление', 'кредит', 'поступление', 'دائن', 'الايداع', 'uznania', 'wplywy', 'alacak', 'bij', '入金', 'お預り金額', '收入', '贷方', '收入金额', '입금', '입금액', '맡기신금액', 'ฝาก', 'ghi co'],
  balance: ['יתרה', 'יתרה בשח', 'יתרה בש"ח', 'יתרה משוערכת', 'balance', 'running balance', 'saldo', 'kontostand', 'solde', 'остаток', 'баланс', 'الرصيد', 'bakiye', 'saldo po operacji', 'zustatek', 'υπολοιπο', '残高', '差引残高', '余额', '账户余额', '잔액', 'शेष', 'คงเหลือ', 'so du'],
  charged: ['סכום חיוב', 'סכום לחיוב', 'סכום החיוב', 'סכום חיוב בשח', 'billing amount', 'charged amount', 'amount charged', 'montant debite', 'importe cargado', 'abrechnungsbetrag'],
  amount: ['סכום', 'סכום עסקה', 'סכום העסקה', 'סכום הפעולה', 'סכום בשח', 'amount', 'transaction amount', 'value', 'sum', 'betrag', 'umsatz', 'montant', 'importe', 'importo', 'valor', 'monto', 'quantia', 'montante', 'сумма', 'сумма операции', 'المبلغ', 'مبلغ', 'kwota', 'tutar', 'bedrag', 'belopp', 'belob', 'belop', 'summa', 'castka', 'suma', 'ποσο', '金額', '利用金額', '金额', '交易金额', '거래금액', '금액', 'राशि', 'จำนวนเงิน', 'so tien', 'jumlah'],
  description: ['תיאור', 'תיאור הפעולה', 'תיאור פעולה', 'סוג פעולה', 'הפעולה', 'פעולה', 'שם בית עסק', 'שם בית העסק', 'בית עסק', 'description', 'merchant', 'merchant name', 'payee', 'name', 'transaction', 'transaction description', 'narrative', 'particulars', 'beschreibung', 'verwendungszweck', 'buchungstext', 'auftraggeber empfanger', 'beguenstigter zahlungspflichtiger', 'libelle', 'descripcion', 'concepto', 'movimiento', 'descrizione', 'causale', 'descricao', 'historico', 'описание', 'назначение платежа', 'наименование', 'الوصف', 'البيان', 'opis', 'opis operacji', 'tytul', 'aciklama', 'omschrijving', 'naam omschrijving', 'beskrivelse', 'text', 'transaktion', 'popis', 'descriere', 'περιγραφη', '摘要', '内容', '利用店名', 'お取り扱い内容', '交易摘要', '交易对方', '商户名称', '적요', '내용', '거래내용', 'विवरण', 'รายการ', 'noi dung', 'keterangan'],
  details: ['מידע נוסף', 'פירוט', 'פרטים', 'פירוט נוסף', 'תיאור מורחב', 'תאור מורחב', 'עבור', 'additional info', 'additional information', 'details', 'extended description', 'detail', 'informations complementaires', 'detalle', 'detalles', 'dettagli', 'observaciones', 'detalhes', 'детали', 'подробности', 'تفاصيل', 'szczegoly', 'mededelingen', 'detaylar', '備考', '备注', '附言', '비고', '메모'],
  memo: ['הערה', 'הערות', 'note', 'notes', 'memo', 'comment', 'comments', 'notiz', 'remarque', 'nota', 'notas', 'note', 'комментарий', 'ملاحظات', 'uwagi', 'not', 'opmerking'],
  bankCategory: ['ענף', 'קטגוריה', 'category', 'kategorie', 'categorie', 'categoria', 'категория', 'فئة', 'kategoria', 'kategori', 'カテゴリ', '分类', '카테고리'],
  type: ['סוג עסקה', 'סוג העסקה', 'type', 'transaction type', 'typ', 'umsatzart', 'tipo', 'тип', 'mutatiesoort', '交易类型', '거래구분'],
  ref: ['אסמכתה', 'אסמכתא', 'מספר אסמכתא', 'reference', 'ref', 'ref no', 'transaction id', 'cheque no', 'check number', 'referenz', 'referencia', 'riferimento', 'numer referencyjny', 'номер документа', 'المرجع', '거래번호', '交易流水号'],
};
export const ROLES = Object.keys(HEADERS);
const HEADER_INDEX = new Map(Object.entries(HEADERS).flatMap(([role, list]) => list.map(h => [norm(h), role])));
const PREFIXES = [...HEADER_INDEX].filter(([k]) => k.length >= 4).sort((a, b) => b[0].length - a[0].length);

function roleOf(cell) {
  if (typeof cell !== 'string') return null;
  const k = norm(cell);
  if (!k || k.length > 60) return null;
  if (HEADER_INDEX.has(k)) return HEADER_INDEX.get(k);
  // "Amount (EUR)", "יתרה בש"ח ליום"... : a known header followed by a qualifier.
  if (k.split(' ').length > 5) return null;
  return PREFIXES.find(([h]) => k.startsWith(h + ' '))?.[1] ?? null;
}

/** How much a row looks like the header of a transaction table. */
export function scoreHeaderRow(row) {
  const roles = new Set(row.map(roleOf).filter(Boolean));
  if (!roles.size) return 0;
  const money = ['debit', 'credit', 'amount', 'charged'].some(r => roles.has(r));
  const date = roles.has('date') || roles.has('valueDate');
  const text = roles.has('description') || roles.has('details');
  return roles.size + (money ? 3 : 0) + (date ? 3 : 0) + (text ? 2 : 0) - (money && date ? 0 : 4);
}

/* ---------- values ---------- */

const DIGITS = /[٠-٩۰-۹०-९０-９]/g;
const asciiDigits = s => s.replace(DIGITS, c => String((c.charCodeAt(0) - (c >= '０' ? 0xff10 : c >= '०' ? 0x0966 : c >= '۰' ? 0x06f0 : 0x0660))));

/** '.' or ',' - judged over the whole column because "1.234" alone is ambiguous. */
export function decimalMark(values) {
  let dot = 0, comma = 0;
  for (const v of values) {
    if (typeof v !== 'string') continue;
    const m = asciiDigits(clean(v)).match(/([.,])(\d+)\D*$/);
    if (!m) continue;
    const both = /\d[.,]\d.*[.,]\d/.test(v) && v.includes('.') && v.includes(',');
    const vote = both ? 5 : m[2].length === 3 ? 0 : 2;
    if (m[1] === '.') dot += vote; else comma += vote;
    if (!both && m[2].length === 3) { if (m[1] === '.') comma += 0.5; else dot += 0.5; }
  }
  return comma > dot ? ',' : '.';
}

export function parseAmount(v, mark = '.') {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = asciiDigits(clean(v)).replace(/[−–—﹣－]/g, '-');
  if (!/\d/.test(s) || /\d[/:]\d/.test(s)) return null;
  const letters = s.replace(/[^\p{L}]/gu, '');
  if (letters.length > 5) return null;
  const negative = /^\(.*\)$/.test(s) || /^[^\d]*-/.test(s) || /\d\s*-\s*\D*$/.test(s) || /\b(dr|db)\b/i.test(s);
  s = s.replace(/[^\d.,]/g, '').replace(/^[.,]+(?=\d{3,})|[.,]+$/g, '');
  s = mark === ',' ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  const n = parseFloat(s);
  return Number.isFinite(n) ? (negative ? -n : n) : null;
}

// Month names in many languages, taken from the browser's own locale data.
let monthNames;
function monthFrom(word) {
  if (!monthNames) {
    monthNames = new Map();
    for (const loc of ['en', 'he', 'ar', 'ru', 'uk', 'de', 'fr', 'es', 'pt', 'it', 'nl', 'pl', 'tr', 'sv', 'da', 'nb', 'fi', 'cs', 'ro', 'el', 'hu', 'id', 'vi', 'hi', 'th'])
      for (const month of ['long', 'short']) for (const extra of [{}, { day: 'numeric' }]) {
        const f = new Intl.DateTimeFormat(loc, { month, ...extra, timeZone: 'UTC', numberingSystem: 'latn' });
        for (let m = 0; m < 12; m++) {
          const part = f.formatToParts(Date.UTC(2024, m, 15)).find(p => p.type === 'month')?.value;
          const k = norm(part || '');
          if (k && !/^\d+$/.test(k) && !monthNames.has(k)) monthNames.set(k, m + 1);
        }
      }
  }
  const k = norm(word);
  return monthNames.get(k) ?? monthNames.get(k.slice(0, 3)) ?? null;
}

const utc = (y, m, d) => {
  if (y < 100) y += y < 70 ? 2000 : 1900;
  if (y < 1970 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const t = Date.UTC(y, m - 1, d);
  return new Date(t).getUTCDate() === d ? t : null;
};

/** 'mdy' only when the column proves it (a second part above 12 and no first part above 12). */
export function dateOrder(values) {
  let dmy = 0, mdy = 0;
  for (const v of values) {
    const m = /^\D*(\d{1,2})[./\- ](\d{1,2})[./\- ]\d{2,4}/.exec(asciiDigits(clean(v)));
    if (m) { if (+m[1] > 12) dmy++; else if (+m[2] > 12) mdy++; }
  }
  return mdy > dmy ? 'mdy' : 'dmy';
}

export function parseDate(v, { order = 'dmy', is1904 = false } = {}) {
  if (typeof v === 'number') {
    if (v >= 19000101 && v <= 21001231) return utc(Math.floor(v / 1e4), Math.floor(v / 100) % 100, v % 100);
    if (v < 25569 || v > 73415) return null;
    return (Math.floor(v) + (is1904 ? 1462 : 0) - 25569) * 864e5;
  }
  const s = asciiDigits(clean(v));
  if (!s || s.length > 40) return null;
  let m;
  if ((m = /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/.exec(s)) || (m = /^(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})/.exec(s)) || (m = /^(\d{4})(\d{2})(\d{2})$/.exec(s))) return utc(+m[1], +m[2], +m[3]);
  if ((m = /^(?:\p{L}+\.?,?\s+)?(\d{1,2})[./\-](\d{1,2})[./\-](\d{4}|\d{2})(?!\d)/u.exec(s))) return order === 'mdy' ? utc(+m[3], +m[1], +m[2]) : utc(+m[3], +m[2], +m[1]);
  if ((m = /(\d{1,2})(?:st|nd|rd|th|\.)?[\s\-/]*(?:de\s+|ב)?([\p{L}\p{M}]{3,}\.?)[\s\-/,]*(?:de\s+)?(\d{4}|\d{2})\b/u.exec(s))) { const mo = monthFrom(m[2]); return mo && utc(+m[3], mo, +m[1]); }
  if ((m = /([\p{L}\p{M}]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/u.exec(s))) { const mo = monthFrom(m[1]); return mo && utc(+m[3], mo, +m[2]); }
  return null;
}

const CURRENCIES = [['ILS', /₪|ש["״']?ח|\bILS\b|\bNIS\b|שקל/i], ['EUR', /€|\bEUR\b|euro/i], ['GBP', /£|\bGBP\b/i], ['JPY', /円|\bJPY\b/i], ['CNY', /\bCNY\b|\bRMB\b|人民币/i], ['KRW', /₩|\bKRW\b/i], ['RUB', /₽|\bRUB\b|руб/i], ['UAH', /₴|\bUAH\b/i], ['INR', /₹|\bINR\b/i], ['TRY', /₺|\bTRY\b/i], ['PLN', /zł|\bPLN\b/i], ['CHF', /\bCHF\b/i], ['THB', /฿|\bTHB\b/i], ['BRL', /R\$|\bBRL\b/i], ['CAD', /C\$|\bCAD\b/i], ['AUD', /A\$|\bAUD\b/i], ['SEK', /\bSEK\b/i], ['NOK', /\bNOK\b/i], ['DKK', /\bDKK\b/i], ['CZK', /Kč|\bCZK\b/i], ['USD', /\$|\bUSD\b/i]];
export function findCurrency(cells) {
  const votes = new Map();
  for (const c of cells) if (typeof c === 'string' && c.length < 60) {
    const hit = CURRENCIES.find(([, re]) => re.test(c));
    if (hit) votes.set(hit[0], (votes.get(hit[0]) || 0) + 1);
  }
  return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** The currency a bank file names in words above its table: "מטבע: דולר ארה"ב", "Currency: Euro". */
const NAMES = [['CAD', /דולר קנדי|canadian dollar/], ['AUD', /דולר אוסטרלי|australian dollar/], ['USD', /דולר|us dollar|^usd$/], ['EUR', /אירו|יורו|^euro?$/], ['GBP', /ליש?ט|לירה שטרלינג|לירות? שטרלינג|pound|^gbp$/], ['CHF', /פרנק שוויצרי|פרנק שויצרי|swiss franc|^chf$/], ['JPY', /ינ יפני|^yen$|^jpy$/], ['ILS', /שקל|^שח$|^ils$|^nis$/]];
export function namedCurrency(rows) {
  for (const row of rows) for (const [i, cell] of row.entries()) {
    const label = norm(cell);
    if (label !== 'מטבע' && label !== 'מטבע החשבונ' && label !== 'currency') continue;
    const value = norm(row.slice(i + 1).find(c => clean(c) !== '') ?? '');
    const hit = NAMES.find(([, re]) => re.test(value));
    if (hit) return hit[0];
  }
  return null;
}

/* ---------- layout ---------- */

const complete = c => 'date' in c && ('debit' in c || 'credit' in c || 'amount' in c || 'charged' in c);
function columnsOf(row) {
  const cols = {};
  row.forEach((cell, i) => {
    const role = roleOf(cell);
    if (!role) return;
    if (!(role in cols)) cols[role] = i;
    // "Name" and "Description" side by side: keep both texts.
    else if (role === 'description' && !('details' in cols)) cols.details = i;
  });
  return cols;
}

/** Guess {header, cols, ...} for a sheet. cols maps role -> column index. */
export function detectLayout(sheet) {
  const { rows } = sheet;
  let header = -1, top = 5;
  rows.slice(0, 200).forEach((r, i) => { const s = scoreHeaderRow(r); if (s > top) { top = s; header = i; } });
  const cols = header >= 0 ? columnsOf(rows[header]) : {};
  cols.date ??= cols.valueDate ?? cols.chargeDate;
  if (cols.date === undefined) delete cols.date;
  let certain = complete(cols) && ('description' in cols || 'details' in cols);
  if (!certain) { inferColumns(rows, header, cols); certain = false; }
  return { header, cols, certain, usable: complete(cols), signs: 'auto' };
}

/** No usable header: look at what the columns contain instead. */
function inferColumns(rows, header, cols) {
  const body = rows.slice(header + 1).filter(r => r.filter(c => c !== '').length >= 3).slice(0, 400);
  if (!body.length) return;
  const width = Math.max(...body.map(r => r.length));
  const taken = new Set(Object.values(cols));
  const stats = [];
  for (let i = 0; i < width; i++) {
    if (taken.has(i)) continue;
    const vals = body.map(r => r[i]).filter(v => v !== '' && v !== undefined);
    if (!vals.length) continue;
    const order = dateOrder(vals), mark = decimalMark(vals);
    const share = f => vals.filter(f).length / vals.length;
    const nums = vals.map(v => parseAmount(v, mark)).filter(n => n !== null);
    stats.push({
      i, fill: vals.length / body.length, nums, distinct: new Set(vals).size / vals.length,
      date: share(v => parseDate(v, { order }) !== null),
      number: nums.length / vals.length,
      cents: nums.filter(n => n % 1 !== 0).length / (nums.length || 1),
      text: share(v => typeof v === 'string' && /\p{L}{2,}/u.test(v)),
      length: vals.reduce((s, v) => s + String(v).length, 0) / vals.length,
    });
  }
  const dates = stats.filter(s => s.date > 0.8);
  if (!('date' in cols) && dates.length) cols.date = dates[0].i;
  const texts = stats.filter(s => s.text > 0.6 && s.date < 0.5).sort((a, b) => b.distinct * b.length - a.distinct * a.length);
  if (!('description' in cols) && texts[0]) cols.description = texts[0].i;
  if (!('details' in cols) && texts[1] && texts[1].i !== cols.description) cols.details = texts[1].i;
  if (['debit', 'credit', 'amount', 'charged'].some(r => r in cols)) return;
  const money = stats.filter(s => s.number > 0.8 && s.date < 0.5 && (s.cents > 0.05 || s.length < 9));
  const full = money.filter(s => s.fill > 0.9), partial = money.filter(s => s.fill <= 0.9);
  if (partial.length >= 2) { cols.debit = partial[0].i; cols.credit = partial[1].i; if (full.length) cols.balance ??= full.at(-1).i; }
  else if (full.length >= 2) { cols.amount = full[0].i; cols.balance ??= full.at(-1).i; }
  else if (money.length) cols.amount = money[0].i;
}

/* ---------- card statements ---------- */

const CHARGED_ON = /(?:מועד|תאריך|יום)\s+ה?חיוב|לחיוב\s+ב|חיוב\s+(?:ב|ל)(?=[\s\d:-])|charge date|billing date|statement date|payment due|due date|abrechnungsdatum|abrechnung vom|fecha de cargo/i;
const PERIOD = /(?:לתקופה|תקופת חיוב|לחודש|חודש ה?חיוב|billing month|statement month|statement period|period)\s*:?\s*([\p{L}]{3,}|\d{1,2})[\s./-]+(\d{4})(?!\d)/iu;
const CARD_NO = /(?:כרטיס|ויזה|מא?סטרק[א]?רד|ישראכרט|אמריקן אקספרס|דיינרס|card|visa|mastercard|amex|karte)[^\d]{0,40}?(?:[x*•\d]{4}[-\s]?){0,3}(\d{4})(?![\d./-])|(?:מסתיים|המסתיים|מסתיימת|ending|ends)\D{0,10}(\d{4})(?!\d)|[x*•]{2,}[-\s]?(\d{4})(?!\d)/iu;
const ABOUT_CARDS = /כרטיסי? ה?אשראי|לכרטיס|credit card|card statement|kreditkarte|carte de credit|tarjeta de credito/i;
const NOT_YET = /טרם נקלט|טרם חויב|טרם אושר|pending|not yet (?:posted|charged)|vorgemerkt/i;
const INSTALLMENT = /(?:תשלום|תשלומים|installments?|payment|rate)?\s*-?\s*(\d{1,3})\s*(?:מתוך|מ\s*-?|of|von|из)\s*-?\s*(\d{1,3})(?!\d)/iu;
const ACCOUNT_NO = /(?<!\p{L})(?:מספר חשבון|מס['׳]?\s*חשבון|חשבון(?:\s+מס['׳]?)?|account(?:\s+(?:no\.?|number|#))?|kontonummer|konto|iban)\s*:?\s*([A-Z]{2}\d{2}[\dA-Z ]{10,30}|\d[\d\s/-]{3,24}\d)/iu;
const TOTAL_ROW = /^(?:סהכ|סך הכל|סך חיוב|סך הכול|total for|total charge|total amount|grand total)/;
const addMonths = (t, n) => { const d = new Date(t), last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n + 1, 0)).getUTCDate(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, Math.min(d.getUTCDate(), last)); };

/** What the lines around a table say: which card, and when it is charged (a day, or only a month). */
export function statementInfo(rows) {
  const info = {};
  for (const [r, row] of rows.entries()) row.forEach((cell, i) => {
    const text = clean(cell);
    if (!/\p{L}/u.test(text)) return;
    const no = CARD_NO.exec(text);
    if (no) { info.card = no[1] || no[2] || no[3]; info.cardText = text; }
    const label = CHARGED_ON.exec(text);
    if (label) {
      const near = [/\d{1,4}[./-]\d{1,2}[./-]\d{2,4}/.exec(text.slice(label.index))?.[0], ...row.slice(i + 1).filter(c => c !== '').slice(0, 2), rows[r + 1]?.[i]];
      const t = near.map(c => (c === undefined || c === '' ? null : parseDate(c))).find(x => x !== null);
      if (t) info.charge = { from: t, to: t };
    }
    const month = !info.charge && PERIOD.exec(text), m = month && (/^\d/.test(month[1]) ? +month[1] : monthFrom(month[1]));
    if (m >= 1 && m <= 12) info.charge = { from: Date.UTC(+month[2], m - 1, 1), to: Date.UTC(+month[2], m, 0) };
  });
  return info;
}

/** The account number printed above the table, if any: two files of different accounts are never the same file. */
export function accountOf(rows) {
  for (const cell of rows.flat()) { const m = ACCOUNT_NO.exec(clean(cell)); if (m) return m[1].replace(/[^\dA-Z]/gi, '').toUpperCase(); }
  // "חשבון:" as a heading of its own, with the number in the line below.
  for (const [r, row] of rows.entries()) for (const [i, cell] of row.entries()) {
    const m = /^(?:חשבונ|מספר חשבונ|account)$/.test(norm(cell)) && /\d[\d\s/-]{4,24}\d/.exec(clean(rows[r + 1]?.[i]));
    if (m) return m[0].replace(/\D/g, '');
  }
  return null;
}

/** One sheet may hold several tables (local, abroad, other card), each with its own columns. */
function tablesIn(rows, { header, cols }) {
  if (header < 0) return [{ at: -1, cols }];
  const same = norm(rows[header].join(' ')), out = [];
  rows.forEach((row, at) => {
    if (at === header || (scoreHeaderRow(row) > 5 && norm(row.join(' ')) === same)) return out.push({ at, cols });
    if (scoreHeaderRow(row) <= 5) return;
    const own = columnsOf(row);
    own.date ??= own.valueDate ?? own.chargeDate;
    if (own.date !== undefined && complete(own) && ('description' in own || 'details' in own)) out.push({ at, cols: own });
  });
  return out;
}

/** Turn rows into raw transactions using a layout. amount is signed: negative = money out. */
export function extract(sheet, layout, file) {
  const { rows, is1904 } = sheet, tables = tablesIn(rows, layout), has = role => tables.some(q => role in q.cols);
  tables.forEach((q, i) => { q.end = tables[i + 1]?.at ?? rows.length; q.body = rows.slice(q.at + 1, q.end); });
  const col = role => tables.flatMap(q => (role in q.cols ? q.body.map(r => r[q.cols[role]] ?? '') : []));
  const order = dateOrder(col('date'));
  const moneyRoles = ['debit', 'credit', 'charged', 'amount', 'balance'].filter(has);
  const mark = decimalMark(moneyRoles.flatMap(col));
  const hasBalance = has('balance'), positiveDebits = col('debit').some(v => parseAmount(v, mark) > 0);
  // The price in the shop's currency says nothing about the currency of the statement.
  const around = rows.slice(0, tables[0].at + 1).flat(), priced = moneyRoles.filter(r => r !== 'amount' || !has('charged'));
  const currency = namedCurrency(rows.slice(0, tables[0].at + 1)) ?? findCurrency([...around, ...priced.flatMap(r => col(r).slice(0, 50)), ...(has('charged') ? tables.flatMap(q => rows[q.at - 1] || []) : rows.slice(0, 40).flat())]);

  const out = [], skipped = [], totals = [];
  let lastDate = null, read = 0, known = {};
  for (const { at, cols, body } of tables) {
    const num = (row, role) => (role in cols ? parseAmount(row[cols[role]], mark) : null);
    const str = (row, role) => (role in cols ? clean(row[cols[role]]) : '');
    const before = rows.slice(read, Math.max(0, at)), mine = [];
    // A bank file may list the account's deposits in a table of their own, under their own title and balance.
    const deposits = hasBalance && /פי?קדונות|^deposits$/.test(norm(before.findLast(r => r.some(c => clean(c) !== ''))?.join(' ') ?? ''));
    const info = { ...known, ...statementInfo(before) };
    const pending = NOT_YET.test([sheet.name, ...before.slice(-6).flat()].join(' '));
    let total = null;
    body.forEach((row, k) => {
      if (!row.some(c => clean(c) !== '')) return;
      const debit = num(row, 'debit'), credit = num(row, 'credit'), charged = num(row, 'charged');
      let amount = null, split = false;
      if (debit || credit) { amount = Math.abs(credit || 0) * Math.sign(credit || 1) - Math.abs(debit || 0); split = true; if (debit < 0 && !credit && 'credit' in cols && positiveDebits) amount = -debit; }
      else amount = charged ?? num(row, 'amount');
      let t = parseDate(row[cols.date], { order, is1904 });
      const text = [str(row, 'description'), str(row, 'details')].filter(Boolean).join(' ');
      if (row.some(c => typeof c === 'string' && TOTAL_ROW.test(norm(c)))) { if (amount && t === null) total = (total ?? 0) + amount; return; }
      // Merged date cells: later rows of the same day leave the date blank.
      if (t === null && lastDate !== null && clean(row[cols.date]) === '' && amount && num(row, 'balance') !== null && text) t = lastDate;
      if (t !== null && charged === 0) return; // listed, but nothing was charged
      const paidIn = charged && typeof row[cols.charged] === 'string' ? findCurrency([row[cols.charged]]) : null;
      const other = paidIn && currency && paidIn !== currency;
      if (t === null || !amount || other) {
        if (t !== null || (amount && text)) skipped.push({ row: at + k + 2, cells: row.map(clean).filter(Boolean).slice(0, 5), ...(other ? { currency: paidIn } : {}) });
        else { const more = statementInfo([row]); if (more.card) Object.assign(info, more); } // "Card 1234" between two blocks
        return;
      }
      lastDate = t; read = at + k + 2;
      const x = {
        t, amount, split, balance: num(row, 'balance'), file,
        desc: str(row, 'description'), details: str(row, 'details'), memo: str(row, 'memo'),
        bankCategory: str(row, 'bankCategory'), type: str(row, 'type'), ref: str(row, 'ref'),
      };
      const own = 'chargeDate' in cols && cols.chargeDate !== cols.date ? parseDate(row[cols.chargeDate], { order, is1904 }) : null;
      x.charge = own ? { from: own, to: own } : info.charge;
      x.card = /(\d{4})\D*$/.exec(str(row, 'card'))?.[1] ?? info.card; x.cardText = info.cardText;
      if (pending) x.pending = true;
      if (deposits) x.place = 'deposit';
      mine.push(x);
    });
    // Some banks write the charge date under the table.
    if (!info.charge || !info.card) { const after = statementInfo(rows.slice(read, at + 1 + body.length)); for (const x of mine) { x.charge ??= after.charge; x.card ??= after.card; x.cardText ??= after.cardText; } info.charge ??= after.charge; info.card ??= after.card; }
    known = info;
    if (total !== null) totals.push({ said: Math.abs(total), got: Math.abs(mine.reduce((s, x) => s + x.amount, 0)) });
    out.push(...mine);
  }

  const signs = applySigns(out, { ...layout, cols: has('charged') ? { charged: 0 } : layout.cols }, hasBalance);
  const kind = layout.kind || (hasBalance ? 'bank' : has('charged') || has('card') || rows.slice(0, 60).flat().some(c => typeof c === 'string' && /^שם בית ה?עסק$|^merchant/i.test(clean(c))) ? 'card'
    : has('debit') && has('credit') ? 'bank' : around.some(c => typeof c === 'string' && ABOUT_CARDS.test(c)) ? 'card' : 'unknown');
  return { tx: out, skipped, totals, kind, check: checkEach(out), signs, hasBalance, currency, account: accountOf(rows.slice(0, Math.max(0, tables[0].at))) };
}

/**
 * Instalments are listed every month under the day of purchase. Each one counts in the month it was
 * paid for, so a 12-payment fridge is twelve payments and not one spike.
 */
export function placeInstallments(list) {
  const part = x => INSTALLMENT.exec([x.details, x.memo, x.type].join(' '));
  const regular = list.filter(x => !part(x)).map(x => x.t), newest = regular.length ? Math.max(...regular) : null;
  for (const x of list) {
    const m = part(x), start = x.charge ? addMonths(x.charge.from, -1) : null;
    if (!m && !(start && x.t < start - 35 * 864e5)) continue;
    x.bought = x.t;
    if (m) { x.part = `${+m[1]}/${+m[2]}`; x.t = addMonths(x.t, +m[1] - 1); }
    if (start) { let n = 1; while (x.t < start && n < 120) x.t = addMonths(x.bought, n++); }
    const limit = x.charge ? Math.max(newest ?? 0, start) : Infinity;
    if (x.t > limit && limit >= x.bought) x.t = limit;
  }
}

/** One signed column is ambiguous: card statements list charges as positive numbers. */
function applySigns(tx, layout, hasBalance) {
  const single = tx.filter(x => !x.split);
  let flip = layout.signs === 'flip';
  if (layout.signs === 'auto' && single.length) {
    const neg = single.filter(x => x.amount < 0).length;
    const asIs = hasBalance ? reconcile(tx) : null;
    if (asIs && asIs.total) {
      const flipped = reconcile(tx.map(x => ({ ...x, amount: -x.amount })));
      flip = flipped.ok > asIs.ok;
    } else flip = 'charged' in layout.cols || neg / single.length < 0.3;
  }
  if (flip) for (const x of single) x.amount = -x.amount;
  return flip ? 'flip' : 'keep';
}

/** Does each running balance follow from the one before it? Tries both row orders. */
export function reconcile(tx) {
  const rows = tx.filter(x => x.balance !== null);
  let newestFirst = 0, oldestFirst = 0;
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    if (Math.abs(a.balance - b.balance - a.amount) < 0.015) newestFirst++;
    if (Math.abs(b.balance - a.balance - b.amount) < 0.015) oldestFirst++;
  }
  return { ok: Math.max(newestFirst, oldestFirst), total: Math.max(0, rows.length - 1), newestFirst: newestFirst >= oldestFirst };
}

/** Each table has a balance of its own. */
function checkEach(tx) {
  const parts = [tx.filter(x => x.place !== 'deposit'), tx.filter(x => x.place === 'deposit')].map(reconcile);
  return { ok: parts[0].ok + parts[1].ok, total: parts[0].total + parts[1].total, newestFirst: parts[0].newestFirst };
}

/** Same export uploaded twice, or overlapping periods: keep each real transaction once. */
export function mergeFiles(lists) {
  const seen = new Map(), out = [];
  let duplicates = 0;
  for (const list of lists) {
    const here = new Map();
    for (const x of list) {
      const key = [x.bought ?? x.t, x.amount, x.ref, norm(x.desc), x.balance ?? '', x.currency ?? '', x.place ?? '', ...(x.isCard ? [x.card ?? '', x.charge?.from ?? '', x.part ?? '', norm(x.details)] : [])].join('|');
      const n = (here.get(key) || 0) + 1;
      here.set(key, n);
      if (n <= (seen.get(key) || 0)) duplicates++;
      else out.push(x);
    }
    for (const [k, n] of here) seen.set(k, Math.max(n, seen.get(k) || 0));
  }
  return { tx: out, duplicates };
}
