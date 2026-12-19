/**
 * Formula-injection-safe CSV and multi-sheet OpenXML (.xlsx) exporter for EDI parse results.
 * 100% isomorphic (Browser, Worker, Node 22+). No external dependencies.
 */

import {
  HEADERS_COLUMNS,
  LINE_ITEMS_COLUMNS,
  PARTIES_COLUMNS,
  TOTALS_COLUMNS,
  RAW_UNMAPPED_COLUMNS,
  resolveExportColumns
} from './presets.mjs';

export {
  HEADERS_COLUMNS,
  LINE_ITEMS_COLUMNS,
  PARTIES_COLUMNS,
  TOTALS_COLUMNS,
  RAW_UNMAPPED_COLUMNS
};

const FORMULA_PREFIX_RE = /^[=+\-@\t\r\n\uFF1D\uFF0B\uFF0D\uFF20]/;
const SAFE_SIGNED_NUMBER_RE = /^[-]?\d+(?:[.,]\d+)?$/;

export function neutralizeFormulaInjection(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (!str) return '';
  const trimmedLeft = str.replace(/^[\s\u0000-\u001F\uFEFF]+/, '');
  if (FORMULA_PREFIX_RE.test(str) || FORMULA_PREFIX_RE.test(trimmedLeft)) {
    return `'${str}`;
  }
  return str;
}

