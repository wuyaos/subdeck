import { z } from 'zod';
import {
  base64UrlDecode,
  base64UrlEncode,
  bytesToUtf8,
  constantTimeEqual,
  getSubtleCrypto,
  utf8ToBytes,
  type WebCryptoKey,
} from './encoding';

export const SessionPayloadSchema = z.object({
  sub: z.string().min(1),
  ver: z.number().int().positive(),
  iat: z.number().int().nonnegative(),
  exp: z.number().int().positive(),
});
export type SessionPayload = z.infer<typeof SessionPayloadSchema>;

export async function deriveSessionHmacKey(secret: string | Uint8Array): Promise<WebCryptoKey> {
  const subtle = getSubtleCrypto();
  const raw = typeof secret === 'string' ? utf8ToBytes(secret) : (new Uint8Array(secret) as Uint8Array<ArrayBuffer>);
  return subtle.importKey(
    'raw',
    raw,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

async function resolveHmacKey(secretOrKey: string | Uint8Array | WebCryptoKey): Promise<WebCryptoKey> {
  if (typeof secretOrKey === 'string' || secretOrKey instanceof Uint8Array) {
    return deriveSessionHmacKey(secretOrKey);
  }
  return secretOrKey;
}

export async function signSessionToken(
  payload: SessionPayload,
  secretOrKey: string | Uint8Array | WebCryptoKey,
): Promise<string> {
  const validated = SessionPayloadSchema.parse(payload);
  const payloadB64 = base64UrlEncode(utf8ToBytes(JSON.stringify(validated)));
  const key = await resolveHmacKey(secretOrKey);
  const subtle = getSubtleCrypto();
  const signature = await subtle.sign('HMAC', key, utf8ToBytes(payloadB64));
  return `${payloadB64}.${base64UrlEncode(new Uint8Array(signature))}`;
}

export async function verifySessionToken(
  token: string,
  secretOrKey: string | Uint8Array | WebCryptoKey,
  nowSec: number = Math.floor(Date.now() / 1000),
): Promise<SessionPayload | null> {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1 || token.indexOf('.', dotIdx + 1) !== -1) {
    return null;
  }
  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  try {
    const sigBytes = base64UrlDecode(sigB64);
    const key = await resolveHmacKey(secretOrKey);
    const subtle = getSubtleCrypto();
    const ok = await subtle.verify('HMAC', key, sigBytes, utf8ToBytes(payloadB64));
    if (!ok) return null;
    const parsedJson: unknown = JSON.parse(bytesToUtf8(base64UrlDecode(payloadB64)));
    const parsed = SessionPayloadSchema.safeParse(parsedJson);
    if (!parsed.success) return null;
    if (parsed.data.exp <= nowSec) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

const PROBE_INGEST_HMAC_CONTEXT = 'subdeck:probe-ingest:v1';

/**
 * Derive a dedicated URL-safe Base64 token for external probe ingest endpoints
 * via HMAC-SHA-256(appSecret, "subdeck:probe-ingest:v1") so raw APP_SECRET is never exposed.
 */
export async function deriveProbeIngestToken(appSecret: string): Promise<string> {
  const key = await deriveSessionHmacKey(appSecret);
  const subtle = getSubtleCrypto();
  const mac = await subtle.sign('HMAC', key, utf8ToBytes(PROBE_INGEST_HMAC_CONTEXT));
  return base64UrlEncode(new Uint8Array(mac));
}

/**
 * Constant-time string comparison using UTF-8 byte XOR to avoid timing leaks.
 */
export function constantTimeEqualString(a: string, b: string): boolean {
  return constantTimeEqual(utf8ToBytes(a), utf8ToBytes(b));
}
