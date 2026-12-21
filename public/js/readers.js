// File bytes -> [{name, rows: any[][]}]. Runs entirely in the browser, no dependencies.
import { clean } from './text.js';
import { scoreHeaderRow } from './table.js';
import { readXls } from './xls.js';

const MAX_UNPACKED = 150 * 1024 * 1024;
export class ReadError extends Error {}

export async function readWorkbook(name, buffer) {
  const b = new Uint8Array(buffer);
  if (!b.length) throw new ReadError('The file is empty.');
  if (b[0] === 0x50 && b[1] === 0x4b) return readXlsx(buffer);
  if (b[0] === 0xd0 && b[1] === 0xcf) return readXls(buffer, text => new ReadError(text));
  if (b[0] === 0x25 && b[1] === 0x50) throw new ReadError('Bank statements cannot be read from a PDF. Export the same period as Excel or CSV from your bank.');
  return readText(name, b);
}

/* ---------- xlsx ---------- */

async function unzip(buffer) {
  const v = new DataView(buffer), bytes = new Uint8Array(buffer);
  let end = -1;
  for (let i = buffer.byteLength - 22; i >= 0 && i > buffer.byteLength - 66000; i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new ReadError('The workbook looks damaged or cut off.');
  const files = new Map();
  let p = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const nameLen = v.getUint16(p + 28, true);
    const path = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    files.set(path.replace(/^\//, ''), { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) });
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  let total = 0;
  return {
    paths: [...files.keys()],
    async text(path) {
      const f = files.get(path);
      if (!f) return null;
      const start = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true);
      const raw = bytes.subarray(start, start + f.size);
      if (f.method === 0) return new TextDecoder().decode(raw);
      const reader = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      const dec = new TextDecoder();
      let out = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return out + dec.decode();
        if ((total += value.length) > MAX_UNPACKED) throw new ReadError('The workbook is too large to open safely.');
        out += dec.decode(value, { stream: true });
      }
    },
  };
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const unescapeXml = s => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
  const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
});
const plainTags = xml => xml.replace(/<(\/?)[\w.-]+:(?=[A-Za-z])/g, '<$1');
const attr = (s, n) => { const m = new RegExp(`(?:^|\\s)${n}="([^"]*)"`).exec(s); return m ? unescapeXml(m[1]) : null; };
const textOf = xml => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => unescapeXml(m[1])).join('');
const colIndex = ref => { let n = 0; for (const c of ref) { const k = c.charCodeAt(0); if (k < 65) break; n = n * 26 + k - 64; } return n - 1; };

