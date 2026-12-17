// Old binary .xls (Excel 97-2003) -> [{name, rows}]. Values only: no formulas, no macros, no formatting.

/** The "Workbook" stream out of the OLE container, or null when there is none. */
function workbookStream(buffer) {
  const v = new DataView(buffer), u8 = new Uint8Array(buffer), END = 0xfffffffa;
  const size = 1 << v.getUint16(30, true), mini = 1 << v.getUint16(32, true), per = size / 4;
  const at = s => (s + 1) * size;
  const u32 = p => (p + 4 <= u8.length ? v.getUint32(p, true) : 0xffffffff);
  const difat = [];
  for (let i = 0; i < 109; i++) difat.push(u32(76 + i * 4));
  for (let s = u32(68), n = 0; s < END && n < 2000; n++) { for (let i = 0; i < per - 1; i++) difat.push(u32(at(s) + i * 4)); s = u32(at(s) + size - 4); }
  const fat = difat.filter(s => s < END);
  const next = s => { const f = fat[Math.floor(s / per)]; return f === undefined ? 0xffffffff : u32(at(f) + (s % per) * 4); };
  const chain = start => { const out = []; for (let s = start; s < END && out.length * size <= u8.length; s = next(s)) out.push(s); return out; };
  const join = (parts, length) => { const out = new Uint8Array(length); let p = 0; for (const a of parts) { if (p >= length) break; out.set(a.subarray(0, length - p), p); p += a.length; } return out; };
  const read = start => { const c = chain(start); return join(c.map(s => u8.subarray(at(s), at(s) + size)), c.length * size); };

  const dir = read(u32(48)), dv = new DataView(dir.buffer), entries = [];
  for (let p = 0; p + 128 <= dir.length; p += 128) {
    const len = dv.getUint16(p + 64, true);
    if (len > 2) entries.push({ name: new TextDecoder('utf-16le').decode(dir.subarray(p, p + len - 2)), type: dir[p + 66], start: dv.getUint32(p + 116, true), size: dv.getUint32(p + 120, true) });
  }
  const book = entries.find(e => e.type === 2 && e.name === 'Workbook');
  if (!book) return null;
  if (book.size >= u32(56)) return read(book.start).slice(0, book.size);
  const root = read(entries.find(e => e.type === 5).start), mf = read(u32(60)), mv = new DataView(mf.buffer), parts = [];
  for (let s = book.start; s < END && parts.length * mini <= book.size && s * 4 + 4 <= mf.length; s = mv.getUint32(s * 4, true)) parts.push(root.subarray(s * mini, (s + 1) * mini));
  return join(parts, book.size);
}

/** Shared strings may be cut anywhere by a CONTINUE record; a cut inside the letters repeats the width flag. */
class Pieces {
  constructor(list) { this.list = list; this.i = 0; this.p = 0; }
  room() { while (this.i < this.list.length && this.p >= this.list[this.i].length) { this.i++; this.p = 0; } return this.i < this.list.length ? this.list[this.i].length - this.p : 0; }
  u8() { return this.room() ? this.list[this.i][this.p++] : 0; }
  u16() { return this.u8() | (this.u8() << 8); }
  u32() { return (this.u16() | (this.u16() << 16)) >>> 0; }
  skip(n) { while (n > 0) { const k = Math.min(n, this.room()); if (!k) return; this.p += k; n -= k; } }
  string() {
    let left = this.u16();
    const flags = this.u8(), runs = flags & 8 ? this.u16() : 0, ext = flags & 4 ? this.u32() : 0;
    let wide = flags & 1, out = '';
    while (left > 0) {
      if (this.p >= (this.list[this.i]?.length ?? 0)) { if (!this.room()) break; wide = this.u8() & 1; }
      const n = Math.min(left, Math.floor((this.list[this.i].length - this.p) / (wide ? 2 : 1)));
      if (!n) break;
      out += letters(this.list[this.i].subarray(this.p, this.p + n * (wide ? 2 : 1)), wide);
      this.p += n * (wide ? 2 : 1); left -= n;
    }
    this.skip(runs * 4 + ext);
    return out;
  }
}
const letters = (b, wide) => (wide ? new TextDecoder('utf-16le').decode(b) : Array.from(b, c => String.fromCharCode(c)).join(''));
const rk = n => { const x = n & 2 ? n >> 2 : new Float64Array(new Uint32Array([0, n & 0xfffffffc]).buffer)[0]; return n & 1 ? x / 100 : x; };

