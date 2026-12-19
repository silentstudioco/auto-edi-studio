/**
 * Dedicated Web Worker for 100% local EDI parsing and XLSX export.
 * Handles ANSI X12 and UN/EDIFACT files. Enforces Free vs PRO limits and size caps.
 */

import {
  parseEdi,
  buildXlsxFromParseResults,
  documentsToCsv,
  documentsToJson,
  buildExportModel,
  isProOnlyPreset,
  resolveExportColumns,
  verifyProLicenseKey
} from '../../packages/edi-core/index.mjs';

export const WORKER_SECURITY_LIMITS = Object.freeze({
  freeMaxFiles: 1,
  proMaxFiles: 250,
  maxSingleFileBytes: 15 * 1024 * 1024,
  maxZipBytes: 25 * 1024 * 1024,
  maxZipEntries: 250,
  maxTotalUncompressedBytes: 60 * 1024 * 1024,
  maxCompressionRatio: 40
});

const SUPPORTED_EXT_RE = /\.(edi|x12|edifact|txt|xml|d96a|ifc)$/i;
const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

function toUint8Array(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new TextEncoder().encode(String(data ?? ''));
}

async function inflateRawBounded(compressedBytes, { maxOutputBytes, maxRatio }) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream is unavailable in this environment');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  const writePromise = writer.write(compressedBytes).then(() => writer.close()).catch(() => {});
  const chunks = [];
  let totalOut = 0;
  const compLen = Math.max(1, compressedBytes.byteLength);
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        totalOut += value.byteLength;
        if (totalOut > maxOutputBytes) {
          await reader.cancel('Entry exceeds maxSingleEntryBytes').catch(() => {});
          throw new Error(`Security violation: ZIP entry exceeds maximum uncompressed size (${maxOutputBytes} bytes)`);
        }
        if (compLen >= 64 && totalOut / compLen > maxRatio) {
          await reader.cancel('Compression ratio exceeded').catch(() => {});
          throw new Error(`Security violation: suspicious ZIP compression ratio (> ${maxRatio}:1)`);
        }
        chunks.push(value);
      }
    }
  } finally {
    await writePromise;
  }
  // concat
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out;
}

function sanitizeArchiveEntryName(rawName) {
  const normalized = String(rawName || '').replace(/\\/g, '/').trim();
  if (!normalized || normalized.includes('\0')) throw new Error('Security violation: invalid ZIP entry filename');
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
    throw new Error(`Security violation: absolute path in ZIP entry "${normalized.slice(0, 50)}"`);
  }
  const parts = normalized.split('/');
  if (parts.some((p) => p === '..')) {
    throw new Error(`Security violation: path traversal in ZIP entry "${normalized.slice(0, 50)}"`);
  }
  return normalized;
}

function findEocdOffset(bytes) {
  const minOffset = Math.max(0, bytes.byteLength - 65557);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = bytes.byteLength - 22; i >= minOffset; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) return i;
  }
  return -1;
}

