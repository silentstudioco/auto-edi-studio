/**
 * Exact decimal arithmetic using BigInt. Zero floating-point operations.
 * Handles X12/EDIFACT decimal notation (dot or comma) and preserves precision.
 */

const DECIMAL_PATTERN = /^([+-])?(\d+)(?:[.,](\d*))?$/;

export function parseScaledBigInt(raw, scaleDecimals = 6) {
  if (typeof raw === 'bigint') return raw;
  if (typeof raw === 'number') {
    throw new Error('Floating-point numbers are forbidden for monetary values; pass string or BigInt');
  }
  const cleaned = String(raw ?? '').trim().replace(/\s+/g, '');
  if (!cleaned) {
    throw new Error('Empty numeric value');
  }
  // reject thousands separators / ambiguous multi-separator forms like 1.234,56
  if (/[.,].*[.,]/.test(cleaned)) {
    throw new Error(`Ambiguous separators in numeric value: "${cleaned.slice(0, 40)}"`);
  }
  const match = DECIMAL_PATTERN.exec(cleaned);
  if (!match) {
    throw new Error(`Invalid numeric format: "${String(raw).slice(0, 40)}"`);
  }

  const sign = match[1] === '-' ? -1n : 1n;
  const whole = BigInt(match[2]);
  const fracRaw = match[3] || '';

  if (scaleDecimals <= 0) {
    if (fracRaw && !/^0+$/.test(fracRaw)) {
      throw new Error(`Unexpected fractional digits for 0-decimal value: "${cleaned}"`);
    }
    return sign * whole;
  }

  const factor = 10n ** BigInt(scaleDecimals);
  if (fracRaw.length <= scaleDecimals) {
    const padded = fracRaw.padEnd(scaleDecimals, '0');
    const frac = padded ? BigInt(padded) : 0n;
    return sign * (whole * factor + frac);
  }

  // round half up for over-precision (e.g. price with 4 decimals in 6-scale)
  const head = fracRaw.slice(0, scaleDecimals);
  let absVal = whole * factor + BigInt(head || '0');
  if (fracRaw[scaleDecimals] >= '5') {
    absVal += 1n;
  }
  return sign * absVal;
}

export function formatScaledBigInt(value, scaleDecimals = 6, { decimalSeparator = '.', trimTrailingZeros = true, minDecimals = 0 } = {}) {
  const val = BigInt(value);
  const sign = val < 0n ? '-' : '';
  const abs = val < 0n ? -val : val;
  if (scaleDecimals <= 0) return `${sign}${abs.toString()}`;
  const factor = 10n ** BigInt(scaleDecimals);
  const whole = abs / factor;
  const frac = (abs % factor).toString().padStart(scaleDecimals, '0');
  let outFrac = frac;
  if (trimTrailingZeros) {
    outFrac = outFrac.replace(/0+$/, '');
    if (outFrac.length < minDecimals) outFrac = outFrac.padEnd(minDecimals, '0');
  }
  if (!outFrac) return `${sign}${whole.toString()}`;
  return `${sign}${whole.toString()}${decimalSeparator}${outFrac}`;
}

export function addScaled(a, b) {
  return BigInt(a) + BigInt(b);
}

export function multiplyScaled(amountScaled, qtyScaled, scaleDecimals = 6) {
  const factor = 10n ** BigInt(scaleDecimals);
  const product = BigInt(amountScaled) * BigInt(qtyScaled);
  const sign = product < 0n ? -1n : 1n;
  const abs = product < 0n ? -product : product;
  const quot = abs / factor;
  const rem = abs % factor;
  // round half up
  return sign * (rem >= factor / 2n ? quot + 1n : quot);
}

export function absScaled(v) {
  const x = BigInt(v);
  return x < 0n ? -x : x;
}

export function isZeroScaled(v) {
  return BigInt(v) === 0n;
}
