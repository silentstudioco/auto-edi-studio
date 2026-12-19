/**
 * Partner Column Mapping Presets for B2B retail and ERP spreadsheet exports.
 * 100% local, zero-dependency, prototype-pollution-safe, and traceability-preserving
 * (Source Segment # is always retained on normalized Line Items).
 */

export const HEADERS_COLUMNS = Object.freeze([
  { key: 'sourceFile', header: 'Source File', width: 24 },
  { key: 'dialect', header: 'Dialect', width: 10 },
  { key: 'messageType', header: 'Message Type', width: 14 },
  { key: 'documentKind', header: 'Document Kind', width: 20 },
  { key: 'documentId', header: 'Document ID', width: 20 },
  { key: 'documentDate', header: 'Document Date', width: 14 },
  { key: 'currency', header: 'Currency', width: 10 },
  { key: 'senderId', header: 'Sender ID', width: 18 },
  { key: 'receiverId', header: 'Receiver ID', width: 18 },
  { key: 'interchangeControlNumber', header: 'Interchange Control #', width: 20 },
  { key: 'lineCountActual', header: 'Line Count', numeric: true, width: 10 },
  { key: 'lineCountDeclared', header: 'Declared Line Count', numeric: true, width: 16 },
  { key: 'monetaryTotalComputed', header: 'Computed Total', numeric: true, width: 16 },
  { key: 'monetaryTotalDeclared', header: 'Declared Total', numeric: true, width: 16 },
  { key: 'segmentCountActual', header: 'Segment Count', numeric: true, width: 12 },
  { key: 'segmentCountDeclared', header: 'Declared Segment Count', numeric: true, width: 18 },
  { key: 'unmappedSegmentCount', header: 'Unmapped Segments', numeric: true, width: 16 },
  { key: 'validationIssueCount', header: 'Validation Issues', numeric: true, width: 14 }
]);

export const LINE_ITEMS_COLUMNS = Object.freeze([
  { key: 'sourceFile', header: 'Source File', width: 24 },
  { key: 'documentId', header: 'Document ID', width: 20 },
  { key: 'messageType', header: 'Message Type', width: 14 },
  { key: 'lineNo', header: 'Line #', width: 8 },
  { key: 'productId', header: 'Product ID', width: 18 },
  { key: 'productIdQualifier', header: 'Product ID Qual', width: 14 },
  { key: 'buyerProductId', header: 'Buyer Product ID', width: 18 },
  { key: 'sellerProductId', header: 'Seller Product ID', width: 18 },
  { key: 'description', header: 'Description', width: 36 },
  { key: 'quantity', header: 'Quantity', numeric: true, width: 12 },
  { key: 'quantityUnit', header: 'Unit', width: 8 },
  { key: 'unitPrice', header: 'Unit Price', numeric: true, width: 14 },
  { key: 'lineAmount', header: 'Line Amount', numeric: true, width: 14 },
  { key: 'currency', header: 'Currency', width: 10 },
  { key: 'sourceSegment', header: 'Source Segment #', numeric: true, width: 14 }
]);

export const PARTIES_COLUMNS = Object.freeze([
  { key: 'sourceFile', header: 'Source File', width: 24 },
  { key: 'documentId', header: 'Document ID', width: 20 },
  { key: 'role', header: 'Role / Qualifier', width: 14 },
  { key: 'id', header: 'Party ID', width: 20 },
  { key: 'name', header: 'Name', width: 30 },
  { key: 'city', header: 'City', width: 18 },
  { key: 'postalCode', header: 'Postal Code', width: 12 },
  { key: 'country', header: 'Country', width: 10 },
  { key: 'sourceSegment', header: 'Source Segment #', numeric: true, width: 14 }
]);