async function extractSafeZipEntries(zipInput, limits) {
  const bytes = zipInput instanceof Uint8Array ? zipInput : new Uint8Array(zipInput);
  if (!bytes || bytes.byteLength < 22) throw new Error('Invalid or empty ZIP archive');
  if (bytes.byteLength > limits.maxZipBytes) {
    throw new Error(`ZIP archive exceeds maximum size (${bytes.byteLength} > ${limits.maxZipBytes} bytes)`);
  }
  const eocdOffset = findEocdOffset(bytes);
  if (eocdOffset < 0) throw new Error('Corrupted ZIP archive: End of Central Directory not found');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const totalEntries = dv.getUint16(eocdOffset + 10, true);
  const centralDirOffset = dv.getUint32(eocdOffset + 16, true);
  if (totalEntries === 0) throw new Error('ZIP archive contains zero entries');
  if (totalEntries > limits.maxZipEntries) {
    throw new Error(`Security violation: ZIP archive contains ${totalEntries} entries (max ${limits.maxZipEntries})`);
  }

  const extracted = [];
  let ptr = centralDirOffset;
  let cumulativeUncompressed = 0;
  for (let i = 0; i < totalEntries; i++) {
    if (ptr + 46 > bytes.byteLength || dv.getUint32(ptr, true) !== 0x02014b50) {
      throw new Error('Corrupted ZIP Central Directory header');
    }
    const flags = dv.getUint16(ptr + 8, true);
    if ((flags & 0x0001) !== 0) throw new Error('Encrypted ZIP archives are not supported');
    const method = dv.getUint16(ptr + 10, true);
    const expectedCrc = dv.getUint32(ptr + 16, true);
    const compressedSize = dv.getUint32(ptr + 20, true);
    const uncompressedSize = dv.getUint32(ptr + 24, true);
    const nameLen = dv.getUint16(ptr + 28, true);
    const extraLen = dv.getUint16(ptr + 30, true);
    const commentLen = dv.getUint16(ptr + 32, true);
    const localHeaderOffset = dv.getUint32(ptr + 42, true);

    const nameStart = ptr + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > bytes.byteLength) throw new Error('Corrupted ZIP Central Directory filename');
    const name = sanitizeArchiveEntryName(utf8Decoder.decode(bytes.subarray(nameStart, nameEnd)));
    ptr = nameEnd + extraLen + commentLen;

    const isDir = name.endsWith('/');
    if (isDir) continue;
    if (!SUPPORTED_EXT_RE.test(name)) continue;

    if (uncompressedSize > limits.maxSingleFileBytes) {
      throw new Error(`Security violation: ZIP entry "${name}" exceeds maximum file size (${uncompressedSize} bytes)`);
    }
    if (cumulativeUncompressed + uncompressedSize > limits.maxTotalUncompressedBytes) {
      throw new Error(`Security violation: ZIP cumulative uncompressed size exceeds ${limits.maxTotalUncompressedBytes} bytes`);
    }
    if (method !== 0 && method !== 8) {
      throw new Error(`Unsupported ZIP compression method (${method}) for entry "${name}"`);
    }

    if (localHeaderOffset + 30 > bytes.byteLength || dv.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      throw new Error(`Corrupted ZIP local header for "${name}"`);
    }
    const lhNameLen = dv.getUint16(localHeaderOffset + 26, true);
    const lhExtraLen = dv.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.byteLength) {
      throw new Error(`Corrupted ZIP data bounds for "${name}"`);
    }
    const compressedPayload = bytes.subarray(dataStart, dataEnd);
    let outputBytes;
    if (method === 0) {
      if (compressedPayload.byteLength > limits.maxSingleFileBytes) {
        throw new Error(`Security violation: ZIP entry "${name}" exceeds maximum file size`);
      }
      outputBytes = new Uint8Array(compressedPayload);
    } else {
      outputBytes = await inflateRawBounded(compressedPayload, {
        maxOutputBytes: limits.maxSingleFileBytes,
        maxRatio: limits.maxCompressionRatio
      });
      if (uncompressedSize !== 0 && outputBytes.byteLength !== uncompressedSize) {
        throw new Error(`Security violation: ZIP entry "${name}" uncompressed size mismatch (${outputBytes.byteLength} !== ${uncompressedSize})`);
      }
    }

    cumulativeUncompressed += outputBytes.byteLength;
    if (cumulativeUncompressed > limits.maxTotalUncompressedBytes) {
      throw new Error(`Security violation: ZIP cumulative uncompressed size exceeds ${limits.maxTotalUncompressedBytes} bytes`);
    }

    // CRC32 check
    let c = 0xffffffff;
    for (let bi = 0; bi < outputBytes.length; bi++) {
      let x = (c ^ outputBytes[bi]) & 0xff;
      for (let k = 0; k < 8; k++) x = (x & 1) ? (0xedb88320 ^ (x >>> 1)) : (x >>> 1);
      c = (c >>> 8) ^ x;
    }
    const actualCrc = (c ^ 0xffffffff) >>> 0;
    if (expectedCrc !== 0 && actualCrc !== expectedCrc) {
      throw new Error(`Security violation: CRC-32 mismatch for ZIP entry "${name}"`);
    }

    extracted.push({ name, bytes: outputBytes, sizeBytes: outputBytes.byteLength });
  }

  return extracted;
}