function escapeCsvCell(raw, isNumeric = false, delimiter = ',') {
  if (raw === null || raw === undefined) return '';
  const rawStr = String(raw);
  let str;
  if (isNumeric && SAFE_SIGNED_NUMBER_RE.test(rawStr)) {
    str = rawStr;
  } else {
    str = neutralizeFormulaInjection(rawStr);
  }
  if (str.includes('"') || str.includes(delimiter) || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toSafeCsv(columns, rows, { delimiter = ',', includeDisclaimerComment = false, disclaimer = '' } = {}) {
  const lines = [];
  lines.push(columns.map((c) => escapeCsvCell(c.header, false, delimiter)).join(delimiter));
  for (const row of rows) {
    lines.push(columns.map((c) => escapeCsvCell(row[c.key], Boolean(c.numeric), delimiter)).join(delimiter));
  }
  if (includeDisclaimerComment && disclaimer) {
    lines.push(escapeCsvCell(`Note: ${disclaimer}`, false, delimiter));
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function escapeXml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ' ');
}

function colIndexToLetters(index) {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function normalizeForSheetName(name, usedNames) {
  let clean = String(name || 'Sheet')
    .replace(/[\[\]\*\/\\\?\:]/g, ' ')
    .trim()
    .slice(0, 31);
  if (!clean) clean = 'Sheet';
  let candidate = clean;
  let n = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = ` ${n}`;
    candidate = `${clean.slice(0, 31 - suffix.length)}${suffix}`;
    n++;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

// Minimal ZIP (store/deflate) for XLSX
const utf8Encoder = new TextEncoder();

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Bytes(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function concatBytes(chunks) {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out;
}

async function deflateRawBytes(inputBytes) {
  if (typeof CompressionStream === 'undefined') return null;
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  const writePromise = writer.write(inputBytes).then(() => writer.close());
  const reader = cs.readable.getReader();
  const chunks = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  await writePromise;
  return concatBytes(chunks);
}

export async function createZipBytes(entries, { compress = true } = {}) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBytes = utf8Encoder.encode(String(entry.name));
    const dataBytes = entry.data instanceof Uint8Array ? entry.data : utf8Encoder.encode(String(entry.data ?? ''));
    const crc = crc32Bytes(dataBytes);
    let payload = dataBytes;
    let method = 0;
    if (compress && dataBytes.byteLength >= 64) {
      const compressed = await deflateRawBytes(dataBytes);
      if (compressed && compressed.byteLength < dataBytes.byteLength) {
        payload = compressed;
        method = 8;
      }
    }

    const localHeader = new Uint8Array(30 + nameBytes.byteLength);
    const ldv = new DataView(localHeader.buffer);
    ldv.setUint32(0, 0x04034b50, true);
    ldv.setUint16(4, 20, true);
    ldv.setUint16(6, 0x0800, true);
    ldv.setUint16(8, method, true);
    ldv.setUint16(10, 0, true);
    ldv.setUint16(12, 0x5821, true);
    ldv.setUint32(14, crc, true);
    ldv.setUint32(18, payload.byteLength, true);
    ldv.setUint32(22, dataBytes.byteLength, true);
    ldv.setUint16(26, nameBytes.byteLength, true);
    ldv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.byteLength);
    const cdv = new DataView(centralHeader.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(8, 0x0800, true);
    cdv.setUint16(10, method, true);
    cdv.setUint16(12, 0, true);
    cdv.setUint16(14, 0x5821, true);
    cdv.setUint32(16, crc, true);
    cdv.setUint32(20, payload.byteLength, true);
    cdv.setUint32(24, dataBytes.byteLength, true);
    cdv.setUint16(28, nameBytes.byteLength, true);
    cdv.setUint16(30, 0, true);
    cdv.setUint16(32, 0, true);
    cdv.setUint16(34, 0, true);
    cdv.setUint16(36, 0, true);
    cdv.setUint32(38, 0, true);
    cdv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, payload);
    centralParts.push(centralHeader);
    offset += localHeader.byteLength + payload.byteLength;
  }

  const centralBytes = concatBytes(centralParts);
  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(4, 0, true);
  edv.setUint16(6, 0, true);
  edv.setUint16(8, entries.length, true);
  edv.setUint16(10, entries.length, true);
  edv.setUint32(12, centralBytes.byteLength, true);
  edv.setUint32(16, offset, true);
  edv.setUint16(20, 0, true);
  return concatBytes([...localParts, centralBytes, eocd]);
}

function buildWorksheetXml(columns, rows) {
  const colDefs = columns.map((col, idx) => {
    const width = Math.max(8, Math.min(60, Number(col.width) || 14));
    return `<col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`;
  }).join('');

  const headerCells = columns.map((col, idx) => {
    const ref = `${colIndexToLetters(idx)}1`;
    const safeHeader = neutralizeFormulaInjection(String(col.header ?? ''));
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(safeHeader)}</t></is></c>`;
  }).join('');

  const rowXml = [ `<row r="1">${headerCells}</row>` ];
  rows.forEach((row, rowIdx) => {
    const r = rowIdx + 2;
    const cells = [];
    columns.forEach((col, colIdx) => {
      const raw = row[col.key];
      if (raw === null || raw === undefined || raw === '') return;
      const ref = `${colIndexToLetters(colIdx)}${r}`;
      if (col.numeric && typeof raw === 'string' && SAFE_SIGNED_NUMBER_RE.test(raw)) {
        const canonicalNumber = raw.replace(',', '.');
        cells.push(`<c r="${ref}"><v>${escapeXml(canonicalNumber)}</v></c>`);
        return;
      }
      if (col.numeric && typeof raw === 'number' && Number.isFinite(raw)) {
        cells.push(`<c r="${ref}"><v>${String(raw)}</v></c>`);
        return;
      }
      const safeText = neutralizeFormulaInjection(String(raw));
      cells.push(`<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(safeText)}</t></is></c>`);
    });
    rowXml.push(`<row r="${r}">${cells.join('')}</row>`);
  });

  const lastCol = colIndexToLetters(Math.max(0, columns.length - 1));
  const lastRow = Math.max(1, rows.length + 1);
  const dimension = `A1:${lastCol}${lastRow}`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <dimension ref="${dimension}"/>
  <sheetViews>
    <sheetView workbookViewId="0" pane="bottomLeft" ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="15"/>
  <cols>${colDefs}</cols>
  <sheetData>${rowXml.join('')}</sheetData>
  <autoFilter ref="A1:${lastCol}${lastRow}"/>
</worksheet>`;
}

export async function buildWorkbookBytes(sheets) {
  const usedNames = new Set();
  const normalizedSheets = sheets.map((s) => ({
    name: normalizeForSheetName(s.name, usedNames),
    columns: s.columns,
    rows: s.rows || []
  }));

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  ${normalizedSheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n  ')}
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${normalizedSheets.map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('\n    ')}
  </sheets>
</workbook>`;

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${normalizedSheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('\n  ')}
  <Relationship Id="rId${normalizedSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>
  </fonts>
  <fills count="2">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>
</styleSheet>`;

  const entries = [
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rels },
    { name: 'xl/workbook.xml', data: workbook },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRels },
    { name: 'xl/styles.xml', data: styles }
  ];
  normalizedSheets.forEach((s, i) => {
    entries.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: buildWorksheetXml(s.columns, s.rows) });
  });

  return createZipBytes(entries, { compress: true });
}

