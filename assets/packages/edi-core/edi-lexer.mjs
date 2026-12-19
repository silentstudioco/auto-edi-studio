/**
 * Isomorphic ANSI X12 and UN/EDIFACT lexer.
 * - Detects X12 by ISA fixed-width header.
 * - Detects EDIFACT by UNA service advice or UNB segment.
 * - Preserves segment indices and raw segment text for traceability.
 * - Never drops segments: unknown segments are returned as tokens.
 */

export const DEFAULT_LIMITS = Object.freeze({
  maxBytes: 20 * 1024 * 1024,
  maxSegments: 200_000,
  maxElementsPerSegment: 256,
  maxComponentsPerElement: 64
});

function toText(input) {
  if (typeof input === 'string') return input;
  if (input instanceof Uint8Array) return new TextDecoder('utf-8', { fatal: false }).decode(input);
  if (input instanceof ArrayBuffer) return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(input));
  return String(input ?? '');
}

function stripBom(text) {
  return text && text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function assertSize(text, limits) {
  const byteLen = new TextEncoder().encode(text).byteLength;
  if (byteLen === 0) throw new Error('EDI input is empty');
  if (byteLen > limits.maxBytes) {
    throw new Error(`EDI input exceeds maximum allowed size (${byteLen} > ${limits.maxBytes} bytes)`);
  }
  return byteLen;
}

function escapeRegexChar(ch) {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function decodeWithRelease(text, releaseChar) {
  if (!text) return '';
  if (!releaseChar || !text.includes(releaseChar)) return text;
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === releaseChar && i + 1 < text.length) {
      // release escapes next char (delimiter or release itself)
      out += text[i + 1];
      i++;
      continue;
    }
    out += ch;
  }
  return out;
}