export async function processEdiBatchRequest(payload = {}) {
  const {
    files = [],
    isPro: rawIsPro = false,
    licenseKey,
    preset = 'standard',
    limits: customLimits = {}
  } = payload;
  const limits = { ...WORKER_SECURITY_LIMITS, ...customLimits };
  let isPro = Boolean(rawIsPro);
  if (typeof licenseKey === 'string') {
    if (!licenseKey.trim()) {
      isPro = false;
    } else {
      const verified = await verifyProLicenseKey(licenseKey);
      isPro = Boolean(verified.valid);
    }
  }

  if (!Array.isArray(files) || files.length === 0) {
    throw new Error('No EDI files provided');
  }
  if (!isPro && files.length > limits.freeMaxFiles) {
    const err = new Error(`Batch conversion of ${files.length} files requires PRO (Free tier processes 1 file at a time).`);
    err.code = 'PRO_REQUIRED_BATCH';
    throw err;
  }
  if (!isPro && isProOnlyPreset(preset)) {
    const err = new Error('Partner Column Mapping Presets require a PRO license key.');
    err.code = 'PRO_REQUIRED_PRESET';
    throw err;
  }
  const resolvedCols = resolveExportColumns(preset);
  if (files.length > limits.proMaxFiles) {
    throw new Error(`Batch exceeds maximum allowed file count (${files.length} > ${limits.proMaxFiles})`);
  }

  const expandedInputs = [];
  let cumulativeBytes = 0;

  for (const inputFile of files) {
    const name = String(inputFile?.name || 'document.edi').trim();
    const bytes = toUint8Array(inputFile?.bytes ?? inputFile?.content ?? '');
    const isZip = /\.zip$/i.test(name) || (bytes.byteLength >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04);

    if (isZip) {
      if (!isPro) {
        const err = new Error('ZIP batch archive extraction requires a PRO license key.');
        err.code = 'PRO_REQUIRED_ZIP';
        throw err;
      }
      const zipEntries = await extractSafeZipEntries(bytes, limits);
      const candidateEntries = zipEntries.filter((e) => SUPPORTED_EXT_RE.test(e.name));
      if (candidateEntries.length === 0) {
        throw new Error(`ZIP archive "${name}" contains no supported .edi/.x12/.edifact/.txt files`);
      }
      for (const entry of candidateEntries) {
        cumulativeBytes += entry.sizeBytes;
        if (cumulativeBytes > limits.maxTotalUncompressedBytes) {
          throw new Error(`Cumulative document size exceeds ${limits.maxTotalUncompressedBytes} bytes`);
        }
        expandedInputs.push({ name: `${name}:${entry.name}`, bytes: entry.bytes });
      }
    } else {
      if (bytes.byteLength === 0) throw new Error(`File "${name}" is empty`);
      if (bytes.byteLength > limits.maxSingleFileBytes) {
        throw new Error(`File "${name}" exceeds maximum size (${bytes.byteLength} > ${limits.maxSingleFileBytes} bytes)`);
      }
      cumulativeBytes += bytes.byteLength;
      if (cumulativeBytes > limits.maxTotalUncompressedBytes) {
        throw new Error(`Cumulative document size exceeds ${limits.maxTotalUncompressedBytes} bytes`);
      }
      expandedInputs.push({ name, bytes });
    }
  }

  if (expandedInputs.length > limits.proMaxFiles) {
    throw new Error(`Total extracted files (${expandedInputs.length}) exceed limit (${limits.proMaxFiles})`);
  }

  const parseResults = [];
  for (const item of expandedInputs) {
    const text = utf8Decoder.decode(item.bytes);
    const parsed = parseEdi(text, { limits: { maxBytes: limits.maxSingleFileBytes } });
    parsed.sourceFile = item.name;
    parseResults.push(parsed);
  }

  const model = buildExportModel(parseResults);
  const xlsxBytes = await buildXlsxFromParseResults(parseResults, { preset });
  const csvText = documentsToCsv(parseResults, 'lines', { preset });
  const jsonText = documentsToJson(parseResults, { preset });

  const totalDocs = parseResults.reduce((a, r) => a + (r.documents?.length || 0), 0);
  const totalSegments = parseResults.reduce((a, r) => a + (r.sourceSegmentCount || 0), 0);
  const totalUnmapped = parseResults.reduce((a, r) => a + (r.unmappedSegmentCount || 0), 0);
  const totalValidationIssues = parseResults.reduce((a, r) => a + r.documents.reduce((x, d) => x + (d.validationIssues?.length || 0), 0), 0);

  return {
    fileCount: expandedInputs.length,
    documentCount: totalDocs,
    totalSegments,
    totalUnmapped,
    totalValidationIssues,
    parseResults: parseResults.map((r) => ({
      sourceFile: r.sourceFile,
      dialect: r.dialect,
      sourceSegmentCount: r.sourceSegmentCount,
      unmappedSegmentCount: r.unmappedSegmentCount,
      documentCount: r.documentCount,
      documents: r.documents.map((d) => ({
        dialect: d.dialect,
        messageType: d.messageType,
        documentKind: d.documentKind,
        supported: d.supported,
        header: d.header,
        totals: {
          lineCountDeclared: d.totals.lineCountDeclared,
          lineCountActual: d.totals.lineCountActual,
          currency: d.totals.currency || ''
        },
        control: d.control,
        lineItemCount: d.lineItems.length,
        partyCount: d.parties.length,
        unmappedCount: d.unmappedSegments.length,
        validationIssueCount: d.validationIssues.length,
        validationIssues: d.validationIssues,
        unmappedSegments: d.unmappedSegments.slice(0, 200),
        lineItemsPreview: d.lineItems.slice(0, 200).map(({ qtyScaled, unitPriceScaled, lineAmountScaled, ...rest }) => rest),
        parties: d.parties.slice(0, 100)
      }))
    })),
    preview: {
      headers: model.headerRows.slice(0, 100),
      lines: model.lineRows.slice(0, 200),
      unmapped: model.rawRows.slice(0, 200)
    },
    appliedPreset: resolvedCols.presetId,
    appliedPresetName: resolvedCols.presetName,
    csvText,
    jsonText,
    xlsxBytes
  };
}

if (typeof self !== 'undefined' && typeof self.addEventListener === 'function' && typeof process === 'undefined') {
  self.addEventListener('message', async (event) => {
    const { requestId, action, payload } = event.data || {};
    if (action !== 'CONVERT_BATCH') return;
    try {
      const result = await processEdiBatchRequest(payload);
      self.postMessage({ requestId, ok: true, result }, [result.xlsxBytes.buffer]);
    } catch (err) {
      self.postMessage({
        requestId,
        ok: false,
        error: {
          message: err?.message || 'Unexpected conversion error',
          code: err?.code || 'WORKER_ERROR'
        }
      });
    }
  });
}
