// Phone numbers for contact matching. Numbers are compared as E.164
// ("+923001234567") and only their SHA-256 hash leaves the phone.

/** "+92" style calling code: plus sign, 1-4 digits, no leading zero. */
export function validCountryCode(code: string): boolean {
  return /^\+[1-9]\d{0,3}$/.test(code.trim());
}

/**
 * Turns a number as typed or stored in a contact into E.164, using the
 * user's own calling code for local numbers. Returns null when it can't be a
 * phone number.
 *   "0300 1234567", "+92"  -> "+923001234567"
 *   "+44 20 7946 0958"     -> "+442079460958"
 *   "0044 20 7946 0958"    -> "+442079460958"
 */
export function normalizePhone(raw: string, countryCode: string): string | null {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, '');
  let e164: string;
  if (trimmed.startsWith('+')) {
    e164 = '+' + digits;
  } else if (digits.startsWith('00')) {
    e164 = '+' + digits.slice(2);
  } else {
    if (!validCountryCode(countryCode)) {
      return null;
    }
    e164 = countryCode.trim() + digits.replace(/^0+/, '');
  }
  return /^\+[1-9]\d{6,14}$/.test(e164) ? e164 : null;
}

// ---------------------------------------------------------------- SHA-256

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8(s: string): number[] {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) {
      out.push(c);
    } else if (c < 0x800) {
      out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    } else if (c < 0x10000) {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    } else {
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
  }
  return out;
}

/** SHA-256 of the UTF-8 bytes of `text`, as lowercase hex (matches Postgres sha256()). */
export function sha256Hex(text: string): string {
  const bytes = utf8(text);
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) {
    bytes.push(0);
  }
  for (let i = 7; i >= 0; i--) {
    bytes.push(i >= 4 ? 0 : (bitLen >>> (i * 8)) & 0xff);
  }
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      const j = off + i * 4;
      w[i] = (bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3];
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i];
      const t2 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c));
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] += a;
    h[1] += b;
    h[2] += c;
    h[3] += d;
    h[4] += e;
    h[5] += f;
    h[6] += g;
    h[7] += hh;
  }
  return Array.from(h, x => x.toString(16).padStart(8, '0')).join('');
}

// ---------------------------------------------------------------- contacts

export type ContactEntry = { name: string; number: string; e164: string; hash: string };

/**
 * One entry per distinct phone number across the address book, sorted by
 * name. Skips numbers that can't be normalized and the user's own number.
 */
export function contactEntries(
  contacts: { name: string; numbers: string[] }[],
  countryCode: string,
  ownE164: string | null,
): ContactEntry[] {
  const seen = new Map<string, ContactEntry>();
  for (const c of contacts) {
    for (const number of c.numbers) {
      const e164 = normalizePhone(number, countryCode);
      if (!e164 || e164 === ownE164 || seen.has(e164)) {
        continue;
      }
      seen.set(e164, { name: c.name.trim() || number, number: number.trim(), e164, hash: sha256Hex(e164) });
    }
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}
