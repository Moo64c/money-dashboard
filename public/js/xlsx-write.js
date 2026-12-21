// Writes an Excel workbook (.xlsx), in the browser. Text always goes in as text, so nothing in a statement can become a formula.
// A sheet: {name, tables: [{title, note, columns: [{name, type, currency, sum}], rows}]}, one table under the other.
// type: text, date (ms), int, num, money, pct. A cell may also be {v, type?, currency?, total?, link?, bold?}: total is
// [sheet, table, column], and makes the cell follow that column's total; link is the sheet a click goes to.

const encoder = new TextEncoder();
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const deflate = async b => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());

/** files: [[path, text]] -> the bytes of a zip. */
async function zip(files) {
  const parts = [], index = [];
  let at = 0;
  for (const [path, text] of files) {
    const name = encoder.encode(path), raw = encoder.encode(text), data = await deflate(raw);
    const head = new DataView(new ArrayBuffer(30)), dir = new DataView(new ArrayBuffer(46));
    const common = (v, p) => { v.setUint16(p, 20, true); v.setUint16(p + 2, 0x800, true); v.setUint16(p + 4, 8, true); v.setUint16(p + 8, 0x21, true); v.setUint32(p + 10, crc32(raw), true); v.setUint32(p + 14, data.length, true); v.setUint32(p + 18, raw.length, true); v.setUint16(p + 22, name.length, true); };
    head.setUint32(0, 0x04034b50, true); common(head, 4);
    dir.setUint32(0, 0x02014b50, true); dir.setUint16(4, 20, true); common(dir, 6); dir.setUint32(42, at, true);
    parts.push(new Uint8Array(head.buffer), name, data); index.push(new Uint8Array(dir.buffer), name);
    at += 30 + name.length + data.length;
  }
  const size = index.reduce((n, p) => n + p.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, at, true);
  const all = [...parts, ...index, new Uint8Array(end.buffer)], out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let p = 0;
  for (const x of all) { out.set(x, p); p += x.length; }
  return out;
}