// Base column definitions and partner presets are imported from ./presets.mjs

function formatMoneyFromDoc(doc, scaled) {
  if (scaled === null || scaled === undefined) return '';
  // use formatter from money module via local logic (same scale 6)
  const val = BigInt(scaled);
  const sign = val < 0n ? '-' : '';
  const abs = val < 0n ? -val : val;
  const factor = 1000000n;
  const whole = abs / factor;
  const frac = (abs % factor).toString().padStart(6, '0').replace(/0+$/, '').padEnd(2, '0');
  const sep = doc.decimalNotation === ',' ? ',' : '.';
  return `${sign}${whole.toString()}${sep}${frac}`;
}

export function buildExportModel(parseResults) {
  const headerRows = [];
  const lineRows = [];
  const partyRows = [];
  const totalRows = [];
  const rawRows = [];

  for (const result of parseResults) {
    const sourceFile = result.sourceFile || 'document.edi';
    for (const doc of result.documents || []) {
      const docId = doc.header?.documentId || doc.header?.messageReference || doc.header?.transactionControlNumber || '';
      headerRows.push({
        sourceFile,
        dialect: doc.dialect,
        messageType: doc.messageType,
        documentKind: doc.documentKind,
        documentId: docId,
        documentDate: doc.header?.documentDate || '',
        currency: doc.totals?.currency || doc.header?.currency || '',
        senderId: doc.senderId || '',
        receiverId: doc.receiverId || '',
        interchangeControlNumber: doc.interchangeControlNumber || '',
        lineCountActual: String(doc.totals?.lineCountActual ?? 0),
        lineCountDeclared: doc.totals?.lineCountDeclared == null ? '' : String(doc.totals.lineCountDeclared),
        monetaryTotalComputed: formatMoneyFromDoc(doc, doc.totals?.monetaryTotalComputed ?? 0n),
        monetaryTotalDeclared: doc.totals?.monetaryTotalDeclared == null ? '' : formatMoneyFromDoc(doc, doc.totals.monetaryTotalDeclared),
        segmentCountActual: String(doc.control?.segmentCountActual ?? 0),
        segmentCountDeclared: doc.control?.segmentCountDeclared == null ? '' : String(doc.control.segmentCountDeclared),
        unmappedSegmentCount: String(doc.unmappedSegments?.length ?? 0),
        validationIssueCount: String(doc.validationIssues?.length ?? 0)
      });

      for (const li of doc.lineItems || []) {
        lineRows.push({
          sourceFile,
          documentId: docId,
          messageType: doc.messageType,
          lineNo: li.lineNo || '',
          productId: li.productId || '',
          productIdQualifier: li.productIdQualifier || '',
          buyerProductId: li.buyerProductId || '',
          sellerProductId: li.sellerProductId || '',
          description: li.description || '',
          quantity: li.quantity || '',
          quantityUnit: li.quantityUnit || '',
          unitPrice: li.unitPrice || '',
          lineAmount: li.lineAmount || '',
          currency: li.currency || doc.totals?.currency || '',
          sourceSegment: String(li.sourceSegment || '')
        });
      }

      for (const p of doc.parties || []) {
        partyRows.push({
          sourceFile,
          documentId: docId,
          role: p.role || '',
          id: p.id || '',
          name: p.name || '',
          city: p.city || '',
          postalCode: p.postalCode || '',
          country: p.country || '',
          sourceSegment: p.sourceSegment == null ? '' : String(p.sourceSegment)
        });
      }

      totalRows.push({
        sourceFile,
        documentId: docId,
        messageType: doc.messageType,
        currency: doc.totals?.currency || '',
        lineCountActual: String(doc.totals?.lineCountActual ?? 0),
        lineCountDeclared: doc.totals?.lineCountDeclared == null ? '' : String(doc.totals.lineCountDeclared),
        monetaryTotalComputed: formatMoneyFromDoc(doc, doc.totals?.monetaryTotalComputed ?? 0n),
        monetaryTotalDeclared: doc.totals?.monetaryTotalDeclared == null ? '' : formatMoneyFromDoc(doc, doc.totals.monetaryTotalDeclared),
        taxTotalDeclared: doc.totals?.taxTotalDeclared == null ? '' : formatMoneyFromDoc(doc, doc.totals.taxTotalDeclared),
        segmentCountActual: String(doc.control?.segmentCountActual ?? 0),
        segmentCountDeclared: doc.control?.segmentCountDeclared == null ? '' : String(doc.control.segmentCountDeclared),
        validationIssues: (doc.validationIssues || []).map((v) => `${v.code}: ${v.message}`).join(' | ')
      });

      for (const u of doc.unmappedSegments || []) {
        rawRows.push({
          sourceFile,
          documentId: docId,
          sourceSegment: String(u.sourceSegment || ''),
          tag: u.tag || '',
          reason: u.reason || '',
          raw: u.raw || ''
        });
      }
    }
  }

  return { headerRows, lineRows, partyRows, totalRows, rawRows };
}