export const TOTALS_COLUMNS = Object.freeze([
  { key: 'sourceFile', header: 'Source File', width: 24 },
  { key: 'documentId', header: 'Document ID', width: 20 },
  { key: 'messageType', header: 'Message Type', width: 14 },
  { key: 'currency', header: 'Currency', width: 10 },
  { key: 'lineCountActual', header: 'Line Count (Actual)', numeric: true, width: 16 },
  { key: 'lineCountDeclared', header: 'Line Count (Declared)', numeric: true, width: 18 },
  { key: 'monetaryTotalComputed', header: 'Total (Computed)', numeric: true, width: 16 },
  { key: 'monetaryTotalDeclared', header: 'Total (Declared)', numeric: true, width: 16 },
  { key: 'taxTotalDeclared', header: 'Tax Total (Declared)', numeric: true, width: 18 },
  { key: 'segmentCountActual', header: 'Segments (Actual)', numeric: true, width: 16 },
  { key: 'segmentCountDeclared', header: 'Segments (Declared)', numeric: true, width: 18 },
  { key: 'validationIssues', header: 'Validation Issues', width: 60 }
]);

export const RAW_UNMAPPED_COLUMNS = Object.freeze([
  { key: 'sourceFile', header: 'Source File', width: 24 },
  { key: 'documentId', header: 'Document ID', width: 20 },
  { key: 'sourceSegment', header: 'Source Segment #', numeric: true, width: 14 },
  { key: 'tag', header: 'Tag', width: 10 },
  { key: 'reason', header: 'Reason', width: 40 },
  { key: 'raw', header: 'Raw Segment', width: 80 }
]);

const HEADER_COL_MAP = new Map(HEADERS_COLUMNS.map((c) => [c.key, c]));
const LINE_COL_MAP = new Map(LINE_ITEMS_COLUMNS.map((c) => [c.key, c]));