const xml = t => String(t).toWellFormed().replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const letter = n => { let s = ''; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
const quoted = name => `'${name.replace(/'/g, "''")}'`;

/** Names Excel accepts: no : \ / ? * [ ], 31 characters, each one once. */
export function sheetNames(names) {
  const used = new Set();
  return names.map(n => {
    const base = n.replace(/[\u0000-\u001f:\\/?*[\]]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^'+|'+$/g, '') || 'Sheet';
    let name = [...base].slice(0, 31).join('').slice(0, 31).trim(), k = 2;
    while (used.has(name.toLowerCase())) { const end = ` ${k++}`; name = base.slice(0, 31 - end.length).trim() + end; }
    used.add(name.toLowerCase());
    return name;
  });
}

const SYMBOL = { ILS: '₪', USD: '$', EUR: '€', GBP: '£' };
const formatOf = (type, currency) => {
  if (type === 'money') { const s = currency ? `"${SYMBOL[currency] ?? `${currency.replace(/[^A-Z]/g, '')} `}"` : ''; return `${s}#,##0.00;[Red]-${s}#,##0.00`; }
  return { date: 'd mmm yyyy', int: '#,##0', num: '#,##0.####', pct: '0.0%;[Red]-0.0%' }[type] ?? null;
};

/** Cell styles, made as they are needed. */
function styles() {
  const formats = [], kinds = [''], xfs = [];
  const of = (look, type, currency) => {
    const code = formatOf(type, currency), key = `${look}|${code}`;
    if (kinds.includes(key)) return kinds.indexOf(key);
    let id = 0;
    if (code) { if (!formats.includes(code)) formats.push(code); id = 164 + formats.indexOf(code); }
    const font = { head: 1, total: 1, bold: 1, title: 2, note: 3, link: 4 }[look] ?? 0, left = type === 'text' || type === 'date', right = look === 'head' && !left, plain = ['title', 'note'].includes(look);
    kinds.push(key);
    xfs.push(`<xf numFmtId="${id}" fontId="${font}" fillId="${look === 'head' ? 2 : 0}" borderId="${look === 'total' ? 1 : 0}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${plain || (look !== 'head' && !left) ? '/>' : ` applyAlignment="1"><alignment${look === 'head' ? ' wrapText="1" vertical="center"' : ''} horizontal="${right ? 'right' : 'left'}"${left ? ' indent="1"' : ''}/></xf>`}`);
    return kinds.length - 1;
  };
  const font = (size, more = '') => `<font>${more}<sz val="${size}"/><name val="Calibri"/><family val="2"/></font>`;
  const text = () => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${formats.length ? `<numFmts count="${formats.length}">${formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${xml(f)}"/>`).join('')}</numFmts>` : ''}`
    + `<fonts count="5">${font(11)}${font(11, '<b/>')}${font(14, '<b/>')}<font><sz val="10"/><color rgb="FF666666"/><name val="Calibri"/><family val="2"/></font><font><u/><sz val="11"/><color rgb="FF1F5FA8"/><name val="Calibri"/><family val="2"/></font></fonts>`
    + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF6"/><bgColor indexed="64"/></patternFill></fill></fills>'
    + '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top style="thin"><color rgb="FF888888"/></top><bottom/><diagonal/></border></borders>'
    + `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length + 1}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  return { of, text };
}

const isCell = c => c !== null && typeof c === 'object';
const summed = t => t.rows.length > 0 && t.columns.some(c => c.sum);
/** Where each table starts and ends on its sheet, as row numbers. */
function layout(tables) {
  let row = 1;
  return tables.map(t => {
    const title = t.title ? row++ : null, note = t.note ? row++ : null, head = row++, first = row;
    row += t.rows.length;
    const total = summed(t) ? row++ : null;
    row++; // an empty line before the next
    return { title, note, head, first, last: first + t.rows.length - 1, total };
  });
}

/** sheets -> the bytes of an .xlsx file. Throws nothing on odd values: what is not a number is left empty. */
export async function workbook(sheets) {
  const names = sheetNames(sheets.map(s => s.name)), places = sheets.map(s => layout(s.tables)), style = styles();
  const bodies = sheets.map((sheet, si) => {
    const rows = new Map(), widths = [], links = [], put = (r, c, text) => rows.set(r, [...(rows.get(r) ?? []), [c, text]]);
    const words = (r, c, look, text) => { if (text !== '' && text !== null && text !== undefined) put(r, c, `<c r="${letter(c)}${r}" s="${style.of(look, 'text')}" t="inlineStr"><is><t xml:space="preserve">${xml([...String(text)].slice(0, 32000).join(''))}</t></is></c>`); };
    const number = (r, c, look, type, currency, v, formula) => { if (!Number.isFinite(v)) return; const n = type === 'date' ? v / 864e5 + 25569 : Number(v.toFixed(8)); put(r, c, `<c r="${letter(c)}${r}" s="${style.of(look, type, currency)}">${formula ? `<f>${xml(formula)}</f>` : ''}<v>${n}</v></c>`); };
    const wide = (c, n) => { widths[c] = Math.max(widths[c] ?? 9, Math.min(48, n)); };
    sheet.tables.forEach((t, ti) => {
      const at = places[si][ti];
      if (at.title) words(at.title, 0, 'title', t.title);
      if (at.note) words(at.note, 0, 'note', t.note);
      t.columns.forEach((c, k) => { put(at.head, k, `<c r="${letter(k)}${at.head}" s="${style.of('head', c.type)}" t="inlineStr"><is><t xml:space="preserve">${xml(c.name)}</t></is></c>`); wide(k, Math.min(22, c.name.length + 3)); });
      t.rows.forEach((cells, i) => cells.forEach((cell, k) => {
        const c = t.columns[k], own = isCell(cell) ? cell : { v: cell }, type = own.type ?? c.type, currency = own.currency ?? c.currency, r = at.first + i;
        if (type === 'text') { words(r, k, own.link ? 'link' : own.bold ? 'bold' : '', own.v); wide(k, [...String(own.v ?? '')].length + 2); } else {
          let formula = null;
          if (own.total) { const [s, table, column] = own.total, p = places[s]?.[table]; if (p?.total) formula = `${quoted(names[s])}!$${letter(column)}$${p.total}`; }
          number(r, k, own.bold ? 'bold' : '', type, currency, own.v, formula); wide(k, type === 'date' ? 13 : Math.abs(own.v) >= 1e6 ? 17 : 14);
        }
        if (own.link !== undefined) links.push(`<hyperlink ref="${letter(k)}${r}" location="${xml(quoted(names[own.link]))}!A1" display="${xml(own.v)}"/>`);
      }));
      if (at.total) { words(at.total, 0, 'total', t.columns[0].sum ? '' : 'Total'); t.columns.forEach((c, k) => { if (c.sum) number(at.total, k, 'total', c.type, c.currency, t.rows.reduce((n, r) => n + (Number(isCell(r[k]) ? r[k].v : r[k]) || 0), 0), `SUM(${letter(k)}${at.first}:${letter(k)}${at.last})`); }); }
    });
    const only = sheet.tables.length === 1 && places[si][0], t = sheet.tables[0];
    const pane = only ? `<pane ySplit="${only.head}" topLeftCell="A${only.head + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/>` : '';
    const filter = only && t.rows.length > 1 ? `<autoFilter ref="A${only.head}:${letter(t.columns.length - 1)}${only.last}"/>` : '';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0"${si ? '' : ' tabSelected="1"'}>${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>`
      + `<cols>${Array.from(widths, (w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w ?? 9}" customWidth="1"/>`).join('')}</cols><sheetData>${[...rows].sort((a, b) => a[0] - b[0]).map(([r, cells]) => `<row r="${r}">${cells.sort((a, b) => a[0] - b[0]).map(c => c[1]).join('')}</row>`).join('')}</sheetData>${filter}${links.length ? `<hyperlinks>${links.join('')}</hyperlinks>` : ''}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup orientation="landscape" fitToHeight="0"/></worksheet>`;
  });
  const NS = 'http://schemas.openxmlformats.org', types = 'application/vnd.openxmlformats-officedocument.spreadsheetml', head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', rel = `${NS}/officeDocument/2006/relationships`;
  const filters = sheets.map((s, i) => (bodies[i].includes('<autoFilter') ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${xml(quoted(names[i]))}!$A$${places[i][0].head}:$${letter(s.tables[0].columns.length - 1)}$${places[i][0].last}</definedName>` : '')).join('');
  return zip([
    ['[Content_Types].xml', `${head}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${types}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${types}.styles+xml"/>${bodies.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${types}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${head}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${head}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${rel}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${filters ? `<definedNames>${filters}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${head}<Relationships xmlns="${NS}/package/2006/relationships">${bodies.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${bodies.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', style.text()],
    ...bodies.map((b, i) => [`xl/worksheets/sheet${i + 1}.xml`, b]),
  ]);
}
