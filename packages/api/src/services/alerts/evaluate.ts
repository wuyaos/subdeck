import type { SourceRow } from '@subdeck/db';
import type { ProbeConfig } from '@subdeck/shared';
import type { AlertEvent, AppDeps } from '../../types';
import { gatherNodesForCompile } from '../compile';
import { loadNodeHealthMap } from './../probes/store';
import { dedupeProbeTargets } from '../probes/targets';
import { resolveStore } from './../store';

/** 前端 `formatExpiry` 同款启发式：>1e12 视为 epoch ms，否则为秒。 */
function toExpireMs(raw: number): number {
  return raw > 1e12 ? raw : raw * 1000;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 「主力策略组 / 黄金节点」定义（P2-B 契约，模型中无对应字段，此处为任务约定）：
 * - 主力 Profile = `profiles.enabled = 1` 中 `lastAccessAt` 最大者（并列取 createdAt 最早；
 *   全部未访问过则跳过评估）。
 * - 主力节点池 = 该 Profile 节点来源（sourceIdsJson + 手动节点规则）在最新体检中的节点。
 * - 黄金节点 = 池内 `alive = 1 AND is_native_ip = 1`（与 IR ProxyGroupSpec.qualitySort.
 *   prioritizeResidential 同义：原生 IP 视为高存活价值节点）。
 * - 仅当池内存在 checkedAt 在 24h 内的体检数据时才评估，避免冷启动误报。
 */
/**
 * 收集当前应触发的告警候选（不去重冷却，由 dispatch 负责）：
 * - `subscription_expiring:<sourceId>`：启用订阅 userinfoExpire>0 且剩余天数 ≤ alertOnExpiryDays（含已过期）；
 * - `traffic_threshold:<sourceId>`：total>0 且 (upload+download)/total ≥ alertOnTrafficPercent%；
 * - `golden_nodes_degraded:<profileId>`：主力 Profile 节点池内黄金节点 < minSurvivingNodes。
 */
export async function evaluateAlertCandidates(
  deps: AppDeps,
  config: ProbeConfig,
  now: number,
): Promise<AlertEvent[]> {
  if (!config.alertWebhookUrl) return [];

  const store = resolveStore(deps);
  const events: AlertEvent[] = [];

  const allSources = await store.sources.listSources();
  for (const source of allSources) {
    if (source.enabled !== 1) continue;
    evaluateSourceAlerts(source, config, now, events);
  }

  if (config.alertOnDegradation) {
    const golden = await evaluateGoldenNodes(deps, config, now);
    if (golden) events.push(golden);
  }

  return events;
}

/** 订阅到期 + 流量阈值两类检测（同一 source 各自独立 key，互不共享冷却）。 */
function evaluateSourceAlerts(
  source: SourceRow,
  config: ProbeConfig,
  now: number,
  out: AlertEvent[],
): void {
  const {
    userinfoUpload: upload,
    userinfoDownload: download,
    userinfoTotal: total,
    userinfoExpire: expire,
  } = source;

  if (expire !== null && expire > 0) {
    const expireMs = toExpireMs(expire);
    const daysLeft = Math.ceil((expireMs - now) / DAY_MS);
    if (daysLeft <= config.alertOnExpiryDays) {
      const when =
        daysLeft < 0
          ? `已过期 ${Math.abs(daysLeft)} 天`
          : daysLeft === 0
            ? '今日到期'
            : `剩余 ${daysLeft} 天`;
      out.push({
        kind: 'subscription_expiring',
        key: `subscription_expiring:${source.id}`,
        title: '订阅即将到期',
        message: `订阅「${source.name}」${when}（${new Date(expireMs).toLocaleDateString('zh-CN')}）。`,
        firedAt: now,
      });
    }
  }

  if (total !== null && total > 0 && upload !== null && download !== null) {
    const usedPercent = Math.round(((upload + download) / total) * 100);
    if (usedPercent >= config.alertOnTrafficPercent) {
      out.push({
        kind: 'traffic_threshold',
        key: `traffic_threshold:${source.id}`,
        title: '订阅流量逼近上限',
        message: `订阅「${source.name}」已用流量约 ${usedPercent}%（阈值 ${config.alertOnTrafficPercent}%）。`,
        firedAt: now,
      });
    }
  }
}

/** 黄金节点降级检测；见文件头「主力策略组 / 黄金节点」定义。 */
async function evaluateGoldenNodes(
  deps: AppDeps,
  config: ProbeConfig,
  now: number,
): Promise<AlertEvent | null> {
  const store = resolveStore(deps);
  const allProfiles = await store.profiles.listAllProfiles();
  const accessed = allProfiles.filter((p) => p.enabled === 1 && p.lastAccessAt !== null);
  if (accessed.length === 0) return null;

  let primary = accessed[0]!;
  for (const candidate of accessed) {
    const cLast = candidate.lastAccessAt ?? 0;
    const pLast = primary.lastAccessAt ?? 0;
    if (cLast > pLast || (cLast === pLast && candidate.createdAt < primary.createdAt)) {
      primary = candidate;
    }
  }

  const sourceIds = parseJsonArray(primary.sourceIdsJson);
  const manualNodeIds = parseJsonArray(primary.manualNodeIdsJson);
  const gathered = await gatherNodesForCompile(deps, {
    sourceIds,
    includeAllManualNodes: primary.includeAllManualNodes === 1,
    manualNodeIds,
  });
  const targets = dedupeProbeTargets(gathered.nodes);
  if (targets.length === 0) return null;

  const healthMap = await loadNodeHealthMap(deps.dbRuntime);
  const freshCutoff = now - DAY_MS;
  let goldenCount = 0;
  let poolSize = 0;
  let hasFreshData = false;
  for (const target of targets) {
    const health = healthMap.get(target.dedupKey);
    if (!health) continue;
    poolSize += 1;
    if (health.checkedAt >= freshCutoff) hasFreshData = true;
    if (health.alive && health.isNativeIp) goldenCount += 1;
  }
  // 冷启动保护：池内没有任何 24h 内的体检数据时不评估。
  if (poolSize === 0 || !hasFreshData) return null;

  if (goldenCount >= config.minSurvivingNodes) return null;
  return {
    kind: 'golden_nodes_degraded',
    key: `golden_nodes_degraded:${primary.id}`,
    title: '主力节点池降级',
    message: `主力 Profile「${primary.name}」存活黄金节点（原生 IP）仅剩 ${goldenCount} 个，低于阈值 ${config.minSurvivingNodes}（池内已体检 ${poolSize} 个）。`,
    firedAt: now,
  };
}

function parseJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}