export const PARTNER_PRESETS = Object.freeze({
  standard: Object.freeze({
    id: 'standard',
    name: 'Standard (All EDI Columns)',
    proOnly: false,
    description: 'Default normalized export with all header and line-item columns.',
    lineColumns: LINE_ITEMS_COLUMNS.map((c) => ({ key: c.key, header: c.header })),
    headerColumns: HEADERS_COLUMNS.map((c) => ({ key: c.key, header: c.header }))
  }),
  amazon_vendor_us: Object.freeze({
    id: 'amazon_vendor_us',
    name: 'Amazon Vendor / US Retail X12 (PRO)',
    proOnly: true,
    description: 'Retail PO/Invoice layout prioritizing PO #, Buyer ASIN/ID, Vendor SKU, GTIN/UPC, Qty, Cost, and Extended Amount.',
    lineColumns: Object.freeze([
      { key: 'documentId', header: 'PO_or_Invoice_Number' },
      { key: 'lineNo', header: 'PO_Line_Number' },
      { key: 'buyerProductId', header: 'Buyer_ASIN_or_ID' },
      { key: 'sellerProductId', header: 'Vendor_SKU' },
      { key: 'productId', header: 'Primary_UPC_EAN' },
      { key: 'description', header: 'Item_Title' },
      { key: 'quantity', header: 'Ordered_Qty' },
      { key: 'quantityUnit', header: 'UOM' },
      { key: 'unitPrice', header: 'Unit_Cost' },
      { key: 'lineAmount', header: 'Extended_Amount' },
      { key: 'currency', header: 'Currency' },
      { key: 'sourceFile', header: 'EDI_Source_File' },
      { key: 'sourceSegment', header: 'Source_Segment_No' }
    ]),
    headerColumns: Object.freeze([
      { key: 'documentId', header: 'PO_or_Invoice_Number' },
      { key: 'messageType', header: 'X12_Transaction' },
      { key: 'documentDate', header: 'Order_Date' },
      { key: 'senderId', header: 'Buying_Partner_ID' },
      { key: 'receiverId', header: 'Vendor_ID' },
      { key: 'lineCountActual', header: 'Total_Lines' },
      { key: 'monetaryTotalComputed', header: 'Computed_Amount' },
      { key: 'monetaryTotalDeclared', header: 'Declared_Amount' },
      { key: 'currency', header: 'Currency' },
      { key: 'unmappedSegmentCount', header: 'Unmapped_Segments' },
      { key: 'validationIssueCount', header: 'Validation_Issues' },
      { key: 'sourceFile', header: 'EDI_Source_File' }
    ])
  }),
  eancom_eu_retail: Object.freeze({
    id: 'eancom_eu_retail',
    name: 'EU Retail EANCOM - Lidl / Rewe / Maxima / Zalando (PRO)',
    proOnly: true,
    description: 'European EANCOM D.96A/D.01B column order with GTIN-13, Buyer/Supplier article numbers, and net amounts.',
    lineColumns: Object.freeze([
      { key: 'documentId', header: 'Order_Invoice_No' },
      { key: 'messageType', header: 'Message_Type' },
      { key: 'lineNo', header: 'Line_Pos' },
      { key: 'productId', header: 'GTIN_EAN' },
      { key: 'buyerProductId', header: 'Buyer_Article_No' },
      { key: 'sellerProductId', header: 'Supplier_Article_No' },
      { key: 'description', header: 'Article_Description' },
      { key: 'quantity', header: 'Quantity' },
      { key: 'quantityUnit', header: 'Unit' },
      { key: 'unitPrice', header: 'Net_Unit_Price' },
      { key: 'lineAmount', header: 'Line_Net_Amount' },
      { key: 'currency', header: 'Currency' },
      { key: 'sourceFile', header: 'Source_File' },
      { key: 'sourceSegment', header: 'Source_Segment_No' }
    ]),
    headerColumns: Object.freeze([
      { key: 'documentId', header: 'Order_Invoice_No' },
      { key: 'messageType', header: 'Message_Type' },
      { key: 'documentDate', header: 'Document_Date' },
      { key: 'senderId', header: 'Buyer_GLN' },
      { key: 'receiverId', header: 'Supplier_GLN' },
      { key: 'currency', header: 'Currency' },
      { key: 'lineCountActual', header: 'Line_Count' },
      { key: 'monetaryTotalComputed', header: 'Net_Total_Computed' },
      { key: 'monetaryTotalDeclared', header: 'Total_Declared_MOA' },
      { key: 'unmappedSegmentCount', header: 'Unmapped_Segments' },
      { key: 'validationIssueCount', header: 'Validation_Issues' },
      { key: 'sourceFile', header: 'Source_File' }
    ])
  }),
  erp_accounting_import: Object.freeze({
    id: 'erp_accounting_import',
    name: 'ERP & Accounting Import - SAP / NetSuite / Odoo / Rivile (PRO)',
    proOnly: true,
    description: 'Compact flat ERP import template with clean ASCII snake_case headers and mandatory audit segment reference.',
    lineColumns: Object.freeze([
      { key: 'sourceFile', header: 'source_file' },
      { key: 'documentId', header: 'doc_number' },
      { key: 'messageType', header: 'doc_type' },
      { key: 'lineNo', header: 'line_no' },
      { key: 'productId', header: 'item_code' },
      { key: 'sellerProductId', header: 'vendor_sku' },
      { key: 'description', header: 'item_description' },
      { key: 'quantity', header: 'qty' },
      { key: 'quantityUnit', header: 'uom' },
      { key: 'unitPrice', header: 'unit_price' },
      { key: 'lineAmount', header: 'line_total' },
      { key: 'currency', header: 'currency_code' },
      { key: 'sourceSegment', header: 'source_segment_no' }
    ]),
    headerColumns: HEADERS_COLUMNS.map((c) => ({ key: c.key, header: c.header }))
  })
});

function sanitizeHeaderLabel(rawHeader, fallback) {
  const cleaned = String(rawHeader ?? '')
    .replace(/[\x00-\x1F\x7F]+/g, ' ')
    .trim()
    .slice(0, 64);
  return cleaned || fallback;
}

function normalizeColumnList(rawList, allowedMap, { requireSourceSegment = false } = {}) {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return Array.from(allowedMap.values()).map((c) => ({ ...c }));
  }
  const seen = new Set();
  const resolved = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const key = String(item.key || '').trim();
    const baseCol = allowedMap.get(key);
    if (!baseCol || seen.has(key)) continue;
    seen.add(key);
    resolved.push({
      ...baseCol,
      header: sanitizeHeaderLabel(item.header, baseCol.header)
    });
  }
  if (resolved.length === 0) {
    return Array.from(allowedMap.values()).map((c) => ({ ...c }));
  }
  if (requireSourceSegment && !seen.has('sourceSegment')) {
    const segCol = allowedMap.get('sourceSegment');
    if (segCol) resolved.push({ ...segCol });
  }
  return resolved;
}

