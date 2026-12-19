/**
 * ANSI X12 / UN/EDIFACT semantic parser for MVP scope.
 * Supported: X12 850/810/997, EDIFACT ORDERS/INVOIC.
 * Zero silent field drop: every segment is recorded with source index; unknown/unmapped
 * segments are collected into `unmappedSegments` and surfaced in export.
 */

import { lexEdi, getElement, getComponent, getComponents, getElementRaw } from './edi-lexer.mjs';
import { parseScaledBigInt, formatScaledBigInt, addScaled, multiplyScaled, isZeroScaled } from './money.mjs';

const MONEY_SCALE = 6;

function safeScaled(raw, decimalNotation) {
  if (raw === null || raw === undefined) return 0n;
  const s = String(raw).trim();
  if (!s) return 0n;
  // normalize decimal separator to dot for parser.
  // Honor declared decimal notation, but also accept the unambiguous alternative
  // (some real-world files mix conventions). Reject ambiguous mixed separators.
  let norm = s;
  const hasDot = norm.includes('.');
  const hasComma = norm.includes(',');
  if (hasDot && hasComma) {
    throw new Error(`Ambiguous decimal notation in value "${s}"`);
  }
  if (decimalNotation === ',') {
    norm = norm.replace(',', '.');
  } else {
    // declared '.' but value may unambiguously use comma as decimal
    if (hasComma && !hasDot) {
      norm = norm.replace(',', '.');
    }
  }
  return parseScaledBigInt(norm, MONEY_SCALE);
}

function fmtMoney(v, decimalNotation = '.') {
  return formatScaledBigInt(v, MONEY_SCALE, { decimalSeparator: decimalNotation === ',' ? ',' : '.', trimTrailingZeros: true, minDecimals: 2 });
}

function fmtQty(v) {
  return formatScaledBigInt(v, MONEY_SCALE, { decimalSeparator: '.', trimTrailingZeros: true, minDecimals: 0 });
}

function makeBaseDoc(meta) {
  return {
    ...meta,
    header: {
      documentId: '',
      documentDate: '',
      documentTime: '',
      currency: '',
      buyerName: '',
      buyerId: '',
      sellerName: '',
      sellerId: '',
      shipToName: '',
      shipToId: '',
      billToName: '',
      billToId: ''
    },
    references: [],
    dates: [],
    parties: [],
    lineItems: [],
    totals: {
      lineCountDeclared: null,
      lineCountActual: 0,
      itemCountDeclared: null,
      itemCountActual: 0,
      monetaryTotalDeclared: null,
      monetaryTotalComputed: 0n,
      taxTotalDeclared: null,
      taxTotalComputed: 0n,
      currency: ''
    },
    control: {
      segmentCountDeclared: null,
      segmentCountActual: 0,
      transactionCountDeclared: null,
      groupControlNumber: '',
      interchangeControlNumber: '',
      acknowledged: null
    },
    unmappedSegments: [],
    allSegments: [],
    validationIssues: []
  };
}

function pushUnmapped(doc, seg, reason) {
  doc.unmappedSegments.push({
    sourceSegment: seg.index,
    tag: seg.tag,
    reason,
    raw: seg.raw
  });
}

function recordSegment(doc, seg, mapped, note = '') {
  doc.allSegments.push({
    sourceSegment: seg.index,
    tag: seg.tag,
    mapped: Boolean(mapped),
    note,
    raw: seg.raw
  });
}

function addParty(doc, role, id, name, extra = {}) {
  const party = { role, id: id || '', name: name || '', ...extra };
  // avoid empty duplicates but keep real ones
  if (!party.id && !party.name) return;
  doc.parties.push(party);
  if (role === 'BY' || role === 'buyer') {
    if (!doc.header.buyerId) doc.header.buyerId = party.id;
    if (!doc.header.buyerName) doc.header.buyerName = party.name;
  } else if (role === 'SU' || role === 'SE' || role === 'seller' || role === 'supplier') {
    if (!doc.header.sellerId) doc.header.sellerId = party.id;
    if (!doc.header.sellerName) doc.header.sellerName = party.name;
  } else if (role === 'ST' || role === 'shipTo') {
    if (!doc.header.shipToId) doc.header.shipToId = party.id;
    if (!doc.header.shipToName) doc.header.shipToName = party.name;
  } else if (role === 'BT' || role === 'billTo' || role === 'IV') {
    if (!doc.header.billToId) doc.header.billToId = party.id;
    if (!doc.header.billToName) doc.header.billToName = party.name;
  }
}

