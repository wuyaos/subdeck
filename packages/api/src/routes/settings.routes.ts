import {
  InPlaceCleaningConfigSchema,
  ProbeConfigSchema,
  UpdateInPlaceCleaningConfigSchema,
} from '@subdeck/shared';
import { Cron } from 'croner';
import { Hono } from 'hono';
import { ApiError, parseJsonBody } from '../middleware/error';
import { sendAlertToProvider } from '../services/alerts/providers';
import { writeAuditLog } from '../services/audit';
import { resolveStore } from '../services/store';
import type { AlertEvent, AppDeps, AppHonoEnv, ProbeConfig, TestWebhookResponse } from '../types';

/**
 * 持久化体检/告警配置的读取形状：`nextRunAt` 优先取宿主 scheduler 的实时值，
 * 无 scheduler（server-cf）时用 paused Cron 纯预览，不触发任何任务。
 */
function describeProbeScheduler(deps: AppDeps, config: ProbeConfig) {
  return {
    config,
    nextRunAt: deps.probeScheduler
      ? deps.probeScheduler.nextRunAt()
      : previewNextRunAt(config.cron),
    schedulerSupported: Boolean(deps.probeScheduler),
    schedulerActive: deps.probeScheduler ? deps.probeScheduler.isActive() : false,
  };
}

function previewNextRunAt(cron: string): number | null {
  try {
    return new Cron(cron, { paused: true }).nextRun()?.getTime() ?? null;
  } catch {
    return null;
  }
}

export function createSettingsRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();

  router.get('/probe', async (c) => {
    const config = await resolveStore(deps).settings.getProbeConfig();
    return c.json(describeProbeScheduler(deps, config));
  });

  router.put('/probe', async (c) => {
    const config = ProbeConfigSchema.parse(await parseJsonBody(c));

    // 形状由 Zod 保证；cron 语法用 croner 实例化校验（paused 不触发任务）。
    try {
      new Cron(config.cron, { paused: true });
    } catch {
      throw new ApiError(400, '无效的 Cron 表达式', 'INVALID_CRON');
    }

    const store = resolveStore(deps);
    await deps.dbRuntime.runBatch([store.settings.saveProbeConfig(config)]);

    // 热更新：宿主 scheduler 即刻应用新配置，无需重启进程。
    deps.probeScheduler?.apply(config);
    deps.onProbeConfigChanged?.(config);

    return c.json(describeProbeScheduler(deps, config));
  });

  /**
   * 测试告警通道：发送 kind='test' 告警，不写冷却状态、不改持久化配置。
   * 通道按 URL 自适应识别（telegram / bark / 通用 Webhook / 未识别）。
   */
  router.post('/probe/test-webhook', async (c) => {
    const body = (await parseJsonBody(c)) as { webhookUrl?: unknown };
    const config = await resolveStore(deps).settings.getProbeConfig();
    const url =
      typeof body.webhookUrl === 'string' && body.webhookUrl.trim().length > 0
        ? body.webhookUrl.trim()
        : config.alertWebhookUrl;

    if (!url) {
      const empty: TestWebhookResponse = {
        ok: false,
        provider: 'none',
        error: '未配置 Webhook URL',
      };
      return c.json(empty);
    }

    const event: AlertEvent = {
      kind: 'test',
      key: 'test',
      title: 'SubDeck 测试告警',
      message: `这是一条测试告警（${new Date().toLocaleString('zh-CN')}）。收到即说明告警通道可用。`,
      firedAt: Date.now(),
    };
    return c.json(
      await sendAlertToProvider(deps.fetchFn ?? fetch, url, event, {
        allowPrivate: deps.allowPrivateUpstream,
      }),
    );
  });

  router.get('/cleaning', async (c) => {
    const meta = await resolveStore(deps).settings.getCleaningConfigWithMeta();
    return c.json(meta);
  });

  router.put('/cleaning', async (c) => {
    const parsed = InPlaceCleaningConfigSchema.parse(await parseJsonBody(c));
    const store = resolveStore(deps);
    const now = Date.now();
    await store.settings.saveCleaningConfig(parsed, now);
    await writeAuditLog(deps.dbRuntime, {
      category: 'system',
      action: 'cleaning.update',
      level: 'info',
      detail: {
        stripInfoNodes: parsed.stripInfoNodes,
        stripDeadNodes: parsed.stripDeadNodes,
        dedupIp: parsed.dedupIp,
        maxRate: parsed.maxRate,
        renameStyle: parsed.renameStyle,
      },
      createdAt: now,
    });
    return c.json({ config: parsed, updatedAt: now });
  });

  router.patch('/cleaning', async (c) => {
    const patch = UpdateInPlaceCleaningConfigSchema.parse(await parseJsonBody(c));
    const store = resolveStore(deps);
    const current = await store.settings.getCleaningConfig();
    const merged = InPlaceCleaningConfigSchema.parse({ ...current, ...patch });
    const now = Date.now();
    await store.settings.saveCleaningConfig(merged, now);
    await writeAuditLog(deps.dbRuntime, {
      category: 'system',
      action: 'cleaning.update',
      level: 'info',
      detail: patch,
      createdAt: now,
    });
    return c.json({ config: merged, updatedAt: now });
  });

  return router;
}
