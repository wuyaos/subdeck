import { validateTemplateIR } from '@subdeck/engine';
import {
  BUILTIN_CLEANING_PRESETS,
  type CustomRule,
  CustomRuleSchema,
  DEFAULT_PROBE_PLUGIN_IDS,
  InPlaceCleaningConfigSchema,
  MultiPortPackIdSchema,
  type NodeMatcher,
  type PlatformFilter,
  type PlatformRole,
  type PortBinding,
  type ProfileTarget,
  type ProxyGroupSpec,
  ProxyGroupSpecSchema,
  type QueryOverrides,
  type RelayGroupSpec,
  RuleOrderEntrySchema,
  type RuleSetBinding,
  RuleSetBindingSchema,
  type TargetFormat,
  TargetFormatSchema,
  type TargetRef,
  TargetRefSchema,
  type TemplateIRv1,
  TemplateIRv1Schema,
  UpdateInPlaceCleaningConfigSchema,
} from '@subdeck/shared';
import { CreateSourceRequestSchema } from '@subdeck/shared/models';
import { RULESET_CATALOG_BY_ID, toRuleSetBinding } from '@subdeck/shared/presets';
import { ApiError } from '../../middleware/error';
import type { AppDeps } from '../../types';
import { parseJsonArray, parseJsonObject } from '../../utils/http';
import { scheduleAlertEvaluation } from '../alerts/dispatch';
import { writeAuditLog } from '../audit';
import { exportGlobalConfigV3, importGlobalConfigV3 } from '../backup/config-v3.service';
import { gatherNodesForCompile } from '../compile';
import { importManualNodesFromUri, listManualNodes } from '../manual-nodes.service';
import { inspectCleanedNodes } from '../nodes-inspect.service';
import { createNodePool, deleteNodePool, listNodePools, updateNodePool } from '../pools.service';
import { createDbIpCachePort } from '../probes/ip-cache';
import {
  persistProbeResults,
  registerActiveRun,
  releaseProbeLock,
  tryAcquireProbeLock,
  unregisterActiveRun,
} from '../probes/store';
import { attachRelayDialersForProbing, dedupeProbeTargets } from '../probes/targets';
import {
  createProfile,
  deleteProfile,
  listProfiles,
  rotateProfileToken,
  updateProfile,
} from '../profiles.service';
import { createSource, listSources, updateSource } from '../sources/source-crud.service';
import { syncAllEnabledSources, syncSourcesWithConcurrency } from '../sources/sync.service';
import { resolveStore } from '../store';
import { resolveProfilePlatform } from '../subscription/profile-platform';
import { listAuditLogItems } from '../system.service';
import {
  cloneTemplate,
  getTemplate,
  importTemplate,
  listTemplates,
  resetBuiltinTemplate,
  updateTemplate,
} from '../templates/template-crud.service';

import { exportTemplate } from '../templates/template-export.service';
import {
  previewTemplate,
  previewTemplateRulesFlat,
  simulateTemplateRoute,
} from '../templates/template-preview.service';
import { listMcpSnapshotSummaries, rollbackMcpSnapshot } from './snapshots';

export interface McpToolExecutionContext {
  deps: AppDeps;
  publicBaseUrl: string;
}

function asRecord(args: unknown): Record<string, unknown> {
  return args && typeof args === 'object' && !Array.isArray(args)
    ? (args as Record<string, unknown>)
    : {};
}

function requireString(obj: Record<string, unknown>, key: string): string {
  const val = obj[key];
  if (typeof val !== 'string' || !val.trim()) {
    throw new ApiError(400, `Missing required string parameter: ${key}`, 'INVALID_PARAMS');
  }
  return val.trim();
}