function normalizeX12Date(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  if (/^\d{6}$/.test(s)) {
    // YYMMDD -> assume 20YY (common in EDI)
    const yy = Number(s.slice(0, 2));
    const yyyy = yy >= 70 ? 1900 + yy : 2000 + yy;
    return `${String(yyyy)}-${s.slice(2, 4)}-${s.slice(4, 6)}`;
  }
  return s;
}

function normalizeEdifactDate(raw, formatQualifier) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const q = String(formatQualifier || '').trim();
  if (q === '102' && /^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  if (q === '203' && /^\d{12}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)}`;
  // try to infer
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  if (/^\d{12}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)}`;
  return s;
}

function detectEdifactMessageType(segments) {
  for (const seg of segments) {
    if (seg.tag === 'UNH') {
      const msgType = getComponent(seg, 2, 1) || getElement(seg, 2);
      return msgType.toUpperCase();
    }
  }
  return '';
}

function parseEdifactEnvelope(segments) {
  const env = { senderId: '', senderQual: '', receiverId: '', receiverQual: '', interchangeControl: '', syntaxId: '', testIndicator: '' };
  for (const seg of segments) {
    if (seg.tag === 'UNB') {
      env.syntaxId = getComponent(seg, 1, 1) || getElement(seg, 1);
      env.senderId = getComponent(seg, 2, 1);
      env.senderQual = getComponent(seg, 2, 2);
      env.receiverId = getComponent(seg, 3, 1);
      env.receiverQual = getComponent(seg, 3, 2);
      env.interchangeControl = getElement(seg, 5);
      env.testIndicator = getElement(seg, 11);
      break;
    }
  }
  return env;
}

function parseX12Envelope(segments) {
  const env = { senderId: '', senderQual: '', receiverId: '', receiverQual: '', interchangeControl: '', version: '', testIndicator: '' };
  for (const seg of segments) {
    if (seg.tag === 'ISA') {
      env.senderQual = getElement(seg, 5).trim();
      env.senderId = getElement(seg, 6).trim();
      env.receiverQual = getElement(seg, 7).trim();
      env.receiverId = getElement(seg, 8).trim();
      env.version = getElement(seg, 12).trim();
      env.interchangeControl = getElement(seg, 13).trim();
      env.testIndicator = getElement(seg, 15).trim();
      break;
    }
  }
  return env;
}

function splitEdifactMessages(segments) {
  const messages = [];
  let current = null;
  for (const seg of segments) {
    if (seg.tag === 'UNH') {
      if (current) {
        // UNH without UNT - still keep as message fragment
        messages.push(current);
      }
      current = { unh: seg, segments: [seg], type: (getComponent(seg, 2, 1) || getElement(seg, 2)).toUpperCase(), messageRef: getElement(seg, 1) };
      continue;
    }
    if (current) {
      current.segments.push(seg);
      if (seg.tag === 'UNT') {
        messages.push(current);
        current = null;
      }
    }
  }
  if (current) messages.push(current);
  // If no UNH found, treat whole interchange as a single pseudo-message
  if (messages.length === 0 && segments.length > 0) {
    messages.push({ unh: null, segments: segments.slice(), type: '', messageRef: '' });
  }
  return messages;
}