async function readXlsx(buffer) {
  const zip = await unzip(buffer);
  const get = async p => plainTags((await zip.text(p)) || '');
  const wb = await get('xl/workbook.xml');
  if (!wb) throw new ReadError('This file is not an Excel workbook.');
  const rels = new Map([...(await get('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\s([^>]*)>/g)].map(m => [attr(m[1], 'Id'), attr(m[1], 'Target')]));
  const strings = [...(await get('xl/sharedStrings.xml')).matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>|<si\/>/g)].map(m => textOf(m[1] || ''));
  const is1904 = /<workbookPr[^>]*date1904="(1|true)"/.test(wb);
  const sheets = [];
  for (const m of wb.matchAll(/<sheet\s([^>]*)>/g)) {
    const target = rels.get(attr(m[1], 'r:id') ?? attr(m[1], 'id'));
    if (!target) continue;
    const xml = await get(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    if (xml) sheets.push({ name: attr(m[1], 'name'), rows: sheetRows(xml, strings), is1904 });
  }
  return sheets;
}

function sheetRows(xml, strings) {
  const rows = [];
  for (const r of xml.matchAll(/<row(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const row = [];
    let next = 0;
    for (const c of (r[2] || '').matchAll(/<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = c[1] || '', ref = attr(a, 'r'), type = attr(a, 't');
      const col = ref ? colIndex(ref) : next;
      next = col + 1;
      const body = c[2] || '';
      const raw = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value = '';
      if (type === 'inlineStr') value = textOf(body);
      else if (raw === undefined) value = '';
      else if (type === 's') value = strings[+raw] ?? '';
      else if (type === 'str' || type === 'd') value = unescapeXml(raw);
      else if (type === 'b' || type === 'e') value = '';
      else value = Number(raw);
      if (col < 500) row[col] = value;
    }
    rows.push(Array.from(row, v => v ?? ''));
  }
  return rows;
}

/* ---------- csv / tsv / html tables saved as .xls ---------- */

const LEGACY = ['windows-1255', 'windows-1252', 'windows-1251', 'windows-1256', 'windows-1250', 'windows-1253', 'windows-1254', 'shift_jis', 'gb18030', 'euc-kr', 'big5'];

function readText(name, bytes) {
  const tries = [];
  if (bytes[0] === 0xff && bytes[1] === 0xfe) tries.push('utf-16le');
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) tries.push('utf-16be');
  else {
    try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); tries.push('utf-8'); }
    catch { tries.push(...LEGACY); }
  }
  // With an unknown legacy encoding, keep the one whose header row makes sense.
  let best = null;
  for (const enc of tries) {
    let rows;
    try { rows = textRows(new TextDecoder(enc).decode(bytes)); } catch { continue; }
    const score = Math.max(0, ...rows.slice(0, 40).map(scoreHeaderRow));
    if (!best || score > best.score) best = { rows, score };
  }
  if (!best || !best.rows.length) throw new ReadError('No table was found in this file.');
  return [{ name, rows: best.rows }];
}

function textRows(text) {
  text = text.replace(/^\ufeff/, '');
  // "Excel XML": a workbook written as one XML file, often named .xls.
  if (/<(?:\w+:)?Workbook[\s>]/.test(text.slice(0, 3000)) && /<(?:\w+:)?Cell[\s>]/.test(text)) {
    return [...plainTags(text).matchAll(/<Row(?:\s[^>]*)?>([\s\S]*?)<\/Row>/g)].map(r => {
      const row = [];
      let next = 0;
      for (const c of r[1].matchAll(/<Cell(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/Cell>)/g)) {
        const at = +(attr(c[1] || '', 'ss:Index') || 0), d = /<Data(\s[^>]*)?>([\s\S]*?)<\/Data>/.exec(c[2] || '');
        next = at ? at - 1 : next;
        const value = d ? unescapeXml(d[2].replace(/<[^>]*>/g, '')) : '';
        if (next < 500) row[next] = /Type="Number"/.test(d?.[1]) ? Number(value) : clean(value);
        next += 1 + +(attr(c[1] || '', 'ss:MergeAcross') || 0);
      }
      return Array.from(row, x => x ?? '');
    });
  }
  if (/<t(able|r)[\s>]/i.test(text)) {
    return [...text.matchAll(/<tr[\s\S]*?(?=<tr[\s>]|<\/table|$)/gi)].map(r =>
      [...r[0].matchAll(/<t[dh]([^>]*)>([\s\S]*?)(?=<\/?t[dhr][\s>]|$)/gi)].flatMap(c => {
        const span = Math.min(50, +(/colspan="?(\d+)/i.exec(c[1])?.[1] || 1));
        return [clean(unescapeXml(c[2].replace(/<[^>]*>/g, ' '))), ...Array(span - 1).fill('')];
      }));
  }
  const head = text.split(/\r?\n/).slice(0, 40);
  const delim = [',', ';', '\t', '|'].map(d => {
    const counts = head.map(l => l.split(d).length - 1).filter(Boolean);
    const common = counts.sort((a, b) => counts.filter(x => x === b).length - counts.filter(x => x === a).length)[0] || 0;
    return { d, score: counts.filter(x => x === common).length * Math.min(common, 12) };
  }).sort((a, b) => b.score - a.score)[0].d;
  return parseCsv(text, delim);
}

export function parseCsv(text, delim) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