function splitByDelimiter(text, delimiter, releaseChar, maxParts) {
  const parts = [];
  let current = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (releaseChar && ch === releaseChar && i + 1 < text.length) {
      // keep release sequence for later decode so component/element splitting is consistent
      current += ch;
      current += text[i + 1];
      i++;
      continue;
    }
    if (ch === delimiter) {
      parts.push(current);
      current = '';
      if (maxParts && parts.length >= maxParts) {
        // push remainder as last part
        parts.push(text.slice(i + 1));
        return parts;
      }
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

function normalizeSegmentRaw(raw) {
  // remove trailing CR/LF around segment, keep internal content intact
  return raw.replace(/\r?\n?$/, '');
}

export function detectDialect(text) {
  const t = stripBom(String(text || '')).trimStart();
  if (t.startsWith('ISA') && t.length >= 106) return 'X12';
  if (t.startsWith('UNA') && t.length >= 9) return 'EDIFACT';
  if (t.startsWith('UNB')) return 'EDIFACT';
  // fallback: look for common tags
  if (/(^|\n|\r)ISA[*|]/.test(t)) return 'X12';
  if (/(^|\n|\r)UNB[+]/.test(t)) return 'EDIFACT';
  return null;
}

function parseUna(text) {
  // UNA is 6 chars after "UNA": component, element, decimal, release, reserved, segment terminator
  // Example: UNA:+.? '
  const idx = text.indexOf('UNA');
  if (idx === -1) return null;
  const s = text.slice(idx + 3);
  if (s.length < 6) {
    throw new Error('Malformed UNA service string advice');
  }
  return {
    componentSeparator: s[0],
    elementSeparator: s[1],
    decimalNotation: s[2],
    releaseChar: s[3] === ' ' ? null : s[3],
    segmentTerminator: s[5],
    unaLength: (idx + 3 + 6)
  };
}

function detectEdifactDelimiters(text) {
  const una = parseUna(text);
  if (una) return { ...una, usedUna: true };

  // No UNA: derive from UNB segment. Default separators per UN/EDIFACT syntax:
  // component ':', element '+', decimal '.', release '?', segment terminator "'"
  // But segment terminator can be newline in some files; try to detect.
  const t = text.trimStart();
  let segTerm = "'";
  const unbIdx = t.indexOf('UNB');
  if (unbIdx !== -1) {
    // scan forward for a plausible terminator: ' or \n
    for (let i = unbIdx; i < t.length; i++) {
      const ch = t[i];
      if (ch === "'") { segTerm = "'"; break; }
      if (ch === '\n') { segTerm = '\n'; break; }
    }
  } else {
    if (t.includes("'")) segTerm = "'";
    else if (t.includes('\n')) segTerm = '\n';
  }
  return {
    componentSeparator: ':',
    elementSeparator: '+',
    decimalNotation: '.',
    releaseChar: '?',
    segmentTerminator: segTerm,
    usedUna: false,
    unaLength: 0
  };
}

function parseX12Delimiters(text) {
  const t = stripBom(text);
  const start = t.indexOf('ISA');
  if (start === -1 || t.length < start + 106) {
    throw new Error('Invalid X12: missing ISA header (requires fixed-width 106 chars)');
  }
  const elementSeparator = t[start + 3];
  // ISA16 (component/sub-element separator) is the single char at index 104 from ISA start (0-based).
  // Segment terminator immediately follows at index 105.
  const componentSeparator = t[start + 104];
  let segmentTerminator = t[start + 105];
  if (segmentTerminator === '\r') {
    // handle CRLF
    segmentTerminator = '\r';
  }
  if (!elementSeparator || !componentSeparator || !segmentTerminator) {
    throw new Error('Invalid X12 ISA delimiters');
  }
  // repetition separator (ISA11) in 5010; not required for 850/810/997 MVP but record it
  const repetitionSeparator = t[start + 82];
  return {
    elementSeparator,
    componentSeparator,
    segmentTerminator,
    repetitionSeparator: repetitionSeparator && repetitionSeparator !== 'U' ? repetitionSeparator : null,
    releaseChar: null,
    decimalNotation: '.'
  };
}

function splitSegments(text, segmentTerminator, releaseChar) {
  const segments = [];
  let current = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (releaseChar && ch === releaseChar && i + 1 < text.length) {
      current += ch;
      current += text[i + 1];
      i++;
      continue;
    }
    if (ch === segmentTerminator) {
      const raw = current;
      // consume a single LF after CR if CR was terminator
      let consumed = 0;
      if (segmentTerminator === '\r' && text[i + 1] === '\n') {
        consumed = 1;
      }
      // For newline terminator, nothing extra. For normal terminator, also swallow trailing CRLF
      if (segmentTerminator !== '\n' && segmentTerminator !== '\r') {
        if (text[i + 1] === '\r' && text[i + 2] === '\n') {
          // keep line break out of next segment
          i += 2;
        } else if (text[i + 1] === '\n' || text[i + 1] === '\r') {
          i += 1;
        }
      } else if (consumed) {
        i += consumed;
      }
      const trimmed = raw.trim();
      if (trimmed) {
        segments.push(trimmed);
      }
      current = '';
      continue;
    }
    // skip standalone CR/LF when terminator is something else
    if ((ch === '\n' || ch === '\r') && segmentTerminator !== '\n' && segmentTerminator !== '\r') {
      // treat as whitespace between segments
      if (!current.trim()) {
        current = '';
        continue;
      }
      // if newline appears mid-segment in a malformed file, keep it as space
      current += ' ';
      continue;
    }
    current += ch;
  }
  const tail = current.trim();
  if (tail) segments.push(tail);
  return segments;
}

function parseSegment(raw, dialect, delimiters, limits) {
  const { elementSeparator, componentSeparator, releaseChar } = delimiters;
  const parts = splitByDelimiter(raw, elementSeparator, releaseChar, limits.maxElementsPerSegment + 2);
  const tag = (parts[0] || '').trim();
  if (!tag) return null;
  const elements = [];
  for (let i = 1; i < parts.length; i++) {
    const rawEl = parts[i] ?? '';
    const compsRaw = splitByDelimiter(rawEl, componentSeparator, releaseChar, limits.maxComponentsPerElement + 2);
    const components = compsRaw.map((c) => decodeWithRelease(c, releaseChar));
    elements.push({
      raw: decodeWithRelease(rawEl, releaseChar),
      components
    });
  }
  return { tag, elements, raw };
}

export function lexEdi(input, customLimits = {}) {
  const limits = { ...DEFAULT_LIMITS, ...customLimits };
  const text0 = stripBom(toText(input));
  assertSize(text0, limits);
  const dialect = detectDialect(text0);
  if (!dialect) {
    throw new Error('Unsupported or unrecognized EDI format (expected ANSI X12 ISA or UN/EDIFACT UNB/UNA)');
  }

  let delimiters;
  let body = text0;
  if (dialect === 'X12') {
    delimiters = parseX12Delimiters(text0);
    // trim before ISA if any junk
    const isaIdx = text0.indexOf('ISA');
    body = text0.slice(isaIdx);
  } else {
    delimiters = detectEdifactDelimiters(text0);
    // strip UNA prefix from body for segment splitting but keep knowledge of UNA
    if (delimiters.usedUna) {
      body = text0.slice(delimiters.unaLength);
    } else {
      body = text0.trimStart();
    }
  }

  const rawSegments = splitSegments(body, delimiters.segmentTerminator, delimiters.releaseChar);
  if (rawSegments.length === 0) {
    throw new Error('No EDI segments found');
  }
  if (rawSegments.length > limits.maxSegments) {
    throw new Error(`EDI segment count exceeds limit (${rawSegments.length} > ${limits.maxSegments})`);
  }

  const segments = [];
  for (let i = 0; i < rawSegments.length; i++) {
    const raw = normalizeSegmentRaw(rawSegments[i]);
    if (!raw) continue;
    const seg = parseSegment(raw, dialect, delimiters, limits);
    if (!seg) continue;
    segments.push({
      index: segments.length + 1, // 1-based source segment index for traceability
      tag: seg.tag,
      elements: seg.elements,
      raw
    });
  }

  return {
    dialect,
    delimiters: {
      element: delimiters.elementSeparator,
      component: delimiters.componentSeparator,
      segment: delimiters.segmentTerminator,
      release: delimiters.releaseChar || null,
      decimal: delimiters.decimalNotation || '.',
      repetition: delimiters.repetitionSeparator || null
    },
    segments
  };
}

export function getElement(segment, position) {
  // position is 1-based for EDI element (element 1 = first after tag)
  const el = segment.elements[position - 1];
  if (!el) return '';
  return el.components[0] ?? el.raw ?? '';
}

export function getComponent(segment, position, componentIndex) {
  const el = segment.elements[position - 1];
  if (!el) return '';
  return el.components[componentIndex - 1] ?? '';
}

export function getElementRaw(segment, position) {
  const el = segment.elements[position - 1];
  if (!el) return '';
  return el.raw ?? '';
}

export function getComponents(segment, position) {
  const el = segment.elements[position - 1];
  if (!el) return [];
  return el.components.slice();
}
