import { describe, expect, it } from 'vitest';
import {
  decryptAesGcm,
  decryptBackupEnvelope,
  deriveAesGcmKey,
  encryptAesGcm,
  encryptBackupEnvelope,
  generateRandomToken,
  hashPassword,
  MAX_PBKDF2_ITERATIONS,
  SubDeckBackupEnvelopeSchema,
  type SubDeckBackupPayloadV1,
  sha256Hex,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from '../src/index';

describe('Web Crypto AES-256-GCM', () => {
  it('encrypts and decrypts with v1:<12B-iv>:<ciphertext+tag> envelope', async () => {
    const secret = 'super-secret-app-key-for-subdeck';
    const plaintext = JSON.stringify({ url: 'https://example.com/sub?token=abc', tag: '测试' });
    const envelope = await encryptAesGcm(plaintext, secret);

    const parts = envelope.split(':');
    expect(parts).toHaveLength(3);
    expect(parts[0]).toBe('v1');
    expect(parts[1]?.length).toBe(16); // 12 bytes in unpadded base64url

    const decrypted = await decryptAesGcm(envelope, secret);
    expect(decrypted).toBe(plaintext);

    const cachedKey = await deriveAesGcmKey(secret);
    expect(await decryptAesGcm(envelope, cachedKey)).toBe(plaintext);
  });

  it('fails decryption with wrong secret or tampered ciphertext', async () => {
    const envelope = await encryptAesGcm('hello-world', 'secret-a');
    await expect(decryptAesGcm(envelope, 'secret-b')).rejects.toThrow();

    const parts = envelope.split(':');
    const tampered = `${parts[0]}:${parts[1]}:${parts[2]?.slice(0, -2)}AA`;
    await expect(decryptAesGcm(tampered, 'secret-a')).rejects.toThrow();
  });
});

describe('Web Crypto PBKDF2-SHA256', () => {
  it('hashes and verifies password at 100,000 iterations cap', async () => {
    expect(MAX_PBKDF2_ITERATIONS).toBe(100_000);
    const hash = await hashPassword('CorrectHorseBatteryStaple!');
    expect(hash.startsWith('pbkdf2-sha256$100000$')).toBe(true);

    expect(await verifyPassword('CorrectHorseBatteryStaple!', hash)).toBe(true);
    expect(await verifyPassword('WrongPassword!', hash)).toBe(false);
    expect(
      await verifyPassword('CorrectHorseBatteryStaple!', hash.replace('$100000$', '$100001$')),
    ).toBe(false);
  });

  it('rejects iterations exceeding workerd limit of 100,000', async () => {
    await expect(hashPassword('password123', 100_001)).rejects.toThrow();
    await expect(hashPassword('password123', 0)).rejects.toThrow();
  });
});

describe('Web Crypto HMAC-SHA256 Session & Random Tokens', () => {
  it('signs and verifies session tokens and rejects expired/tampered ones', async () => {
    const now = 1_700_000_000;
    const token = await signSessionToken(
      { sub: 'admin-1', ver: 2, iat: now, exp: now + 3600 },
      'session-secret',
    );

    const valid = await verifySessionToken(token, 'session-secret', now + 100);
    expect(valid).toEqual({ sub: 'admin-1', ver: 2, iat: now, exp: now + 3600 });

    expect(await verifySessionToken(token, 'wrong-secret', now + 100)).toBeNull();
    expect(await verifySessionToken(token, 'session-secret', now + 3600)).toBeNull();

    const [payloadB64, sigB64] = token.split('.');
    expect(
      await verifySessionToken(`${payloadB64}x.${sigB64}`, 'session-secret', now + 100),
    ).toBeNull();
  });

  it('generates 32-byte CSPRNG base64url tokens and SHA-256 hex digests', async () => {
    const t1 = generateRandomToken(32);
    const t2 = generateRandomToken(32);
    expect(t1).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(t2).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(t1).not.toBe(t2);

    const digest = await sha256Hex('abc');
    expect(digest).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('Backup Envelope Encryption / Decryption', () => {
  const samplePayload: SubDeckBackupPayloadV1 = {
    formatVersion: 1,
    exportedAt: 1_700_000_000_000,
    sources: [
      {
        id: 'src-1',
        name: 'Airport A',
        kind: 'subscription',
        url: 'https://example.com/sub',
        useUpstreamProxy: false,
        enabled: true,
        sortOrder: 0,
        syncIntervalMin: 360,
        lastStatus: 'never',
        nodeCount: 0,
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_000,
      },
    ],
    manualNodes: [],
    templates: [],
    profiles: [],
    settings: [],
  };

  it('supports unencrypted envelope roundtrip', async () => {
    const env = await encryptBackupEnvelope(samplePayload);
    expect(env.encrypted).toBe(false);
    const parsed = SubDeckBackupEnvelopeSchema.parse(env);
    const restored = await decryptBackupEnvelope(parsed);
    expect(restored).toEqual(samplePayload);
  });

  it('supports passphrase-encrypted PBKDF2+AES-GCM roundtrip independent of APP_SECRET', async () => {
    const env = await encryptBackupEnvelope(samplePayload, 'migration-passphrase-2026');
    expect(env.encrypted).toBe(true);
    if (!env.encrypted) throw new Error('Expected encrypted envelope');
    expect(env.kdf.alg).toBe('PBKDF2-SHA256');
    expect(env.kdf.iterations).toBe(100_000);
    expect(env.cipher.alg).toBe('AES-256-GCM');

    const restored = await decryptBackupEnvelope(env, 'migration-passphrase-2026');
    expect(restored).toEqual(samplePayload);

    await expect(decryptBackupEnvelope(env)).rejects.toThrow();
    await expect(decryptBackupEnvelope(env, 'wrong-passphrase')).rejects.toThrow();
  });
});
