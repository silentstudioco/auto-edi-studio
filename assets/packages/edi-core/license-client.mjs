/**
 * Zero-PII client-side PRO license verification helper.
 * Offline mode (primary): verifies ECDSA P-256 signed keys (SILENTP1.<payload>.<sig>)
 * locally via WebCrypto using the embedded public JWK. No network calls.
 */

export const PUBLIC_LICENSE_VERIFY_JWK = Object.freeze({
  kty: 'EC',
  crv: 'P-256',
  x: 'd70r7jFCNBiNh9WMgOugmDg1mxnp9PKxOsQKPVNmiDM',
  y: 'gx0MQMnPEHZMJm8cPg77ekrzw-fdqRH0SW5JzBEyI-A'
});

export const OFFLINE_KEY_PREFIX = 'SILENTP1';

export const LICENSE_EDITIONS = Object.freeze({
  PRO_LIFETIME: { id: 'PRO_LIFETIME', label: 'Solo Batch PRO', seats: 1 },
  TEAM_5_SEATS: { id: 'TEAM_5_SEATS', label: 'Team Pack (5 Seats)', seats: 5 }
});

export const DEFAULT_LICENSE_CONFIG = Object.freeze({
  productId: 'prod_auto_edi_studio_pro_v1',
  storageKey: 'auto_edi_studio_pro_license_v1',
  publicJwk: PUBLIC_LICENSE_VERIFY_JWK
});

const KEY_FORMAT_RE = /^[A-Za-z0-9._-]{8,1024}$/;
const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder();

export function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(b64u) {
  const norm = String(b64u || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
  const binary = atob(norm + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function validateLicenseKeySyntax(rawKey) {
  const cleaned = String(rawKey ?? '').trim();
  if (!cleaned) return { valid: false, key: '', reason: 'License key is empty' };
  if (!KEY_FORMAT_RE.test(cleaned)) return { valid: false, key: cleaned, reason: 'Invalid license key character set or length' };
  return { valid: true, key: cleaned, reason: null };
}

export async function verifyOfflineSignedLicenseKey(rawKey, options = {}) {
  const cfg = { ...DEFAULT_LICENSE_CONFIG, ...options };
  const cleaned = String(rawKey ?? '').trim();
  const parts = cleaned.split('.');
  if (parts.length !== 3 || parts[0] !== OFFLINE_KEY_PREFIX) {
    return { valid: false, offline: true, reason: 'Not an offline ECDSA license key' };
  }
  const [, payloadB64u, sigB64u] = parts;
  if (!payloadB64u || !sigB64u) return { valid: false, offline: true, reason: 'Malformed offline license key segments' };

  let payloadBytes;
  let sigBytes;
  let payload;
  try {
    payloadBytes = base64UrlToBytes(payloadB64u);
    sigBytes = base64UrlToBytes(sigB64u);
    payload = JSON.parse(utf8Decoder.decode(payloadBytes));
  } catch {
    return { valid: false, offline: true, reason: 'Corrupted license key encoding' };
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload.v !== 1 || payload.p !== cfg.productId) {
    return { valid: false, offline: true, reason: 'License key belongs to a different product' };
  }
  if (payload.exp && Number(payload.exp) < Math.floor(Date.now() / 1000)) {
    return { valid: false, offline: true, reason: 'License key has expired' };
  }

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('WebCrypto API is unavailable in this environment');

  const pubKey = await subtle.importKey(
    'jwk',
    cfg.publicJwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify']
  );
  const signedData = utf8Encoder.encode(`${OFFLINE_KEY_PREFIX}.${payloadB64u}`);
  const sigOk = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pubKey, sigBytes, signedData);
  if (!sigOk) return { valid: false, offline: true, reason: 'Invalid cryptographic license signature' };

  const edition = Object.hasOwn(LICENSE_EDITIONS, payload.ed) ? payload.ed : 'PRO_LIFETIME';
  const seats = Number.isInteger(payload.seats) && payload.seats > 0
    ? payload.seats
    : LICENSE_EDITIONS[edition].seats;
  return {
    valid: true,
    offline: true,
    reason: null,
    productId: payload.p,
    edition,
    editionLabel: LICENSE_EDITIONS[edition].label,
    seats,
    keyId: payload.id || null
  };
}

export async function issueOfflineSignedLicenseKey({
  privateJwk,
  productId = DEFAULT_LICENSE_CONFIG.productId,
  keyId,
  edition = 'PRO_LIFETIME',
  seats,
  expiresAt,
  issuedAt = Math.floor(Date.now() / 1000)
}) {
  if (!privateJwk || !privateJwk.d) {
    throw new Error('Valid ECDSA P-256 privateJwk is required to issue offline license keys');
  }
  const normalizedEdition = Object.hasOwn(LICENSE_EDITIONS, edition) ? edition : 'PRO_LIFETIME';
  const resolvedSeats = Number.isInteger(seats) && seats > 0 ? seats : LICENSE_EDITIONS[normalizedEdition].seats;
  const payloadObj = {
    v: 1,
    p: String(productId),
    ed: normalizedEdition,
    seats: resolvedSeats,
    id: String(keyId || `LK-${issuedAt}`),
    iat: Number(issuedAt)
  };
  if (expiresAt) payloadObj.exp = Number(expiresAt);
  const payloadB64u = bytesToBase64Url(utf8Encoder.encode(JSON.stringify(payloadObj)));
  const signingInput = utf8Encoder.encode(`${OFFLINE_KEY_PREFIX}.${payloadB64u}`);
  const privKey = await globalThis.crypto.subtle.importKey('jwk', privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sigBuf = await globalThis.crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privKey, signingInput);
  const sigB64u = bytesToBase64Url(new Uint8Array(sigBuf));
  return `${OFFLINE_KEY_PREFIX}.${payloadB64u}.${sigB64u}`;
}

export async function verifyProLicenseKey(rawKey, options = {}) {
  const cfg = { ...DEFAULT_LICENSE_CONFIG, ...options };
  const syntax = validateLicenseKeySyntax(rawKey);
  if (!syntax.valid) return { valid: false, reason: syntax.reason };
  if (syntax.key.startsWith(`${OFFLINE_KEY_PREFIX}.`)) {
    return verifyOfflineSignedLicenseKey(syntax.key, cfg);
  }
  return { valid: false, reason: 'Unrecognized key format (expected SILENTP1... offline key)' };
}