export async function executeMcpTool(
  toolName: string,
  rawArgs: unknown,
  ctx: McpToolExecutionContext,
): Promise<unknown> {
  const { deps, publicBaseUrl } = ctx;
  const args = asRecord(rawArgs);
  const store = resolveStore(deps);

  switch (toolName) {
    // -----------------------------------------------------------------------
    // Domain 1: Nodes & Pools
    // -----------------------------------------------------------------------
    case 'subdeck_list_sources': {
      const includeDisabled = args.includeDisabled !== false;
      const [{ items: sources }, { items: manualNodes }] = await Promise.all([
        listSources(deps),
        listManualNodes(deps),
      ]);
      const filteredSources = includeDisabled ? sources : sources.filter((s) => s.enabled);
      const filteredManuals = includeDisabled ? manualNodes : manualNodes.filter((m) => m.enabled);
      return {
        sources: filteredSources,
        manualNodes: filteredManuals.map((m) => ({
          id: m.id,
          name: m.name,
          protocol: m.protocol,
          server: m.server,
          port: m.port,
          enabled: m.enabled,
          sourceId: m.sourceId,
          tags: m.tags,
        })),
        counts: {
          sources: filteredSources.length,
          manualNodes: filteredManuals.length,
        },
      };
    }

    case 'subdeck_inspect_nodes': {
      const statusRaw = args.status;
      const status =
        statusRaw === 'blocked' || statusRaw === 'all' ? statusRaw : ('available' as const);
      return inspectCleanedNodes(deps, {
        poolId: typeof args.poolId === 'string' ? args.poolId : undefined,
        sourceId: typeof args.sourceId === 'string' ? args.sourceId : undefined,
        status,
        region: typeof args.region === 'string' ? args.region : undefined,
        onlyQuality: Boolean(args.onlyQuality),
        onlyAi: Boolean(args.onlyAi),
        keyword: typeof args.keyword === 'string' ? args.keyword : undefined,
        limit: typeof args.limit === 'number' ? args.limit : 200,
      });
    }

    case 'subdeck_upsert_source': {
      const mode = requireString(args, 'mode');
      if (mode === 'manual_uri') {
        const input = requireString(args, 'urisInput');
        return importManualNodesFromUri(deps, {
          input,
          sourceId: typeof args.sourceId === 'string' ? args.sourceId : null,
          tags: [],
          enabled: args.enabled !== false,
        });
      }
      if (mode === 'subscription') {
        if (typeof args.id === 'string' && args.id.trim()) {
          const updated = await updateSource(deps, args.id.trim(), {
            ...(typeof args.name === 'string' ? { name: args.name } : {}),
            ...(typeof args.url === 'string' ? { url: args.url } : {}),
            ...(typeof args.enabled === 'boolean' ? { enabled: args.enabled } : {}),
            ...(typeof args.syncIntervalMin === 'number'
              ? { syncIntervalMin: args.syncIntervalMin }
              : {}),
            ...(args.prefixTag !== undefined
              ? { prefixTag: typeof args.prefixTag === 'string' ? args.prefixTag : null }
              : {}),
          });
          // Never echo plaintext URL back through MCP
          const { url: _redacted, upstreamProxyOverride: _proxyRedacted, ...safe } = updated;
          return { action: 'updated', source: safe };
        }
        const parsed = CreateSourceRequestSchema.parse({
          name: typeof args.name === 'string' ? args.name : '',
          kind: 'subscription',
          url: requireString(args, 'url'),
          enabled: args.enabled !== false,
          syncIntervalMin: typeof args.syncIntervalMin === 'number' ? args.syncIntervalMin : 360,
          prefixTag: typeof args.prefixTag === 'string' ? args.prefixTag : null,
          syncNow: Boolean(args.syncNow),
        });
        const created = await createSource(deps, args, parsed);
        const { url: _redacted, upstreamProxyOverride: _proxyRedacted, ...safe } = created;
        return { action: 'created', source: safe };
      }
      throw new ApiError(400, `Unsupported upsert mode: ${mode}`, 'INVALID_PARAMS');
    }

    case 'subdeck_sync_and_probe': {
      const sourceIds = Array.isArray(args.sourceIds)
        ? args.sourceIds.filter((s): s is string => typeof s === 'string' && s.length > 0)
        : [];
      const syncedSources =
        sourceIds.length > 0
          ? await syncSourcesWithConcurrency(deps, sourceIds, 3)
          : await syncAllEnabledSources(deps);

      const runProbe = Boolean(args.runProbe);
      if (!runProbe) {
        return { syncedSources, probeStatus: 'skipped' };
      }

      const adapter = deps.probeAdapter;
      if (!adapter?.getStatus().available) {
        return {
          syncedSources,
          probeStatus: 'unavailable_on_runtime',
          message:
            'CF Workers 无本地探测内核，已完成订阅同步；请调用节点侧采集器上报 /api/probes/ingest',
        };
      }

      if (!tryAcquireProbeLock(adapter)) {
        return { syncedSources, probeStatus: 'already_running' };
      }

      let targets: Awaited<ReturnType<typeof attachRelayDialersForProbing>>;
      let pluginIds: string[];
      try {
        const enabledSources = await store.sources.listEnabledSourceIds();
        const targetSourceIds =
          sourceIds.length > 0 ? sourceIds : enabledSources.map((row) => row.id);
        const [gathered, allGathered, probeConfig] = await Promise.all([
          gatherNodesForCompile(deps, {
            sourceIds: targetSourceIds,
            includeAllManualNodes: true,
            manualNodeIds: [],
          }),
          gatherNodesForCompile(deps, {
            sourceIds: enabledSources.map((row) => row.id),
            includeAllManualNodes: true,
            manualNodeIds: [],
          }),
          store.settings.getProbeConfig(),
        ]);
        targets = await attachRelayDialersForProbing(
          deps,
          allGathered.nodes,
          dedupeProbeTargets(gathered.nodes),
        );
        pluginIds =
          Array.isArray(args.pluginIds) && args.pluginIds.length > 0
            ? args.pluginIds.filter((p): p is string => typeof p === 'string')
            : probeConfig.enabledPlugins.length > 0
              ? probeConfig.enabledPlugins
              : [...DEFAULT_PROBE_PLUGIN_IDS];
      } catch (err) {
        releaseProbeLock(adapter);
        throw err;
      }

      // Launch non-blocking background probe registered with abort controller so POST /api/probes/abort works
      const abortCtrl = new AbortController();
      registerActiveRun(adapter, abortCtrl);
      const bgPromise = (async () => {
        try {
          const results = await adapter.runProbe({
            nodes: targets,
            pluginIds,
            concurrency: 12,
            timeoutMs: 8000,
            speedTest: Boolean(args.speedTest),
            ipCache: createDbIpCachePort(deps.dbRuntime),
            signal: abortCtrl.signal,
          });
          const { skippedDirtyWrite } = await persistProbeResults(deps.dbRuntime, results, {
            executedPluginIds: pluginIds,
            isPartial: Array.isArray(args.pluginIds) && args.pluginIds.length > 0,
          });
          const aliveCount = results.filter((r) => r.alive).length;
          await writeAuditLog(deps.dbRuntime, {
            category: 'probe',
            action: abortCtrl.signal.aborted ? 'probe.mcp.aborted' : 'probe.mcp.done',
            level: skippedDirtyWrite ? 'warn' : 'info',
            detail: {
              total: results.length,
              alive: aliveCount,
              skippedDirtyWrite,
              plugins: pluginIds,
            },
          }).catch(() => undefined);
          scheduleAlertEvaluation(deps, 'manual_probe');
        } finally {
          unregisterActiveRun(adapter);
          releaseProbeLock(adapter);
        }
      })();
      if (deps.waitUntil) deps.waitUntil(bgPromise);
      else void bgPromise.catch(() => {});

      return {
        syncedSources,
        probeStatus: 'started',
        totalTargets: targets.length,
        pluginIds,
      };
    }

    case 'subdeck_update_cleaning': {
      const before = await inspectCleanedNodes(deps, { status: 'available', limit: 1 });
      let baseConfig = before.cleaningConfig;
      if (args.preset !== undefined) {
        const presetId = typeof args.preset === 'string' ? args.preset.trim() : '';
        const matchedPreset = BUILTIN_CLEANING_PRESETS.find((p) => p.id === presetId);
        if (!matchedPreset) {
          throw new ApiError(
            400,
            `Unknown cleaning preset: ${String(args.preset)}`,
            'INVALID_PARAMS',
          );
        }
        baseConfig = matchedPreset.config;
      }
      const { preset: _preset, ...fieldArgs } = args;
      const patch = UpdateInPlaceCleaningConfigSchema.parse(fieldArgs);
      const merged = InPlaceCleaningConfigSchema.parse({ ...baseConfig, ...patch });
      const now = Date.now();
      await store.settings.saveCleaningConfig(merged, now);
      const after = await inspectCleanedNodes(deps, { status: 'available', limit: 1 });
      return {
        cleaningConfig: merged,
        updatedAt: now,
        beforeCounts: before.counts,
        afterCounts: after.counts,
      };
    }

    case 'subdeck_manage_pools': {
      const action = requireString(args, 'action');
      if (action === 'list') {
        return listNodePools(deps);
      }
      if (action === 'create') {
        return createNodePool(deps, {
          name: requireString(args, 'name'),
          description: typeof args.description === 'string' ? args.description : '',
          sourceIds: Array.isArray(args.sourceIds) ? (args.sourceIds as string[]) : [],
          includeAllManualNodes: args.includeAllManualNodes !== false,
          manualNodeIds: Array.isArray(args.manualNodeIds) ? (args.manualNodeIds as string[]) : [],
          onlyQuality: Boolean(args.onlyQuality),
          regions: Array.isArray(args.regions) ? (args.regions as string[]) : [],
          excludeRegions: Array.isArray(args.excludeRegions)
            ? (args.excludeRegions as string[])
            : [],
          chainRole: (args.chainRole as 'normal' | 'relay' | 'landing' | undefined) ?? 'normal',
          autoChainMatch: Boolean(args.autoChainMatch ?? false),
          sortOrder: 0,
        });
      }
      if (action === 'update') {
        const id = requireString(args, 'id');
        return updateNodePool(deps, id, {
          ...(typeof args.name === 'string' ? { name: args.name } : {}),
          ...(typeof args.description === 'string' ? { description: args.description } : {}),
          ...(Array.isArray(args.sourceIds) ? { sourceIds: args.sourceIds as string[] } : {}),
          ...(typeof args.includeAllManualNodes === 'boolean'
            ? { includeAllManualNodes: args.includeAllManualNodes }
            : {}),
          ...(Array.isArray(args.manualNodeIds)
            ? { manualNodeIds: args.manualNodeIds as string[] }
            : {}),
          ...(typeof args.onlyQuality === 'boolean' ? { onlyQuality: args.onlyQuality } : {}),
          ...(Array.isArray(args.regions) ? { regions: args.regions as string[] } : {}),
          ...(Array.isArray(args.excludeRegions)
            ? { excludeRegions: args.excludeRegions as string[] }
            : {}),
        });
      }
      if (action === 'delete') {
        return deleteNodePool(deps, requireString(args, 'id'));
      }
      throw new ApiError(400, `Unsupported pool action: ${action}`, 'INVALID_PARAMS');
    }

    // -----------------------------------------------------------------------
    // Domain 2: Strategies & Rules
    // -----------------------------------------------------------------------
    case 'subdeck_list_strategies': {
      if (typeof args.id === 'string' && args.id.trim()) {
        const detail = await getTemplate(deps, args.id.trim());
        if (args.includeRules) return detail;
        return {
          ...detail,
          ir: {
            meta: detail.ir.meta,
            finalTarget: detail.ir.finalTarget,
            portBindings: detail.ir.portBindings,
            groups: detail.ir.groups,
            relayGroups: detail.ir.relayGroups,
            ruleSetCount: detail.ir.ruleSets.length,
            customRuleCount: detail.ir.customRules.length,
          },
        };
      }
      return listTemplates(deps);
    }

    case 'subdeck_simulate_route': {
      const schemeId = requireString(args, 'schemeId');
      const queries = Array.isArray(args.queries) ? args.queries : [];
      if (queries.length === 0) {
        throw new ApiError(400, 'queries must be a non-empty array', 'INVALID_PARAMS');
      }
      const detail = await getTemplate(deps, schemeId);
      const results = await Promise.all(
        queries.map(async (rawQ) => {
          const q = asRecord(rawQ);
          const input = requireString(q, 'input');
          const portId = typeof q.portId === 'string' && q.portId ? q.portId : 'main';
          const platform = (
            q.platform === 'desktop' || q.platform === 'router' || q.platform === 'mobile'
              ? q.platform
              : 'all'
          ) as PlatformFilter;
          const res = await simulateTemplateRoute(deps, {
            ir: detail.ir,
            input,
            portId,
            platform,
          });
          return { input, ...res };
        }),
      );
      return { schemeId, results };
    }

    case 'subdeck_upsert_policy_slot': {
      const schemeId = requireString(args, 'schemeId');
      const action = requireString(args, 'action');
      const slotId = requireString(args, 'slotId');
      const kind = args.kind === 'relay' ? 'relay' : 'group';

      const detail = await getTemplate(deps, schemeId);
      const nextIr: TemplateIRv1 = structuredClone(detail.ir);

      if (action === 'delete') {
        if (kind === 'relay') {
          nextIr.relayGroups = (nextIr.relayGroups ?? []).filter((r) => r.id !== slotId);
        } else {
          nextIr.groups = nextIr.groups.filter((g) => g.id !== slotId);
        }
      } else if (action === 'upsert') {
        if (kind === 'relay') {
          const dialerGroupId = requireString(args, 'dialerGroupId');
          const landingNodeIds = Array.isArray(args.landingNodeIds)
            ? args.landingNodeIds.filter((x): x is string => typeof x === 'string')
            : [];
          const relaySpec: RelayGroupSpec = {
            id: slotId,
            name: typeof args.name === 'string' && args.name.trim() ? args.name.trim() : slotId,
            type: 'select',
            enabled: true,
            relayMembers: [{ kind: 'group', groupId: dialerGroupId }],
            landingMembers: landingNodeIds.map((nodeId) => ({ kind: 'node', nodeId })),
            isolateLandingNodes: args.isolateLandingNodes !== false,
          };
          const list = [...(nextIr.relayGroups ?? [])];
          const idx = list.findIndex((r) => r.id === slotId);
          if (idx >= 0) list[idx] = relaySpec;
          else list.push(relaySpec);
          nextIr.relayGroups = list;
        } else {
          const existingIdx = nextIr.groups.findIndex((g) => g.id === slotId);
          const existing = existingIdx >= 0 ? nextIr.groups[existingIdx] : undefined;
          const groupType = (
            args.groupType === 'select' ||
            args.groupType === 'url-test' ||
            args.groupType === 'fallback' ||
            args.groupType === 'load-balance'
              ? args.groupType
              : (existing?.type ?? 'url-test')
          ) as ProxyGroupSpec['type'];

          const hasMatcherPatch =
            args.regions !== undefined ||
            args.excludeRegions !== undefined ||
            args.keywords !== undefined ||
            args.excludeKeywords !== undefined ||
            args.maxMultiplier !== undefined ||
            args.onlyAlive !== undefined ||
            args.excludeCfBlocked !== undefined ||
            args.excludeCnRedirect !== undefined ||
            args.maxFraudScore !== undefined ||
            args.ispTypes !== undefined ||
            args.requireChecks !== undefined ||
            args.requireAnyCheck !== undefined ||
            args.requireAi !== undefined ||
            args.requireResi !== undefined ||
            args.preferActualRegion !== undefined ||
            args.minSurvivingNodes !== undefined;

          const hasMemberGroupIds = Array.isArray(args.memberGroupIds);

          const filterNonEmptyStrings = (val: unknown): string[] | undefined =>
            Array.isArray(val)
              ? val
                  .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
                  .map((s) => s.trim())
              : undefined;

          const regions = filterNonEmptyStrings(args.regions);
          const excludeRegions = filterNonEmptyStrings(args.excludeRegions);
          const keywords = filterNonEmptyStrings(args.keywords);
          const excludeKeywords = filterNonEmptyStrings(args.excludeKeywords);
          const requireChecks = filterNonEmptyStrings(args.requireChecks);
          const requireAnyCheck = filterNonEmptyStrings(args.requireAnyCheck);
          const rawIspTypes = filterNonEmptyStrings(args.ispTypes);

          const buildDynamicMatcher = (prev?: NodeMatcher): NodeMatcher => {
            const nextRegions = regions ?? prev?.regions ?? [];
            const nextMatcher: NodeMatcher = {
              ...(prev ? structuredClone(prev) : {}),
              includeAll:
                regions !== undefined
                  ? nextRegions.length === 0
                  : (prev?.includeAll ?? nextRegions.length === 0),
              regions: nextRegions,
              excludeRegions: excludeRegions ?? prev?.excludeRegions ?? [],
              keywords: keywords ?? prev?.keywords ?? [],
              excludeKeywords: excludeKeywords ?? prev?.excludeKeywords ?? [],
              sourceIds: prev?.sourceIds ?? [],
              protocols: prev?.protocols ?? [],
            };

            if (args.maxMultiplier === null) {
              delete nextMatcher.maxMultiplier;
            } else if (typeof args.maxMultiplier === 'number') {
              nextMatcher.maxMultiplier = args.maxMultiplier;
            }

            if (typeof args.onlyAlive === 'boolean') {
              nextMatcher.onlyAlive = args.onlyAlive;
            }
            if (typeof args.excludeCfBlocked === 'boolean') {
              nextMatcher.excludeCfBlocked = args.excludeCfBlocked;
            }
            if (typeof args.excludeCnRedirect === 'boolean') {
              nextMatcher.excludeCnRedirect = args.excludeCnRedirect;
            }

            if (args.maxFraudScore === null) {
              delete nextMatcher.maxFraudScore;
            } else if (typeof args.maxFraudScore === 'number') {
              nextMatcher.maxFraudScore = args.maxFraudScore;
            }

            if (rawIspTypes !== undefined) {
              if (rawIspTypes.length > 0) {
                nextMatcher.ispTypes = rawIspTypes as NonNullable<NodeMatcher['ispTypes']>;
              } else {
                delete nextMatcher.ispTypes;
              }
            } else if (args.requireResi === true) {
              nextMatcher.ispTypes = ['residential'];
            } else if (args.requireResi === false) {
              delete nextMatcher.ispTypes;
            }

            if (requireChecks !== undefined) {
              if (requireChecks.length > 0) {
                nextMatcher.requireChecks = requireChecks;
              } else {
                delete nextMatcher.requireChecks;
              }
            }

            if (requireAnyCheck !== undefined) {
              if (requireAnyCheck.length > 0) {
                nextMatcher.requireAnyCheck = requireAnyCheck;
              } else {
                delete nextMatcher.requireAnyCheck;
              }
            } else if (args.requireAi === true) {
              nextMatcher.requireAnyCheck = ['openai', 'claude', 'gemini'];
            } else if (args.requireAi === false) {
              delete nextMatcher.requireAnyCheck;
            }

            if (typeof args.preferActualRegion === 'boolean') {
              nextMatcher.preferActualRegion = args.preferActualRegion;
            }

            if (args.minSurvivingNodes === null) {
              delete nextMatcher.minSurvivingNodes;
            } else if (typeof args.minSurvivingNodes === 'number') {
              nextMatcher.minSurvivingNodes = args.minSurvivingNodes;
            }

            return nextMatcher;
          };

          let nextMembers: ProxyGroupSpec['members'];
          if (hasMemberGroupIds) {
            const memberGroupIds = filterNonEmptyStrings(args.memberGroupIds) ?? [];
            const groupRefs: ProxyGroupSpec['members'] = memberGroupIds.map((groupId) => ({
              kind: 'group',
              groupId,
            }));
            if (hasMatcherPatch) {
              const existingDyn = existing?.members.find((m) => m.kind === 'dynamic');
              nextMembers = [
                ...groupRefs,
                {
                  kind: 'dynamic',
                  matcher: buildDynamicMatcher(
                    existingDyn?.kind === 'dynamic' ? existingDyn.matcher : undefined,
                  ),
                },
              ];
            } else {
              nextMembers = groupRefs;
            }
          } else if (existing && !hasMatcherPatch) {
            // Preserve existing static/group/builtin/dynamic members when only updating name, type, qualitySort, or healthCheck
            nextMembers = existing.members;
          } else if (existing) {
            const dynIdx = existing.members.findIndex((m) => m.kind === 'dynamic');
            if (dynIdx >= 0) {
              const dynMember = existing.members[dynIdx];
              nextMembers = existing.members.map((m, i) =>
                i === dynIdx && dynMember?.kind === 'dynamic'
                  ? { kind: 'dynamic', matcher: buildDynamicMatcher(dynMember.matcher) }
                  : m,
              );
            } else {
              nextMembers = [
                ...existing.members,
                { kind: 'dynamic', matcher: buildDynamicMatcher() },
              ];
            }
          } else {
            nextMembers = [{ kind: 'dynamic', matcher: buildDynamicMatcher() }];
          }

          let nextQualitySort: ProxyGroupSpec['qualitySort'] = existing?.qualitySort;
          if (args.qualitySort === null) {
            nextQualitySort = undefined;
          } else if (args.qualitySort !== undefined) {
            nextQualitySort = ProxyGroupSpecSchema.shape.qualitySort.parse(args.qualitySort);
          }

          let nextHealthCheck: ProxyGroupSpec['healthCheck'] = existing?.healthCheck;
          if (args.healthCheck === null) {
            nextHealthCheck = undefined;
          } else if (args.healthCheck !== undefined) {
            nextHealthCheck = ProxyGroupSpecSchema.shape.healthCheck.parse(args.healthCheck);
          }

          const spec: ProxyGroupSpec = {
            id: slotId,
            name:
              typeof args.name === 'string' && args.name.trim()
                ? args.name.trim()
                : (existing?.name ?? slotId),
            ...(existing?.plainName !== undefined ? { plainName: existing.plainName } : {}),
            type: groupType,
            ...(existing?.strategy !== undefined ? { strategy: existing.strategy } : {}),
            ...(existing?.icon !== undefined ? { icon: existing.icon } : {}),
            hidden: existing?.hidden ?? false,
            members: nextMembers,
            dialer: existing?.dialer ?? null,
            foldWhenWeak: existing?.foldWhenWeak ?? false,
            isFoldableRegionGroup: existing?.isFoldableRegionGroup ?? false,
            isFallbackOtherGroup: existing?.isFallbackOtherGroup ?? false,
            ...(nextQualitySort !== undefined ? { qualitySort: nextQualitySort } : {}),
            ...(nextHealthCheck !== undefined ? { healthCheck: nextHealthCheck } : {}),
          };
          if (existingIdx >= 0) nextIr.groups[existingIdx] = spec;
          else nextIr.groups.push(spec);
        }
      } else {
        throw new ApiError(400, `Unsupported slot action: ${action}`, 'INVALID_PARAMS');
      }

      const parsedIr = TemplateIRv1Schema.parse(nextIr);
      const validation = validateTemplateIR(parsedIr);
      if (!validation.valid) {
        throw new ApiError(400, 'Strategy DAG/schema validation failed', 'TEMPLATE_INVALID', {
          diagnostics: validation.diagnostics,
        });
      }

      const updated = await updateTemplate(deps, schemeId, {
        revision: detail.revision,
        ir: parsedIr,
      });
      return {
        schemeId: updated.id,
        revision: updated.revision,
        isModified: updated.isModified,
        groupCount: updated.groupCount,
      };
    }

    case 'subdeck_upsert_rule_group': {
      const schemeId = requireString(args, 'schemeId');
      const action = requireString(args, 'action');
      const detail = await getTemplate(deps, schemeId);
      const nextIr: TemplateIRv1 = structuredClone(detail.ir);

      if (action === 'reorder') {
        const orderedIds = RuleOrderEntrySchema.array().parse(args.orderedIds ?? []);
        nextIr.ruleOrder = orderedIds;
      } else if (action === 'delete_ruleset') {
        const itemId = requireString(args, 'itemId');
        nextIr.ruleSets = nextIr.ruleSets.filter((r) => r.id !== itemId);
      } else if (action === 'upsert_ruleset') {
        const itemId = requireString(args, 'itemId');
        const idx = nextIr.ruleSets.findIndex((r) => r.id === itemId);
        if (idx >= 0) {
          const cur = nextIr.ruleSets[idx] as RuleSetBinding;
          nextIr.ruleSets[idx] = {
            ...cur,
            ...(args.target ? { target: TargetRefSchema.parse(args.target) } : {}),
            ...(typeof args.enabled === 'boolean' ? { enabled: args.enabled } : {}),
            ...(typeof args.noResolve === 'boolean' ? { noResolve: args.noResolve } : {}),
            ...(Array.isArray(args.excludedItems)
              ? {
                  excludedItems: args.excludedItems.filter(
                    (x): x is string => typeof x === 'string',
                  ),
                }
              : {}),
            ...(args.excludeTarget
              ? { excludeTarget: TargetRefSchema.parse(args.excludeTarget) }
              : {}),
          };
        } else {
          const catalogEntry = RULESET_CATALOG_BY_ID.get(itemId);
          const targetOverride = args.target ? TargetRefSchema.parse(args.target) : undefined;
          let newBinding: RuleSetBinding;
          if (catalogEntry) {
            const base = toRuleSetBinding(catalogEntry, targetOverride);
            newBinding = RuleSetBindingSchema.parse({
              ...base,
              ...(typeof args.name === 'string' && args.name.trim()
                ? { name: args.name.trim() }
                : {}),
              ...(typeof args.enabled === 'boolean' ? { enabled: args.enabled } : {}),
              ...(typeof args.noResolve === 'boolean' ? { noResolve: args.noResolve } : {}),
              ...(Array.isArray(args.excludedItems)
                ? {
                    excludedItems: args.excludedItems.filter(
                      (x): x is string => typeof x === 'string',
                    ),
                  }
                : {}),
              ...(args.excludeTarget
                ? { excludeTarget: TargetRefSchema.parse(args.excludeTarget) }
                : {}),
            });
          } else if (args.sources && typeof args.sources === 'object') {
            newBinding = RuleSetBindingSchema.parse({
              id: itemId,
              name: typeof args.name === 'string' ? args.name : itemId,
              target: targetOverride ?? { kind: 'builtin', target: 'DIRECT' },
              enabled: args.enabled !== false,
              noResolve: args.noResolve !== false,
              excludedItems: Array.isArray(args.excludedItems) ? args.excludedItems : [],
              ...(args.excludeTarget
                ? { excludeTarget: TargetRefSchema.parse(args.excludeTarget) }
                : {}),
              sources: args.sources,
            });
          } else {
            throw new ApiError(
              400,
              `Rule-set "${itemId}" not found in RULESET_CATALOG; supply a valid catalog ID or explicit sources.`,
              'RULESET_NOT_FOUND',
            );
          }
          nextIr.ruleSets.push(newBinding);
        }
      } else if (action === 'delete_custom') {
        const itemId = requireString(args, 'itemId');
        nextIr.customRules = nextIr.customRules.filter((r) => r.id !== itemId);
      } else if (action === 'upsert_custom') {
        const cr = asRecord(args.customRule);
        const itemId =
          typeof args.itemId === 'string' && args.itemId.trim()
            ? args.itemId.trim()
            : `cr-${Date.now()}`;
        const parsedRule: CustomRule = CustomRuleSchema.parse({
          id: itemId,
          enabled: args.enabled !== false,
          position: cr.position === 'before-final' ? 'before-final' : 'top',
          type: cr.type ?? 'DOMAIN-SUFFIX',
          value: cr.value,
          platforms: Array.isArray(cr.platforms) ? cr.platforms : undefined,
          target: TargetRefSchema.parse(args.target ?? { kind: 'builtin', target: 'DIRECT' }),
          noResolve: typeof args.noResolve === 'boolean' ? args.noResolve : undefined,
        });
        const idx = nextIr.customRules.findIndex((r) => r.id === itemId);
        if (idx >= 0) nextIr.customRules[idx] = parsedRule;
        else nextIr.customRules.push(parsedRule);
      } else {
        throw new ApiError(400, `Unsupported rule action: ${action}`, 'INVALID_PARAMS');
      }

      const updated = await updateTemplate(deps, schemeId, {
        revision: detail.revision,
        ir: nextIr,
      });
      return {
        schemeId: updated.id,
        revision: updated.revision,
        isModified: updated.isModified,
        ruleSetCount: updated.ruleSetCount,
        customRuleCount: updated.ir.customRules.length,
      };
    }

    case 'subdeck_config_multi_port': {
      const schemeId = requireString(args, 'schemeId');
      const detail = await getTemplate(deps, schemeId);
      const nextIr: TemplateIRv1 = structuredClone(detail.ir);

      if (args.finalTarget) {
        nextIr.finalTarget = TargetRefSchema.parse(args.finalTarget);
      }

      if (Array.isArray(args.ports)) {
        const bindings: PortBinding[] = [...(nextIr.portBindings ?? [])];
        for (const rawPort of args.ports) {
          const p = asRecord(rawPort);
          const portNum = Number(p.port);
          if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) continue;
          const idx = bindings.findIndex((b) => b.port === portNum);
          const parsedTarget: TargetRef | undefined = p.target
            ? TargetRefSchema.parse(p.target)
            : undefined;
          if (idx >= 0) {
            const cur = bindings[idx] as PortBinding;
            bindings[idx] = {
              ...cur,
              ...(typeof p.enabled === 'boolean' ? { enabled: p.enabled } : {}),
              ...(p.routingMode === 'direct-proxy' || p.routingMode === 'sub-rules'
                ? { routingMode: p.routingMode }
                : {}),
              ...(parsedTarget ? { target: parsedTarget } : {}),
              ...(typeof p.bypassLanAndCn === 'boolean'
                ? { bypassLanAndCn: p.bypassLanAndCn }
                : {}),
            };
          } else {
            bindings.push({
              id: `port-${portNum}`,
              name: `Port ${portNum}`,
              port: portNum,
              protocol: 'mixed',
              enabled: p.enabled !== false,
              routingMode: p.routingMode === 'sub-rules' ? 'sub-rules' : 'direct-proxy',
              target: parsedTarget ?? nextIr.finalTarget,
              bypassLanAndCn: p.bypassLanAndCn !== false,
              ruleMappings: [],
            });
          }
        }
        nextIr.portBindings = bindings;
      }

      const updated = await updateTemplate(deps, schemeId, {
        revision: detail.revision,
        ir: nextIr,
      });
      return {
        schemeId: updated.id,
        revision: updated.revision,
        finalTarget: updated.ir.finalTarget,
        portBindings: updated.ir.portBindings,
      };
    }

    case 'subdeck_io_strategy': {
      const action = requireString(args, 'action');
      if (action === 'export') {
        const schemeId = requireString(args, 'schemeId');
        const exported = await exportTemplate(deps, schemeId, 'v3');
        return JSON.parse(exported.body);
      }
      if (action === 'import') {
        const content =
          typeof args.payload === 'string' ? args.payload : JSON.stringify(args.payload ?? {});
        return importTemplate(deps, {
          content,
          format: 'json',
          nameOverride: typeof args.nameOverride === 'string' ? args.nameOverride : undefined,
        });
      }
      if (action === 'clone') {
        const schemeId = requireString(args, 'schemeId');
        return cloneTemplate(
          deps,
          schemeId,
          typeof args.nameOverride === 'string' ? args.nameOverride : undefined,
        );
      }
      if (action === 'reset_builtin') {
        const schemeId = requireString(args, 'schemeId');
        return resetBuiltinTemplate(deps, schemeId);
      }
      throw new ApiError(400, `Unsupported strategy io action: ${action}`, 'INVALID_PARAMS');
    }

    // -----------------------------------------------------------------------
    // Domain 3: Outputs & Global Ops
    // -----------------------------------------------------------------------
    case 'subdeck_get_overview': {
      const [sourcesRes, poolsRes, strategiesRes, profilesRes, mcpMeta, logsRes, inspected] =
        await Promise.all([
          listSources(deps),
          listNodePools(deps),
          listTemplates(deps),
          listProfiles(deps),
          store.settings.getMcpConfig(),
          listAuditLogItems(deps, 10, 0),
          inspectCleanedNodes(deps, { status: 'available', limit: 1 }),
        ]);

      const nowSec = Math.floor(Date.now() / 1000);
      const warnings: Array<{ type: string; sourceId?: string; message: string }> = [];
      for (const s of sourcesRes.items) {
        if (!s.enabled) continue;
        if (s.lastStatus === 'fallback') {
          warnings.push({
            type: 'source_fallback',
            sourceId: s.id,
            message: `订阅源「${s.name}」处于快照回退状态`,
          });
        }
        if (s.userinfo.expire && s.userinfo.expire - nowSec <= 3 * 86400) {
          warnings.push({
            type: 'source_expiring',
            sourceId: s.id,
            message: `订阅源「${s.name}」即将到期`,
          });
        }
        if (s.userinfo.total && s.userinfo.total > 0) {
          const used = (s.userinfo.upload ?? 0) + (s.userinfo.download ?? 0);
          if (used / s.userinfo.total >= 0.8) {
            warnings.push({
              type: 'source_quota',
              sourceId: s.id,
              message: `订阅源「${s.name}」流量使用已超 80%`,
            });
          }
        }
      }

      return {
        counts: {
          sources: sourcesRes.items.length,
          enabledSources: sourcesRes.items.filter((s) => s.enabled).length,
          availableNodes: inspected.counts.available,
          blockedNodes: inspected.counts.blocked,
          pools: poolsRes.items.length,
          strategies: strategiesRes.items.length,
          outputs: profilesRes.items.length,
        },
        warnings,
        mcp: {
          enabled: mcpMeta.config.enabled,
          writeNodesAndPools: mcpMeta.config.writeNodesAndPools,
          writeStrategies: mcpMeta.config.writeStrategies,
          writeOutputsAndSys: mcpMeta.config.writeOutputsAndSys,
        },
        recentLogs: logsRes.items,
      };
    }

    case 'subdeck_compile_preview': {
      const targetRaw = requireString(args, 'target');
      const platform = (
        args.platform === 'desktop' || args.platform === 'router' || args.platform === 'mobile'
          ? args.platform
          : 'all'
      ) as PlatformFilter;

      let schemeId = typeof args.schemeId === 'string' ? args.schemeId : undefined;
      let poolId = typeof args.poolId === 'string' ? args.poolId : undefined;
      let sourceIds: string[] = [];
      let includeAllManualNodes = true;
      let manualNodeIds: string[] = [];
      let queryOverrides: QueryOverrides = platform !== 'all' ? { platform } : {};

      if (typeof args.profileId === 'string' && args.profileId.trim()) {
        const prof = await store.profiles.getProfileById(args.profileId.trim());
        if (!prof) throw new ApiError(404, 'Profile not found', 'NOT_FOUND');
        schemeId = prof.templateId;
        poolId = prof.poolId ?? undefined;
        sourceIds = parseJsonArray<string>(prof.sourceIdsJson);
        includeAllManualNodes = prof.includeAllManualNodes === 1;
        manualNodeIds = parseJsonArray<string>(prof.manualNodeIdsJson);
        const saved = parseJsonObject<QueryOverrides>(prof.queryOverridesJson, {});
        const selected = resolveProfilePlatform({
          queryParam: args.platform === 'all' || platform !== 'all' ? platform : undefined,
          profileDefault: prof.defaultPlatform as PlatformRole,
          overridePlatform: saved.platform,
        });
        queryOverrides = { ...saved, ...(selected ? { platform: selected } : {}) };
      }

      if (!schemeId) {
        throw new ApiError(400, 'Either schemeId or profileId is required', 'INVALID_PARAMS');
      }

      if (!poolId && sourceIds.length === 0) {
        sourceIds = (await store.sources.listEnabledSourceIds()).map((r) => r.id);
      }

      if (targetRaw === 'rules-flat') {
        return previewTemplateRulesFlat(deps, schemeId, {
          useGlobalCleaning: true,
          poolId: poolId ?? null,
          sourceIds,
          includeAllManualNodes,
          manualNodeIds,
          target: 'mihomo',
          queryOverrides,
        });
      }

      const target: TargetFormat = TargetFormatSchema.parse(targetRaw);
      const res = await previewTemplate(
        deps,
        schemeId,
        {
          poolId: poolId ?? null,
          useGlobalCleaning: true,
          sourceIds,
          includeAllManualNodes,
          manualNodeIds,
          target,
          queryOverrides,
        },
        publicBaseUrl,
        { redactCredentials: true },
      );
      return {
        target: res.target,
        contentType: res.contentType,
        cleaningSource: res.cleaningSource,
        stats: res.stats,
        diagnostics: res.diagnostics,
        content: res.content,
      };
    }

    case 'subdeck_query_logs': {
      const category = typeof args.category === 'string' ? args.category : 'all';
      const limit =
        typeof args.limit === 'number' ? Math.min(Math.max(Math.trunc(args.limit), 1), 200) : 30;
      const offset = typeof args.offset === 'number' ? Math.max(Math.trunc(args.offset), 0) : 0;
      return listAuditLogItems(deps, limit, offset, category);
    }

    case 'subdeck_upsert_output': {
      const action = requireString(args, 'action');
      const parsedMultiPortPack =
        args.multiPortPack !== undefined
          ? MultiPortPackIdSchema.safeParse(args.multiPortPack)
          : undefined;
      if (parsedMultiPortPack && !parsedMultiPortPack.success) {
        throw new ApiError(
          400,
          `Invalid multiPortPack: ${String(args.multiPortPack)}`,
          'INVALID_PARAMS',
        );
      }
      const overridesPatch: QueryOverrides = {
        ...(args.dnsMode === 'fake-ip' || args.dnsMode === 'redir-host'
          ? { dnsMode: args.dnsMode }
          : {}),
        ...(typeof args.ipv6 === 'boolean' ? { ipv6: args.ipv6 } : {}),
        ...(typeof args.blockQuic === 'boolean' ? { blockQuic: args.blockQuic } : {}),
        ...(typeof args.multiPortEnabled === 'boolean'
          ? { multiPortEnabled: args.multiPortEnabled }
          : {}),
        ...(parsedMultiPortPack?.success ? { multiPortPack: parsedMultiPortPack.data } : {}),
      };

      if (action === 'create') {
        const created = await createProfile(
          deps,
          {
            name: requireString(args, 'name'),
            description: '',
            templateId: requireString(args, 'schemeId'),
            poolId: typeof args.poolId === 'string' ? args.poolId : null,
            sourceIds: [],
            includeAllManualNodes: true,
            manualNodeIds: [],
            defaultTarget: (typeof args.defaultTarget === 'string'
              ? args.defaultTarget
              : 'auto') as ProfileTarget,
            defaultPlatform: (typeof args.defaultPlatform === 'string'
              ? args.defaultPlatform
              : 'auto') as PlatformRole,
            queryOverrides: overridesPatch,
            enabled: args.enabled !== false,
            autoSyncOnFetch: false,
          },
          publicBaseUrl,
        );
        // Security redline: NEVER expose plaintext subscription token or full secret URLs via MCP
        const { token: _t, urls: _u, ...safe } = created;
        return { action: 'created', profile: safe };
      }

      const profileId = requireString(args, 'profileId');
      if (action === 'delete') {
        return deleteProfile(deps, profileId);
      }
      if (action === 'rotate_token') {
        const rotated = await rotateProfileToken(deps, profileId, publicBaseUrl);
        const { token: _t, urls: _u, ...safe } = rotated;
        return { action: 'rotated', profile: safe };
      }
      if (action === 'update') {
        const existing = await store.profiles.getProfileById(profileId);
        if (!existing) throw new ApiError(404, 'Profile not found', 'NOT_FOUND');
        const mergedOverrides: QueryOverrides = {
          ...parseJsonObject<QueryOverrides>(existing.queryOverridesJson, {}),
          ...overridesPatch,
        };
        const updated = await updateProfile(
          deps,
          profileId,
          {
            ...(typeof args.name === 'string' ? { name: args.name } : {}),
            ...(typeof args.schemeId === 'string' ? { templateId: args.schemeId } : {}),
            ...(args.poolId !== undefined
              ? { poolId: typeof args.poolId === 'string' ? args.poolId : null }
              : {}),
            ...(typeof args.defaultTarget === 'string'
              ? { defaultTarget: args.defaultTarget as ProfileTarget }
              : {}),
            ...(typeof args.defaultPlatform === 'string'
              ? { defaultPlatform: args.defaultPlatform as PlatformRole }
              : {}),
            ...(Object.keys(overridesPatch).length > 0 ? { queryOverrides: mergedOverrides } : {}),
            ...(typeof args.enabled === 'boolean' ? { enabled: args.enabled } : {}),
          },
          publicBaseUrl,
        );
        const { token: _t, urls: _u, ...safe } = updated;
        return { action: 'updated', profile: safe };
      }
      throw new ApiError(400, `Unsupported output action: ${action}`, 'INVALID_PARAMS');
    }

    case 'subdeck_io_global_config': {
      const action = requireString(args, 'action');
      if (action === 'export') {
        // Security redline: MCP global export ALWAYS enforces maskSecrets: true!
        return exportGlobalConfigV3(deps, { maskSecrets: true });
      }
      if (action === 'import') {
        const mode = args.mode === 'replace' ? 'replace' : 'merge';
        return importGlobalConfigV3(deps, { config: args.configPayload, mode });
      }
      throw new ApiError(400, `Unsupported config io action: ${action}`, 'INVALID_PARAMS');
    }

    case 'subdeck_rollback_snapshot': {
      const action = requireString(args, 'action');
      if (action === 'list') {
        const limit = typeof args.limit === 'number' ? Math.min(Math.max(args.limit, 1), 20) : 20;
        const items = await listMcpSnapshotSummaries(deps, limit);
        return { items };
      }
      if (action === 'rollback') {
        const snapshotId = requireString(args, 'snapshotId');
        return rollbackMcpSnapshot(deps, snapshotId);
      }
      throw new ApiError(400, `Unsupported rollback action: ${action}`, 'INVALID_PARAMS');
    }

    default:
      throw new ApiError(404, `Unknown MCP tool: ${toolName}`, 'UNKNOWN_TOOL');
  }
}
