import {
  SubDeckBackupEnvelopeSchema,
  SubDeckBackupPayloadV1Schema,
  type SubDeckBackupEnvelope,
  type SubDeckBackupPayloadV1,
} from '../models/dtos';
import {
  base64UrlDecode,
  base64UrlEncode,
  bytesToUtf8,
  getSubtleCrypto,
  utf8ToBytes,
} from './encoding';
import { MAX_PBKDF2_ITERATIONS, derivePbkdf2AesKey } from './pbkdf2';

const BACKUP_SALT_BYTES = 16;
const BACKUP_IV_BYTES = 12;

export async function encryptBackupEnvelope(
  payloadInput: SubDeckBackupPayloadV1,
  passphrase?: string,
): Promise<SubDeckBackupEnvelope> {
  const payload = SubDeckBackupPayloadV1Schema.parse(payloadInput);
  if (!passphrase) {
    return {
      format: 'subdeck-backup',
      version: 1,
      encrypted: false,
      payload,
    };
  }

  const salt = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(BACKUP_SALT_BYTES)));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(BACKUP_IV_BYTES)));
  const key = await derivePbkdf2AesKey(passphrase, salt, MAX_PBKDF2_ITERATIONS);
  const subtle = getSubtleCrypto();
  const ciphertext = await subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    utf8ToBytes(JSON.stringify(payload)),
  );

  return {
    format: 'subdeck-backup',
    version: 1,
    encrypted: true,
    kdf: {
      alg: 'PBKDF2-SHA256',
      iterations: MAX_PBKDF2_ITERATIONS,
      salt: base64UrlEncode(salt),
    },
    cipher: {
      alg: 'AES-256-GCM',
      iv: base64UrlEncode(iv),
    },
    ciphertext: base64UrlEncode(new Uint8Array(ciphertext)),
  };
}

export async function decryptBackupEnvelope(
  envelopeInput: unknown,
  passphrase?: string,
): Promise<SubDeckBackupPayloadV1> {
  const envelope = SubDeckBackupEnvelopeSchema.parse(envelopeInput);
  if (!envelope.encrypted) {
    return envelope.payload;
  }
  if (!passphrase) {
    throw new Error('Passphrase is required to decrypt an encrypted SubDeck backup.');
  }
  const salt = base64UrlDecode(envelope.kdf.salt);
  const iv = base64UrlDecode(envelope.cipher.iv);
  if (iv.length !== BACKUP_IV_BYTES) {
    throw new Error(`Invalid backup AES-GCM IV length: expected ${BACKUP_IV_BYTES} bytes.`);
  }
  const ciphertext = base64UrlDecode(envelope.ciphertext);
  const key = await derivePbkdf2AesKey(passphrase, salt, envelope.kdf.iterations);
  const subtle = getSubtleCrypto();
  const decrypted = await subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext,
  );
  const parsedJson: unknown = JSON.parse(bytesToUtf8(new Uint8Array(decrypted)));
  return SubDeckBackupPayloadV1Schema.parse(parsedJson);
}
