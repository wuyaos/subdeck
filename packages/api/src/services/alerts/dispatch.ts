import { createLogger } from '@subdeck/shared';
import type { AppDeps } from '../../types';
import { writeAuditLog } from '../audit';
import { resolveStore } from './../store';
import { evaluateAlertCandidates } from './evaluate';
import { sendAlertToProvider } from './providers';

export { evaluateAlertCandidates };

const logger = createLogger('subdeck:api:alerts');

/** 告警评估触发点：定时体检结束 / 手动体检 done / 订阅同步完成。 */
export type AlertTrigger = 'scheduled_probe' | 'manual_probe' | 'subscription_sync';

/**
 * 评估候选告警并按 24h（`config.cooldownMs`）同类冷却发送：
 * - 冷却状态存 `system_settings.alert_cooldown_state`（`{ [key]: lastSentEpochMs }`）；
 * - 仅发送成功才写入冷却时间戳，失败不写（下次触发立即重试）；
 * - 冷却读-改-写经 `runtime.runBatch` 原子落库。
 * 异常只记日志，不影响调用方请求。
 */
export async function evaluateAndDispatchAlerts(
  deps: AppDeps,
  trigger: AlertTrigger,
): Promise<void> {
  const store = resolveStore(deps);
  const config = await store.settings.getProbeConfig();
  if (!config.alertWebhookUrl) return;

  const now = Date.now();
  const events = await evaluateAlertCandidates(deps, config, now);
  if (events.length === 0) return;

  const state = await store.settings.getAlertCooldownState();
  const nextState: Record<string, number> = { ...state };
  let stateChanged = false;
  const fetchFn = deps.fetchFn ?? fetch;

  for (const event of events) {
    const lastSent = state[event.key];
    if (typeof lastSent === 'number' && now - lastSent < config.cooldownMs) {
      logger.debug('alert suppressed by cooldown', { key: event.key, trigger });
      continue;
    }
    const result = await sendAlertToProvider(fetchFn, config.alertWebhookUrl, event, {
      allowPrivate: deps.allowPrivateUpstream,
    });
    if (result.ok) {
      nextState[event.key] = now;
      stateChanged = true;
      logger.info('alert sent', { key: event.key, provider: result.provider, trigger });
      await writeAuditLog(deps.dbRuntime, {
        category: 'alert',
        action: `alert.${event.kind}`,
        level: 'warn',
        detail: { key: event.key, title: event.title, provider: result.provider, trigger },
        createdAt: now,
      }).catch(() => undefined);
    } else {
      // 失败不更新冷却：避免告警被静默吞掉 24h。
      logger.warn('alert dispatch failed', { key: event.key, error: result.error, trigger });
      await writeAuditLog(deps.dbRuntime, {
        category: 'alert',
        action: `alert.${event.kind}.failed`,
        level: 'error',
        detail: { key: event.key, title: event.title, error: result.error, trigger },
        createdAt: now,
      }).catch(() => undefined);
    }
  }

  if (stateChanged) {
    await deps.dbRuntime.runBatch([store.settings.saveAlertCooldownState(nextState)]);
  }
}

/**
 * 经 `deps.waitUntil` 后台执行的入口：定时体检结束、手动体检 done（含 aborted 且有结果）、
 * 订阅同步完成后调用。无 `waitUntil` 的宿主直接 fire-and-forget。
 */
export function scheduleAlertEvaluation(deps: AppDeps, trigger: AlertTrigger): void {
  const task = evaluateAndDispatchAlerts(deps, trigger).catch((err: unknown) => {
    logger.warn('alert evaluation failed', {
      trigger,
      error: err instanceof Error ? err.message : String(err),
    });
  });
  if (deps.waitUntil) {
    deps.waitUntil(task);
  } else {
    void task;
  }
}