function parseEdifactMessage(msg, env, allInterchangeSegments, decimalNotation) {
  const type = msg.type || 'UNKNOWN';
  const supported = type === 'ORDERS' || type === 'INVOIC';
  const doc = makeBaseDoc({
    dialect: 'EDIFACT',
    standard: 'UN/EDIFACT',
    messageType: type,
    documentKind: type === 'ORDERS' ? 'Purchase Order' : type === 'INVOIC' ? 'Invoice' : 'Unknown',
    interchangeControlNumber: env.interchangeControl,
    senderId: env.senderId,
    receiverId: env.receiverId,
    testIndicator: env.testIndicator,
    supported
  });
  doc.control.interchangeControlNumber = env.interchangeControl;
  doc.header.messageReference = msg.messageRef || '';

  let currentLine = null;
  let lineCount = 0;
  let currentSg = null; // segment group hint

  for (const seg of msg.segments) {
    let mapped = false;
    let note = '';
    const t = seg.tag;

    if (t === 'UNH') {
      mapped = true;
      doc.header.messageReference = getElement(seg, 1);
      note = 'Message header';
    } else if (t === 'BGM') {
      mapped = true;
      const docNameCode = getComponent(seg, 1, 1) || getElement(seg, 1);
      doc.header.documentId = getComponent(seg, 2, 1) || getElement(seg, 2) || getElement(seg, 1);
      doc.header.bgmCode = docNameCode;
      doc.references.push({ type: 'BGM', qualifier: docNameCode, value: doc.header.documentId, sourceSegment: seg.index });
      note = 'Beginning of message';
    } else if (t === 'DTM') {
      mapped = true;
      const qual = getComponent(seg, 1, 1);
      const value = getComponent(seg, 1, 2);
      const fmt = getComponent(seg, 1, 3);
      const normalized = normalizeEdifactDate(value, fmt);
      const entry = { qualifier: qual, raw: value, format: fmt, value: normalized, sourceSegment: seg.index };
      doc.dates.push(entry);
      if (qual === '137' || qual === '4' || qual === '3') {
        if (!doc.header.documentDate) doc.header.documentDate = normalized;
      }
      if (qual === '137' && !doc.header.documentTime && fmt === '203' && normalized.includes(' ')) {
        doc.header.documentTime = normalized.split(' ')[1] || '';
      }
      note = 'Date/time/period';
    } else if (t === 'NAD') {
      mapped = true;
      const qual = getComponent(seg, 1, 1);
      const id = getComponent(seg, 2, 1) || getElement(seg, 2);
      const name = getComponent(seg, 4, 1) || getElement(seg, 4) || getComponent(seg, 5, 1);
      const city = getElement(seg, 6);
      const postal = getElement(seg, 8);
      const country = getElement(seg, 9);
      addParty(doc, qual, id, name, { city, postalCode: postal, country, sourceSegment: seg.index });
      note = `Name and address (${qual || 'unknown qualifier'})`;
    } else if (t === 'RFF') {
      mapped = true;
      const qual = getComponent(seg, 1, 1);
      const value = getComponent(seg, 1, 2);
      doc.references.push({ type: 'RFF', qualifier: qual, value, sourceSegment: seg.index });
      note = 'Reference';
    } else if (t === 'CUX') {
      mapped = true;
      const currency = getComponent(seg, 1, 2) || getComponent(seg, 2, 2);
      if (currency) {
        doc.header.currency = currency;
        if (!doc.totals.currency) doc.totals.currency = currency;
      }
      note = 'Currencies';
    } else if (t === 'LIN') {
      mapped = true;
      if (currentLine) {
        // finalize previous
        if (currentLine.lineAmountScaled == null) {
          if (currentLine.qtyScaled != null && currentLine.unitPriceScaled != null) {
            currentLine.lineAmountScaled = multiplyScaled(currentLine.qtyScaled, currentLine.unitPriceScaled, MONEY_SCALE);
          } else {
            currentLine.lineAmountScaled = 0n;
          }
        }
        doc.lineItems.push(currentLine);
      }
      lineCount += 1;
      currentLine = {
        lineNo: getElement(seg, 1) || String(lineCount),
        sourceSegment: seg.index,
        productId: '',
        productIdQualifier: '',
        buyerProductId: '',
        sellerProductId: '',
        description: '',
        quantity: '',
        quantityUnit: '',
        qtyScaled: null,
        unitPrice: '',
        unitPriceScaled: null,
        lineAmount: '',
        lineAmountScaled: null,
        currency: doc.header.currency || '',
        taxRate: '',
        references: []
      };
      // LIN element 3 may carry item number
      const itemId = getComponent(seg, 3, 1);
      const itemIdQual = getComponent(seg, 3, 2);
      if (itemId) {
        currentLine.productId = itemId;
        currentLine.productIdQualifier = itemIdQual;
      }
      note = 'Line item';
    } else if (t === 'PIA' && currentLine) {
      mapped = true;
      const qual = getElement(seg, 1);
      const id1 = getComponent(seg, 2, 1);
      const id1Type = getComponent(seg, 2, 2);
      if (id1Type === 'BP' || qual === '5') currentLine.buyerProductId = id1;
      else if (id1Type === 'SA' || id1Type === 'VN') currentLine.sellerProductId = id1;
      else if (!currentLine.productId) { currentLine.productId = id1; currentLine.productIdQualifier = id1Type; }
      note = 'Additional product id';
    } else if (t === 'IMD' && currentLine) {
      mapped = true;
      const desc = getComponent(seg, 3, 4) || getComponent(seg, 3, 1) || getElement(seg, 4);
      if (desc) {
        currentLine.description = currentLine.description ? `${currentLine.description} ${desc}` : desc;
      }
      note = 'Item description';
    } else if (t === 'QTY' && currentLine) {
      mapped = true;
      const qual = getComponent(seg, 1, 1);
      const value = getComponent(seg, 1, 2);
      const unit = getComponent(seg, 1, 3);
      if (qual === '21' || qual === '47' || !currentLine.quantity) {
        currentLine.quantity = value;
        currentLine.quantityUnit = unit;
        try { currentLine.qtyScaled = safeScaled(value, decimalNotation); } catch (e) { doc.validationIssues.push({ sourceSegment: seg.index, code: 'QTY_PARSE', message: e.message }); }
      }
      note = 'Quantity';
    } else if (t === 'PRI' && currentLine) {
      mapped = true;
      const qual = getComponent(seg, 1, 1);
      const price = getComponent(seg, 1, 2);
      if (qual === 'AAA' || qual === 'AAB' || !currentLine.unitPrice) {
        currentLine.unitPrice = price;
        try { currentLine.unitPriceScaled = safeScaled(price, decimalNotation); } catch (e) { doc.validationIssues.push({ sourceSegment: seg.index, code: 'PRI_PARSE', message: e.message }); }
      }
      note = 'Price';
    } else if (t === 'MOA') {
      mapped = true;
      const qual = getComponent(seg, 1, 1);
      const amountRaw = getComponent(seg, 1, 2);
      const ccy = getComponent(seg, 1, 4);
      if (ccy && !doc.totals.currency) doc.totals.currency = ccy;
      let amountScaled = null;
      try { amountScaled = safeScaled(amountRaw, decimalNotation); } catch (e) { doc.validationIssues.push({ sourceSegment: seg.index, code: 'MOA_PARSE', message: e.message }); }

      if (currentLine && (qual === '203' || qual === '38')) {
        if (amountScaled != null) {
          currentLine.lineAmount = amountRaw;
          currentLine.lineAmountScaled = amountScaled;
        }
      } else if (qual === '79' || qual === '77' || qual === '116' || qual === '86') {
        // total line item amount / total monetary amount
        if (amountScaled != null) doc.totals.monetaryTotalDeclared = amountScaled;
      } else if (qual === '124' || qual === '150' || qual === '176') {
        if (amountScaled != null) doc.totals.taxTotalDeclared = amountScaled;
      } else {
        mapped = false;
      }
      note = `Monetary amount (${qual || 'unknown qualifier'})`;
    } else if (t === 'TAX' && currentLine) {
      mapped = true;
      const rate = getComponent(seg, 5, 4) || getElement(seg, 5);
      if (rate) currentLine.taxRate = rate;
      note = 'Tax';
    } else if (t === 'UNS') {
      mapped = true;
      note = 'Section control';
      // finalize current line at summary section
      if (getElement(seg, 1) === 'S' && currentLine) {
        if (currentLine.lineAmountScaled == null) {
          if (currentLine.qtyScaled != null && currentLine.unitPriceScaled != null) {
            currentLine.lineAmountScaled = multiplyScaled(currentLine.qtyScaled, currentLine.unitPriceScaled, MONEY_SCALE);
          } else {
            currentLine.lineAmountScaled = 0n;
          }
        }
        doc.lineItems.push(currentLine);
        currentLine = null;
      }
    } else if (t === 'CNT') {
      mapped = true;
      const qual = getComponent(seg, 1, 1);
      const value = getComponent(seg, 1, 2);
      if (qual === '2') {
        const n = Number(String(value || '').trim());
        if (Number.isFinite(n)) doc.totals.lineCountDeclared = n;
      }
      note = 'Control total';
    } else if (t === 'UNT') {
      mapped = true;
      const segCount = getElement(seg, 1);
      const ref = getElement(seg, 2);
      const n = Number(String(segCount || '').trim());
      if (Number.isFinite(n)) doc.control.segmentCountDeclared = n;
      if (ref && !doc.header.messageReference) doc.header.messageReference = ref;
      note = 'Message trailer';
    } else if (t === 'UNZ' || t === 'UNE') {
      mapped = true;
      note = 'Interchange/group trailer';
    } else if (t === 'UNG' || t === 'UNB') {
      mapped = true;
      note = 'Interchange/group header';
    } else {
      mapped = false;
      note = 'Unmapped segment preserved';
    }

    recordSegment(doc, seg, mapped, note);
    if (!mapped) pushUnmapped(doc, seg, 'Unrecognized or not in MVP mapping (preserved)');
  }

  if (currentLine) {
    if (currentLine.lineAmountScaled == null) {
      if (currentLine.qtyScaled != null && currentLine.unitPriceScaled != null) {
        currentLine.lineAmountScaled = multiplyScaled(currentLine.qtyScaled, currentLine.unitPriceScaled, MONEY_SCALE);
      } else {
        currentLine.lineAmountScaled = 0n;
      }
    }
    doc.lineItems.push(currentLine);
  }

  // finalize totals
  doc.totals.lineCountActual = doc.lineItems.length;
  let sum = 0n;
  for (const li of doc.lineItems) {
    if (li.lineAmountScaled != null) sum = addScaled(sum, li.lineAmountScaled);
    li.lineAmount = li.lineAmountScaled != null ? fmtMoney(li.lineAmountScaled, decimalNotation) : (li.lineAmount || '');
    li.unitPrice = li.unitPriceScaled != null ? fmtMoney(li.unitPriceScaled, decimalNotation) : (li.unitPrice || '');
    li.quantity = li.qtyScaled != null ? fmtQty(li.qtyScaled) : (li.quantity || '');
  }
  doc.totals.monetaryTotalComputed = sum;
  doc.control.segmentCountActual = msg.segments.length;
  if (!doc.totals.currency) doc.totals.currency = doc.header.currency || '';

  // validation checks
  if (doc.control.segmentCountDeclared != null && doc.control.segmentCountDeclared !== doc.control.segmentCountActual) {
    doc.validationIssues.push({
      code: 'UNT_SEGMENT_COUNT_MISMATCH',
      message: `UNT segment count ${doc.control.segmentCountDeclared} does not match actual ${doc.control.segmentCountActual}`
    });
  }
  if (doc.totals.lineCountDeclared != null && doc.totals.lineCountDeclared !== doc.totals.lineCountActual) {
    doc.validationIssues.push({
      code: 'CNT_LINE_COUNT_MISMATCH',
      message: `CNT line count ${doc.totals.lineCountDeclared} does not match actual ${doc.totals.lineCountActual}`
    });
  }
  if (doc.totals.monetaryTotalDeclared != null && doc.totals.monetaryTotalDeclared !== doc.totals.monetaryTotalComputed) {
    // For ORDERS/INVOIC this can be legitimately different if not all MOA types map to line-sum; flag as warning
    doc.validationIssues.push({
      code: 'MOA_TOTAL_MISMATCH',
      message: `Declared monetary total ${fmtMoney(doc.totals.monetaryTotalDeclared, decimalNotation)} differs from computed line sum ${fmtMoney(doc.totals.monetaryTotalComputed, decimalNotation)}`
    });
  }

  // decimal notation propagation
  doc.decimalNotation = decimalNotation;
  return doc;
}