export function listPartnerPresets() {
  return Object.values(PARTNER_PRESETS).map((p) => ({
    id: p.id,
    name: p.name,
    proOnly: p.proOnly,
    description: p.description
  }));
}

export function isProOnlyPreset(presetInput) {
  if (!presetInput || presetInput === 'standard') return false;
  if (typeof presetInput === 'string') {
    const builtin = Object.hasOwn(PARTNER_PRESETS, presetInput) ? PARTNER_PRESETS[presetInput] : null;
    if (!builtin) throw new Error(`Unknown partner column preset "${presetInput}"`);
    return Boolean(builtin.proOnly);
  }
  if (typeof presetInput === 'object') {
    if (presetInput.id === 'standard' && !presetInput.lineColumns && !presetInput.headerColumns) return false;
    return true;
  }
  return false;
}

export function validatePartnerPresetJson(jsonTextOrObj) {
  let parsed = jsonTextOrObj;
  if (typeof jsonTextOrObj === 'string') {
    if (jsonTextOrObj.length > 65536) {
      throw new Error('Preset JSON exceeds maximum size (64 KB)');
    }
    try {
      parsed = JSON.parse(jsonTextOrObj);
    } catch {
      throw new Error('Invalid JSON syntax in partner preset file');
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Partner preset must be a JSON object');
  }
  const name = sanitizeHeaderLabel(parsed.name, 'Custom Partner Preset');
  const lineColumns = normalizeColumnList(parsed.lineColumns, LINE_COL_MAP, { requireSourceSegment: true });
  const headerColumns = normalizeColumnList(parsed.headerColumns, HEADER_COL_MAP, { requireSourceSegment: false });
  return {
    schemaVersion: '1.0',
    id: 'custom',
    name,
    proOnly: true,
    lineColumns: lineColumns.map((c) => ({ key: c.key, header: c.header })),
    headerColumns: headerColumns.map((c) => ({ key: c.key, header: c.header }))
  };
}

export function resolveExportColumns(presetInput) {
  if (!presetInput || presetInput === 'standard') {
    return {
      presetId: 'standard',
      presetName: PARTNER_PRESETS.standard.name,
      headersColumns: HEADERS_COLUMNS,
      lineItemsColumns: LINE_ITEMS_COLUMNS,
      partiesColumns: PARTIES_COLUMNS,
      totalsColumns: TOTALS_COLUMNS,
      rawUnmappedColumns: RAW_UNMAPPED_COLUMNS
    };
  }
  if (typeof presetInput === 'string') {
    if (!Object.hasOwn(PARTNER_PRESETS, presetInput)) {
      throw new Error(`Unknown partner column preset "${presetInput}"`);
    }
    const preset = PARTNER_PRESETS[presetInput];
    return {
      presetId: preset.id,
      presetName: preset.name,
      headersColumns: normalizeColumnList(preset.headerColumns, HEADER_COL_MAP, { requireSourceSegment: false }),
      lineItemsColumns: normalizeColumnList(preset.lineColumns, LINE_COL_MAP, { requireSourceSegment: true }),
      partiesColumns: PARTIES_COLUMNS,
      totalsColumns: TOTALS_COLUMNS,
      rawUnmappedColumns: RAW_UNMAPPED_COLUMNS
    };
  }
  if (typeof presetInput === 'object') {
    const normalized = validatePartnerPresetJson(presetInput);
    return {
      presetId: 'custom',
      presetName: normalized.name,
      headersColumns: normalizeColumnList(normalized.headerColumns, HEADER_COL_MAP, { requireSourceSegment: false }),
      lineItemsColumns: normalizeColumnList(normalized.lineColumns, LINE_COL_MAP, { requireSourceSegment: true }),
      partiesColumns: PARTIES_COLUMNS,
      totalsColumns: TOTALS_COLUMNS,
      rawUnmappedColumns: RAW_UNMAPPED_COLUMNS
    };
  }
  throw new Error('Invalid preset configuration');
}
