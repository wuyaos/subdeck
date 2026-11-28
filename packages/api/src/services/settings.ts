import { systemSettings, type DbRuntime } from '@subdeck/db';
import { decryptAesGcm, encryptAesGcm } from '@subdeck/shared/crypto';
import {
  RuleMirrorSchema,
  type RuleMirror,
  type SystemSettingsDto,
  type UpdateSystemSettingsRequest,
} from '@subdeck/shared/models';
import { eq } from 'drizzle-orm';
import { redactProxyUrl } from '../utils/http';

export const SYSTEM_SETTINGS_KEY = 'global';

interface StoredSystemSettingsValue {
  defaultFetchUserAgent?: string;
  upstreamProxyEnabled?: boolean;
  brandingTitle?: string;
  ruleMirror?: RuleMirror;
  ruleMirrorProxyPrefix?: string | null;
}

export interface LoadedSystemSettings {
  dto: SystemSettingsDto;
  upstreamProxyUrl: string | null;
}

const DEFAULT_UA = 'clash-verge/v2.2.3';
const DEFAULT_BRANDING = 'SubDeck';
const DEFAULT_RULE_MIRROR: RuleMirror = 'jsdelivr-testingcf';

export async function loadSystemSettings(
  runtime: DbRuntime,
  appSecret: string,
): Promise<LoadedSystemSettings> {
  const row = await runtime.db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, SYSTEM_SETTINGS_KEY))
    .get();

  if (!row) {
    return {
      dto: {
        defaultFetchUserAgent: DEFAULT_UA,
        upstreamProxyEnabled: false,
        upstreamProxyUrlRedacted: null,
        hasUpstreamProxy: false,
        brandingTitle: DEFAULT_BRANDING,
        ruleMirror: DEFAULT_RULE_MIRROR,
        ruleMirrorProxyPrefix: null,
        updatedAt: 0,
      },
      upstreamProxyUrl: null,
    };
  }

  let parsed: StoredSystemSettingsValue = {};
  try {
    parsed = JSON.parse(row.valueJson) as StoredSystemSettingsValue;
  } catch {
    parsed = {};
  }

  let decryptedProxy: string | null = null;
  if (row.secretEnc) {
    try {
      decryptedProxy = await decryptAesGcm(row.secretEnc, appSecret);
    } catch {
      decryptedProxy = null;
    }
  }

  const parsedMirror = RuleMirrorSchema.safeParse(parsed.ruleMirror);

  return {
    dto: {
      defaultFetchUserAgent: parsed.defaultFetchUserAgent || DEFAULT_UA,
      upstreamProxyEnabled: Boolean(parsed.upstreamProxyEnabled),
      upstreamProxyUrlRedacted: redactProxyUrl(decryptedProxy),
      hasUpstreamProxy: Boolean(decryptedProxy),
      brandingTitle: parsed.brandingTitle || DEFAULT_BRANDING,
      ruleMirror: parsedMirror.success ? parsedMirror.data : DEFAULT_RULE_MIRROR,
      ruleMirrorProxyPrefix: parsed.ruleMirrorProxyPrefix?.trim() || null,
      updatedAt: row.updatedAt,
    },
    upstreamProxyUrl: decryptedProxy,
  };
}

export async function updateSystemSettings(
  runtime: DbRuntime,
  appSecret: string,
  patch: UpdateSystemSettingsRequest,
): Promise<LoadedSystemSettings> {
  const existingRow = await runtime.db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, SYSTEM_SETTINGS_KEY))
    .get();

  let currentValue: StoredSystemSettingsValue = {};
  if (existingRow) {
    try {
      currentValue = JSON.parse(existingRow.valueJson) as StoredSystemSettingsValue;
    } catch {
      currentValue = {};
    }
  }

  const nextValue: StoredSystemSettingsValue = {
    defaultFetchUserAgent:
      patch.defaultFetchUserAgent ?? currentValue.defaultFetchUserAgent ?? DEFAULT_UA,
    upstreamProxyEnabled:
      patch.upstreamProxyEnabled ?? currentValue.upstreamProxyEnabled ?? false,
    brandingTitle: patch.brandingTitle ?? currentValue.brandingTitle ?? DEFAULT_BRANDING,
    ruleMirror: patch.ruleMirror ?? currentValue.ruleMirror ?? DEFAULT_RULE_MIRROR,
    ruleMirrorProxyPrefix:
      patch.ruleMirrorProxyPrefix !== undefined
        ? patch.ruleMirrorProxyPrefix?.trim() || null
        : (currentValue.ruleMirrorProxyPrefix ?? null),
  };

  let nextSecretEnc = existingRow?.secretEnc ?? null;
  if (patch.upstreamProxyUrl !== undefined) {
    nextSecretEnc = patch.upstreamProxyUrl
      ? await encryptAesGcm(patch.upstreamProxyUrl, appSecret)
      : null;
  }

  const now = Date.now();
  const valueJson = JSON.stringify(nextValue);

  if (!existingRow) {
    await runtime.db.insert(systemSettings).values({
      key: SYSTEM_SETTINGS_KEY,
      valueJson,
      secretEnc: nextSecretEnc,
      updatedAt: now,
    });
  } else {
    await runtime.db
      .update(systemSettings)
      .set({
        valueJson,
        secretEnc: nextSecretEnc,
        updatedAt: now,
      })
      .where(eq(systemSettings.key, SYSTEM_SETTINGS_KEY));
  }

  return loadSystemSettings(runtime, appSecret);
}
