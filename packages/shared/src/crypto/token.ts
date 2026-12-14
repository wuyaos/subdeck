import { base64UrlEncode, getSubtleCrypto, utf8ToBytes } from './encoding';

export function generateRandomToken(byteLength = 32): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(byteLength)));
  return base64UrlEncode(bytes);
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const subtle = getSubtleCrypto();
  const data =
    typeof input === 'string'
      ? utf8ToBytes(input)
      : (new Uint8Array(input) as Uint8Array<ArrayBuffer>);
  const digest = await subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += (bytes[i] ?? 0).toString(16).padStart(2, '0');
  }
  return hex;
}

export function generateUuid(): string {
  return globalThis.crypto.randomUUID();
}
