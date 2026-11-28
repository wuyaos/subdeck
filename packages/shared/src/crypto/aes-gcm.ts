import {
  base64UrlDecode,
  base64UrlEncode,
  bytesToUtf8,
  getSubtleCrypto,
  utf8ToBytes,
  type WebCryptoKey,
} from './encoding';

const AES_GCM_PREFIX = 'v1';
const AES_GCM_IV_BYTES = 12;

export async function deriveAesGcmKey(secret: string | Uint8Array): Promise<WebCryptoKey> {
  const subtle = getSubtleCrypto();
  const raw = typeof secret === 'string' ? utf8ToBytes(secret) : (new Uint8Array(secret) as Uint8Array<ArrayBuffer>);
  const digest = await subtle.digest('SHA-256', raw);
  return subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function resolveAesKey(secretOrKey: string | Uint8Array | WebCryptoKey): Promise<WebCryptoKey> {
  if (typeof secretOrKey === 'string' || secretOrKey instanceof Uint8Array) {
    return deriveAesGcmKey(secretOrKey);
  }
  return secretOrKey;
}

export async function encryptAesGcm(
  plaintext: string,
  secretOrKey: string | Uint8Array | WebCryptoKey,
): Promise<string> {
  const subtle = getSubtleCrypto();
  const key = await resolveAesKey(secretOrKey);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(AES_GCM_IV_BYTES)));
  const encrypted = await subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    utf8ToBytes(plaintext),
  );
  return `${AES_GCM_PREFIX}:${base64UrlEncode(iv)}:${base64UrlEncode(new Uint8Array(encrypted))}`;
}

export async function decryptAesGcm(
  envelope: string,
  secretOrKey: string | Uint8Array | WebCryptoKey,
): Promise<string> {
  const parts = envelope.split(':');
  if (parts.length !== 3 || parts[0] !== AES_GCM_PREFIX || !parts[1] || !parts[2]) {
    throw new Error('Invalid AES-GCM envelope format.');
  }
  const iv = base64UrlDecode(parts[1]);
  if (iv.length !== AES_GCM_IV_BYTES) {
    throw new Error(`Invalid AES-GCM IV length: expected ${AES_GCM_IV_BYTES} bytes.`);
  }
  const ciphertext = base64UrlDecode(parts[2]);
  const subtle = getSubtleCrypto();
  const key = await resolveAesKey(secretOrKey);
  const decrypted = await subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext,
  );
  return bytesToUtf8(new Uint8Array(decrypted));
}