function detectX12TransactionSets(segments) {
  const groups = [];
  let current = null;
  for (const seg of segments) {
    if (seg.tag === 'ST') {
      if (current) groups.push(current);
      current = {
        st: seg,
        segments: [seg],
        type: getElement(seg, 1).toUpperCase(),
        controlNumber: getElement(seg, 2)
      };
      continue;
    }
    if (current) {
      current.segments.push(seg);
      if (seg.tag === 'SE') {
        groups.push(current);
        current = null;
      }
    }
  }
  if (current) groups.push(current);
  if (groups.length === 0 && segments.length > 0) {
    groups.push({ st: null, segments: segments.slice(), type: '', controlNumber: '' });
  }
  return groups;
}

function parseX12Transaction(group, env) {
  const type = group.type || 'UNKNOWN';
  const supported = type === '850' || type === '810' || type === '997';
  const kindMap = { '850': 'Purchase Order', '810': 'Invoice', '997': 'Functional Acknowledgment' };
  const doc = makeBaseDoc({
    dialect: 'X12',
    standard: 'ANSI X12',
    messageType: type,
    documentKind: kindMap[type] || 'Unknown',
    interchangeControlNumber: env.interchangeControl,
    senderId: env.senderId,
    receiverId: env.receiverId,
    testIndicator: env.testIndicator,
    supported
  });
  doc.control.interchangeControlNumber = env.interchangeControl;
  doc.header.transactionControlNumber = group.controlNumber || '';

  let currentLine = null;
  let currentAck = null;

  for (const seg of group.segments) {
    let mapped = false;
    let note = '';
    const t = seg.tag;

    if (t === 'ISA' || t === 'GS' || t === 'GE' || t === 'IEA') {
      mapped = true;
      note = 'Envelope segment';
      if (t === 'GS') {
        doc.control.groupControlNumber = getElement(seg, 6);
      }
      if (t === 'GE') {
        const n = Number(getElement(seg, 1));
        if (Number.isFinite(n)) doc.control.transactionCountDeclared = n;
      }
    } else if (t === 'ST') {
      mapped = true;
      doc.header.transactionControlNumber = getElement(seg, 2);
      note = 'Transaction set header';
    } else if (t === 'BEG' && type === '850') {
      mapped = true;
      doc.header.purposeCode = getElement(seg, 1);
      doc.header.documentId = getElement(seg, 3);
      doc.header.documentDate = normalizeX12Date(getElement(seg, 5));
      note = 'Beginning segment for PO';
      doc.references.push({ type: 'BEG', qualifier: getElement(seg, 2), value: doc.header.documentId, sourceSegment: seg.index });
    } else if (t === 'BIG' && type === '810') {
      mapped = true;
      doc.header.documentDate = normalizeX12Date(getElement(seg, 1));
      doc.header.documentId = getElement(seg, 2);
      doc.references.push({ type: 'BIG', qualifier: 'INVOICE', value: doc.header.documentId, sourceSegment: seg.index });
      const poNumber = getElement(seg, 4);
      if (poNumber) doc.references.push({ type: 'BIG', qualifier: 'PO', value: poNumber, sourceSegment: seg.index });
      note = 'Beginning segment for invoice';
    } else if (t === 'CUR') {
      mapped = true;
      const ccy = getElement(seg, 2) || getElement(seg, 1);
      if (ccy) {
        doc.header.currency = ccy;
        doc.totals.currency = ccy;
      }
      note = 'Currency';
    } else if (t === 'REF') {
      mapped = true;
      doc.references.push({ type: 'REF', qualifier: getElement(seg, 1), value: getElement(seg, 2), sourceSegment: seg.index });
      note = 'Reference';
    } else if (t === 'DTM') {
      mapped = true;
      const qual = getElement(seg, 1);
      const val = getElement(seg, 2);
      const normalized = normalizeX12Date(val);
      doc.dates.push({ qualifier: qual, raw: val, format: 'DTM', value: normalized, sourceSegment: seg.index });
      if (!doc.header.documentDate && (qual === '004' || qual === '003' || qual === '002')) {
        doc.header.documentDate = normalized;
      }
      note = 'Date/time reference';
    } else if (t === 'N1') {
      mapped = true;
      const qual = getElement(seg, 1);
      const name = getElement(seg, 2);
      const idQual = getElement(seg, 3);
      const id = getElement(seg, 4);
      addParty(doc, qual, id, name, { idQualifier: idQual, sourceSegment: seg.index });
      note = `Party (${qual || 'unknown'})`;
    } else if (t === 'N3' || t === 'N4') {
      mapped = true;
      // attach to last party when possible
      if (doc.parties.length > 0) {
        const last = doc.parties[doc.parties.length - 1];
        if (t === 'N3') last.address1 = getElement(seg, 1);
        if (t === 'N4') { last.city = getElement(seg, 1); last.state = getElement(seg, 2); last.postalCode = getElement(seg, 3); last.country = getElement(seg, 4); }
      }
      note = 'Party address';
    } else if (t === 'PO1' && type === '850') {
      mapped = true;
      if (currentLine) doc.lineItems.push(currentLine);
      currentLine = {
        lineNo: getElement(seg, 1) || String(doc.lineItems.length + 1),
        sourceSegment: seg.index,
        productId: '',
        productIdQualifier: '',
        buyerProductId: '',
        sellerProductId: '',
        description: '',
        quantity: getElement(seg, 2),
        quantityUnit: getElement(seg, 3),
        qtyScaled: null,
        unitPrice: getElement(seg, 4),
        unitPriceScaled: null,
        lineAmount: '',
        lineAmountScaled: null,
        currency: doc.header.currency || '',
        taxRate: '',
        references: []
      };
      try { if (currentLine.quantity) currentLine.qtyScaled = safeScaled(currentLine.quantity, '.'); } catch (e) { doc.validationIssues.push({ sourceSegment: seg.index, code: 'QTY_PARSE', message: e.message }); }
      try { if (currentLine.unitPrice) currentLine.unitPriceScaled = safeScaled(currentLine.unitPrice, '.'); } catch (e) { doc.validationIssues.push({ sourceSegment: seg.index, code: 'PRICE_PARSE', message: e.message }); }
      // product ids come in qualifier/id pairs after element 4 (positions 6..)
      const comps = seg.elements.slice(5); // elements 6 onward
      for (let i = 0; i + 1 < comps.length; i += 2) {
        const qual = comps[i]?.components?.[0] || '';
        const id = comps[i + 1]?.components?.[0] || '';
        if (!qual || !id) continue;
        if (qual === 'BP') currentLine.buyerProductId = id;
        else if (qual === 'VP' || qual === 'VN') currentLine.sellerProductId = id;
        else if (!currentLine.productId) { currentLine.productId = id; currentLine.productIdQualifier = qual; }
        currentLine.references.push({ qualifier: qual, value: id });
      }
      if (!currentLine.productId) {
        currentLine.productId = currentLine.buyerProductId || currentLine.sellerProductId || '';
      }
      note = 'Purchase order line item';
    } else if (t === 'IT1' && type === '810') {
      mapped = true;
      if (currentLine) doc.lineItems.push(currentLine);
      currentLine = {
        lineNo: getElement(seg, 1) || String(doc.lineItems.length + 1),
        sourceSegment: seg.index,
        productId: '',
        productIdQualifier: '',
        buyerProductId: '',
        sellerProductId: '',
        description: '',
        quantity: getElement(seg, 2),
        quantityUnit: getElement(seg, 3),
        qtyScaled: null,
        unitPrice: getElement(seg, 4),
        unitPriceScaled: null,
        lineAmount: '',
        lineAmountScaled: null,
        currency: doc.header.currency || '',
        taxRate: '',
        references: []
      };
      try { if (currentLine.quantity) currentLine.qtyScaled = safeScaled(currentLine.quantity, '.'); } catch (e) { doc.validationIssues.push({ sourceSegment: seg.index, code: 'QTY_PARSE', message: e.message }); }
      try { if (currentLine.unitPrice) currentLine.unitPriceScaled = safeScaled(currentLine.unitPrice, '.'); } catch (e) { doc.validationIssues.push({ sourceSegment: seg.index, code: 'PRICE_PARSE', message: e.message }); }
      // pairs starting at element 6
      const comps = seg.elements.slice(5);
      for (let i = 0; i + 1 < comps.length; i += 2) {
        const qual = comps[i]?.components?.[0] || '';
        const id = comps[i + 1]?.components?.[0] || '';
        if (!qual || !id) continue;
        if (qual === 'BP') currentLine.buyerProductId = id;
        else if (qual === 'VP' || qual === 'VN') currentLine.sellerProductId = id;
        else if (!currentLine.productId) { currentLine.productId = id; currentLine.productIdQualifier = qual; }
        currentLine.references.push({ qualifier: qual, value: id });
      }
      if (!currentLine.productId) {
        currentLine.productId = currentLine.buyerProductId || currentLine.sellerProductId || '';
      }
      note = 'Invoice line item';
    } else if (t === 'PID' && currentLine) {
      mapped = true;
      const desc = getElement(seg, 5) || getElement(seg, 4);
      if (desc) currentLine.description = currentLine.description ? `${currentLine.description} ${desc}` : desc;
      note = 'Product/item description';
    } else if ((t === 'TDS' || t === 'AMT') && (type === '810' || type === '850')) {
      mapped = true;
      const amountRaw = t === 'TDS' ? getElement(seg, 1) : getElement(seg, 2);
      const qual = t === 'AMT' ? getElement(seg, 1) : 'TDS';
      try {
        const amountScaled = safeScaled(amountRaw, '.');
        if (t === 'TDS' || qual === 'TT' || qual === '1') {
          doc.totals.monetaryTotalDeclared = amountScaled;
        } else if (qual === 'TX') {
          doc.totals.taxTotalDeclared = amountScaled;
        } else {
          mapped = false;
        }
      } catch (e) {
        doc.validationIssues.push({ sourceSegment: seg.index, code: 'AMOUNT_PARSE', message: e.message });
      }
      note = 'Monetary total';
    } else if (t === 'CTT') {
      mapped = true;
      const n = Number(getElement(seg, 1));
      if (Number.isFinite(n)) doc.totals.lineCountDeclared = n;
      const hash = getElement(seg, 2);
      if (hash) doc.totals.hashTotalDeclared = hash;
      note = 'Transaction totals';
    } else if (t === 'AK1' && type === '997') {
      mapped = true;
      doc.ack = doc.ack || { functionalGroup: getElement(seg, 1), groupControlNumber: getElement(seg, 2), status: '', sets: [] };
      doc.ack.functionalGroup = getElement(seg, 1);
      doc.ack.groupControlNumber = getElement(seg, 2);
      note = 'Functional group response header';
    } else if (t === 'AK2' && type === '997') {
      mapped = true;
      currentAck = { transactionSetId: getElement(seg, 1), controlNumber: getElement(seg, 2), status: '', errors: [], sourceSegment: seg.index };
      doc.ack = doc.ack || { sets: [] };
      doc.ack.sets = doc.ack.sets || [];
      doc.ack.sets.push(currentAck);
      note = 'Transaction set response header';
    } else if (t === 'AK5' && type === '997') {
      mapped = true;
      if (currentAck) currentAck.status = getElement(seg, 1);
      doc.control.acknowledged = getElement(seg, 1);
      note = 'Transaction set response trailer';
    } else if (t === 'AK9' && type === '997') {
      mapped = true;
      doc.ack = doc.ack || { sets: [] };
      doc.ack.groupStatus = getElement(seg, 1);
      doc.ack.includedSets = getElement(seg, 2);
      doc.ack.receivedSets = getElement(seg, 3);
      doc.ack.acceptedSets = getElement(seg, 4);
      doc.control.acknowledged = getElement(seg, 1);
      note = 'Functional group response trailer';
    } else if (t === 'AK3' || t === 'AK4') {
      mapped = true;
      if (currentAck) {
        currentAck.errors = currentAck.errors || [];
        currentAck.errors.push({ tag: t, code: getElement(seg, 4) || getElement(seg, 3) || '', raw: seg.raw, sourceSegment: seg.index });
      }
      note = 'Acknowledgment error detail';
    } else if (t === 'SE') {
      mapped = true;
      const declared = Number(getElement(seg, 1));
      if (Number.isFinite(declared)) doc.control.segmentCountDeclared = declared;
      note = 'Transaction set trailer';
    } else {
      mapped = false;
      note = 'Unmapped segment preserved';
    }

    recordSegment(doc, seg, mapped, note);
    if (!mapped) pushUnmapped(doc, seg, 'Unrecognized or not in MVP mapping (preserved)');
  }

  if (currentLine) doc.lineItems.push(currentLine);

  // finalize
  doc.totals.lineCountActual = doc.lineItems.length;
  let sum = 0n;
  for (const li of doc.lineItems) {
    if (li.lineAmountScaled == null) {
      if (li.qtyScaled != null && li.unitPriceScaled != null) {
        li.lineAmountScaled = multiplyScaled(li.qtyScaled, li.unitPriceScaled, MONEY_SCALE);
      } else {
        li.lineAmountScaled = 0n;
      }
    }
    sum = addScaled(sum, li.lineAmountScaled);
    li.lineAmount = fmtMoney(li.lineAmountScaled, '.');
    li.unitPrice = li.unitPriceScaled != null ? fmtMoney(li.unitPriceScaled, '.') : (li.unitPrice || '');
    li.quantity = li.qtyScaled != null ? fmtQty(li.qtyScaled) : (li.quantity || '');
  }
  doc.totals.monetaryTotalComputed = sum;
  doc.control.segmentCountActual = group.segments.length;
  if (!doc.totals.currency) doc.totals.currency = doc.header.currency || '';
  doc.decimalNotation = '.';

  // validation
  if (doc.control.segmentCountDeclared != null && doc.control.segmentCountDeclared !== doc.control.segmentCountActual) {
    doc.validationIssues.push({
      code: 'SE_SEGMENT_COUNT_MISMATCH',
      message: `SE segment count ${doc.control.segmentCountDeclared} does not match actual ${doc.control.segmentCountActual}`
    });
  }
  if (doc.totals.lineCountDeclared != null && doc.totals.lineCountDeclared !== doc.totals.lineCountActual) {
    doc.validationIssues.push({
      code: 'CTT_LINE_COUNT_MISMATCH',
      message: `CTT line count ${doc.totals.lineCountDeclared} does not match actual ${doc.totals.lineCountActual}`
    });
  }
  // For TDS: X12 TDS is amount in decimal but some partners send in cents; since we cannot guess, only warn on mismatch
  if (doc.totals.monetaryTotalDeclared != null && doc.totals.monetaryTotalDeclared !== doc.totals.monetaryTotalComputed) {
    // Also allow common cents-encoding (declared * 0.01 == computed) as informational match
    const declaredAsCents = doc.totals.monetaryTotalDeclared; // if raw "21850" parsed as 21850.00
    const computedCentsLike = doc.totals.monetaryTotalComputed;
    // try interpreting declared as cents: raw may have been integer cents
    const maybeCents = declaredAsCents / 100n; // integer division in scaled domain won't work; skip guess
    void maybeCents;
    doc.validationIssues.push({
      code: 'TDS_TOTAL_MISMATCH',
      message: `Declared total ${fmtMoney(doc.totals.monetaryTotalDeclared, '.')} differs from computed line sum ${fmtMoney(doc.totals.monetaryTotalComputed, '.')} (verify partner decimal convention)`
    });
  }

  return doc;
}

export function parseEdi(input, options = {}) {
  const lex = lexEdi(input, options.limits || {});
  const { dialect, segments, delimiters } = lex;
  const documents = [];

  if (dialect === 'EDIFACT') {
    const env = parseEdifactEnvelope(segments);
    const messages = splitEdifactMessages(segments);
    for (const msg of messages) {
      documents.push(parseEdifactMessage(msg, env, segments, delimiters.decimal || '.'));
    }
  } else if (dialect === 'X12') {
    const env = parseX12Envelope(segments);
    const groups = detectX12TransactionSets(segments);
    for (const g of groups) {
      documents.push(parseX12Transaction(g, env));
    }
  } else {
    throw new Error(`Unsupported dialect: ${dialect}`);
  }

  // cross-document traceability stats
  const totalSegments = segments.length;
  const totalUnmapped = documents.reduce((acc, d) => acc + d.unmappedSegments.length, 0);
  return {
    dialect,
    delimiters,
    sourceSegmentCount: totalSegments,
    unmappedSegmentCount: totalUnmapped,
    documentCount: documents.length,
    documents
  };
}
