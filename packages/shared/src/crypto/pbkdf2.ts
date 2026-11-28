import {
  base64UrlDecode,
  base64UrlEncode,
  constantTimeEqual,
  getSubtleCrypto,
  utf8ToBytes,
  type WebCryptoKey,
} from './encoding';

/**
 * Cloudflare Workers (`workerd`) caps PBKDF2 iterations at 100,000.
 */
export const MAX_PBKDF2_ITERATIONS = 100_000;
const PBKDF2_HASH_PREFIX = 'pbkdf2-sha256';
const PBKDF2_SALT_BYTES = 16;
const PBKDF2_DERIVED_BYTES = 32;

function assertValidIterations(iterations: number): void {
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > MAX_PBKDF2_ITERATIONS) {
    throw new Error(`PBKDF2 iterations must be an integer between 1 and ${MAX_PBKDF2_ITERATIONS}.`);
  }
}

async function derivePbkdf2Bits(
  secret: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<Uint8Array<ArrayBuffer>> {
  assertValidIterations(iterations);
  const subtle = getSubtleCrypto();
  const baseKey = await subtle.importKey(
    'raw',
    utf8ToBytes(secret),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    PBKDF2_DERIVED_BYTES * 8,
  );
  return new Uint8Array(bits);
}

export async function derivePbkdf2AesKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number = MAX_PBKDF2_ITERATIONS,
): Promise<WebCryptoKey> {
  assertValidIterations(iterations);
  const subtle = getSubtleCrypto();
  const baseKey = await subtle.importKey(
    'raw',
    utf8ToBytes(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function hashPassword(
  password: string,
  iterations: number = MAX_PBKDF2_ITERATIONS,
): Promise<string> {
  assertValidIterations(iterations);
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(PBKDF2_SALT_BYTES)));
  const derived = await derivePbkdf2Bits(password, salt, iterations);
  return `${PBKDF2_HASH_PREFIX}$${iterations}$${base64UrlEncode(salt)}$${base64UrlEncode(derived)}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== PBKDF2_HASH_PREFIX) {
    return false;
  }
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > MAX_PBKDF2_ITERATIONS) {
    return false;
  }
  if (!parts[2] || !parts[3]) {
    return false;
  }
  try {
    const salt = base64UrlDecode(parts[2]);
    const expected = base64UrlDecode(parts[3]);
    const actual = await derivePbkdf2Bits(password, salt, iterations);
    return constantTimeEqual(actual, expected);
  } catch {
    return false;
  }
}