export function readXls(buffer, fail) {
  const book = workbookStream(buffer);
  if (!book) throw fail('This .xls file is from a very old Excel or is password-protected. Save it as .xlsx and add that.');
  const v = new DataView(book.buffer, book.byteOffset, book.length), sheets = [];
  const records = function* (p) {
    while (p + 4 <= book.length) { const id = v.getUint16(p, true), len = v.getUint16(p + 2, true); yield { id, p: p + 4, len, data: book.subarray(p + 4, p + 4 + len) }; p += 4 + len; }
  };
  let is1904 = false, strings = [], table = null;
  for (const r of records(0)) {
    if (r.id === 0x2f) throw fail('This workbook is password-protected. Save it without a password and add it again.');
    if (r.id === 0x3c && table) { table.push(r.data); continue; }
    if (table) { const s = new Pieces(table); s.skip(4); strings = Array.from({ length: Math.min(s.u32(), 2e6) }, () => s.string()); table = null; }
    if (r.id === 0x809 && r.p === 4 && v.getUint16(r.p, true) !== 0x600) throw fail('This .xls file is from a very old Excel. Save it as .xlsx and add that.');
    if (r.id === 0x22) is1904 = v.getUint16(r.p, true) === 1;
    if (r.id === 0x85) sheets.push({ at: v.getUint32(r.p, true), kind: r.data[5], name: letters(r.data.subarray(8), r.data[7] & 1) });
    if (r.id === 0xfc) table = [r.data];
    if (r.id === 0x0a) break;
  }
  return sheets.filter(s => s.kind === 0).map(s => {
    const rows = [], put = (y, x, value) => { if (x < 500) (rows[y] ||= [])[x] = value; };
    let depth = 0, formula = null;
    for (const r of records(s.at)) {
      if (r.id === 0x809) depth++;
      if (r.id === 0x0a && --depth <= 0) break;
      if (depth !== 1 || r.len < 6) { if (r.id !== 0x207) continue; }
      const u16 = o => v.getUint16(r.p + o, true), y = r.len >= 4 ? u16(0) : 0, x = r.len >= 4 ? u16(2) : 0;
      if (r.id === 0xfd) put(y, x, strings[v.getUint32(r.p + 6, true)] ?? '');
      else if (r.id === 0x203) put(y, x, v.getFloat64(r.p + 6, true));
      else if (r.id === 0x27e) put(y, x, rk(v.getInt32(r.p + 6, true)));
      else if (r.id === 0xbd) for (let i = 0; i < (r.len - 6) / 6; i++) put(y, x + i, rk(v.getInt32(r.p + 6 + i * 6, true)));
      else if (r.id === 0x204) put(y, x, letters(r.data.subarray(9, 9 + u16(6) * (r.data[8] & 1 ? 2 : 1)), r.data[8] & 1));
      else if (r.id === 0x06) { if (u16(12) !== 0xffff) put(y, x, v.getFloat64(r.p + 6, true)); else if (r.data[6] === 0) formula = [y, x]; }
      else if (r.id === 0x207 && formula) { put(...formula, new Pieces([r.data]).string()); formula = null; }
    }
    const width = rows.reduce((m, r) => Math.max(m, r ? r.length : 0), 0);
    return { name: s.name, rows: Array.from(rows, r => Array.from({ length: r ? width : 0 }, (_, i) => r[i] ?? '')), is1904 };
  });
}
