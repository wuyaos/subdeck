import { DEFAULT_PROBE_PLUGIN_IDS, ProbeConfigSchema } from '@subdeck/shared';
import { afterEach, describe, expect, it } from 'vitest';
import type { DbRuntime } from '../src';
import {
  ALERT_COOLDOWN_STATE_KEY,
  getAlertCooldownState,
  getProbeConfig,
  getSystemSetting,
  insertSystemSetting,
  listAllSystemSettings,
  PROBE_CONFIG_KEY,
  saveAlertCooldownState,
  saveProbeConfig,
} from '../src';
import { createLocalDbRuntime } from '../src/adapter-local';

describe('settings.repo — probe config & alert cooldown persistence', () => {
  const runtimes: DbRuntime[] = [];
  const open = (): DbRuntime => {
    const runtime = createLocalDbRuntime({ dbPath: ':memory:' });
    runtimes.push(runtime);
    return runtime;
  };

  afterEach(() => {
    while (runtimes.length > 0) {
      runtimes.pop()?.close?.();
    }
  });

  it('getProbeConfig returns schema defaults when no record exists', async () => {
    const rt = open();
    expect(await getProbeConfig(rt)).toEqual(ProbeConfigSchema.parse({}));
    expect(await getProbeConfig(rt)).toMatchObject({
      enabled: true,
      cron: '0 */6 * * *',
      concurrency: 24,
      timeoutMs: 8000,
      enabledPlugins: [...DEFAULT_PROBE_PLUGIN_IDS],
      alertOnExpiryDays: 3,
      alertOnTrafficPercent: 90,
      alertOnDegradation: true,
      minSurvivingNodes: 2,
      cooldownMs: 24 * 60 * 60 * 1000,
    });
  });

  it('saveProbeConfig upserts a single keyed row and persists every field', async () => {
    const rt = open();
    const config = ProbeConfigSchema.parse({
      enabled: false,
      cron: '*/30 * * * *',
      concurrency: 8,
      timeoutMs: 5000,
      enabledPlugins: ['openai'],
      dimensions: ['ai'],
      alertWebhookUrl: 'https://api.telegram.org/bot123:abc/sendMessage?chat_id=42',
      alertOnExpiryDays: 7,
      alertOnTrafficPercent: 95,
      alertOnDegradation: false,
      minSurvivingNodes: 4,
      cooldownMs: 1000,
    });

    await saveProbeConfig(rt, config);
    expect(await getProbeConfig(rt)).toEqual(config);
    expect(await listAllSystemSettings(rt)).toHaveLength(1);
    expect((await getSystemSetting(rt, PROBE_CONFIG_KEY))?.key).toBe(PROBE_CONFIG_KEY);

    // 二次保存：覆盖同一行而不是新增。
    const next = ProbeConfigSchema.parse({ ...config, enabled: true, minSurvivingNodes: 1 });
    await saveProbeConfig(rt, next);
    expect(await getProbeConfig(rt)).toEqual(next);
    expect(await listAllSystemSettings(rt)).toHaveLength(1);
  });

  it('falls back to defaults when the stored value is corrupt or fails schema validation', async () => {
    const rt = open();
    await insertSystemSetting(rt, {
      key: PROBE_CONFIG_KEY,
      valueJson: 'not-json{',
      updatedAt: 1,
    });
    expect(await getProbeConfig(rt)).toEqual(ProbeConfigSchema.parse({}));

    await insertSystemSetting(rt, {
      key: 'other',
      valueJson: '{"enabled":"yes","cron":123}',
      updatedAt: 1,
    });
    expect(await getProbeConfig(rt)).toEqual(ProbeConfigSchema.parse({}));
  });

  it('getAlertCooldownState / saveAlertCooldownState round-trip and replace atomically', async () => {
    const rt = open();
    expect(await getAlertCooldownState(rt)).toEqual({});

    await saveAlertCooldownState(rt, {
      'subscription_expiring:s1': 111,
      'traffic_threshold:s2': 222,
    });
    expect(await getAlertCooldownState(rt)).toEqual({
      'subscription_expiring:s1': 111,
      'traffic_threshold:s2': 222,
    });

    // 整体替换（读-改-写由调用方负责），仍为单行。
    await saveAlertCooldownState(rt, { 'golden_nodes_degraded:p1': 333 });
    expect(await getAlertCooldownState(rt)).toEqual({ 'golden_nodes_degraded:p1': 333 });
    expect(await listAllSystemSettings(rt)).toHaveLength(1);
    expect((await getSystemSetting(rt, ALERT_COOLDOWN_STATE_KEY))?.key).toBe(
      ALERT_COOLDOWN_STATE_KEY,
    );
  });

  it('degrades corrupt cooldown state to {}', async () => {
    const rt = open();
    await insertSystemSetting(rt, {
      key: ALERT_COOLDOWN_STATE_KEY,
      valueJson: '{"k":"NaN", "bad":[1], "ok":5.5}',
      updatedAt: 1,
    });
    expect(await getAlertCooldownState(rt)).toEqual({ ok: 5.5 });
  });

  it('save statements compose inside runtime.runBatch', async () => {
    const rt = open();
    await rt.runBatch([
      saveProbeConfig(rt, ProbeConfigSchema.parse({ cron: '5 5 * * *' })),
      saveAlertCooldownState(rt, { 'subscription_expiring:s9': 42 }),
    ]);
    expect((await getProbeConfig(rt)).cron).toBe('5 5 * * *');
    expect(await getAlertCooldownState(rt)).toEqual({ 'subscription_expiring:s9': 42 });
  });
});