export async function buildXlsxFromParseResults(parseResults, options = {}) {
  const model = buildExportModel(parseResults);
  const cols = resolveExportColumns(options.preset);
  return buildWorkbookBytes([
    { name: 'Document Headers', columns: cols.headersColumns, rows: model.headerRows },
    { name: 'Line Items', columns: cols.lineItemsColumns, rows: model.lineRows },
    { name: 'Parties & Dates', columns: cols.partiesColumns, rows: model.partyRows },
    { name: 'Control Totals', columns: cols.totalsColumns, rows: model.totalRows },
    { name: 'Raw & Unmapped Segments', columns: cols.rawUnmappedColumns, rows: model.rawRows }
  ]);
}

export function documentsToCsv(parseResults, sheet = 'lines', options = {}) {
  const model = buildExportModel(parseResults);
  const cols = resolveExportColumns(options.preset);
  if (sheet === 'headers') return toSafeCsv(cols.headersColumns, model.headerRows);
  if (sheet === 'parties') return toSafeCsv(cols.partiesColumns, model.partyRows);
  if (sheet === 'totals') return toSafeCsv(cols.totalsColumns, model.totalRows);
  if (sheet === 'raw') return toSafeCsv(cols.rawUnmappedColumns, model.rawRows);
  return toSafeCsv(cols.lineItemsColumns, model.lineRows);
}

export function documentsToJson(parseResults, options = {}) {
  const model = buildExportModel(parseResults);
  const cols = resolveExportColumns(options.preset);
  return `${JSON.stringify({
    schemaVersion: '1.0',
    generatedBy: 'auto-edi-studio',
    presetId: cols.presetId,
    headers: model.headerRows,
    lineItems: model.lineRows,
    parties: model.partyRows,
    controlTotals: model.totalRows,
    rawAndUnmappedSegments: model.rawRows
  }, null, 2)}\n`;
}
