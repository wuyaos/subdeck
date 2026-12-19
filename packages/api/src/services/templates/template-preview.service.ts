import { resolveEffectiveTemplateIrJson } from '@subdeck/db';
import {
  compileRulesFlat,
  compileTemplate,
  type RulesFlatResult,
  resolveTemplateGraph,
  simulateRoute,
} from '@subdeck/engine';
import type { InPlaceCleaningConfig } from '@subdeck/shared';
import type {
  PreviewTemplateRequest,
  PreviewTemplateResponse,
  SimulateRouteRequest,
} from '@subdeck/shared/models';
import { ApiError } from '../../middleware/error';
import type { AppDeps } from '../../types';
import { parseJsonArray } from '../../utils/http';
import { gatherNodesForCompile } from '../compile';
import { loadNodeHealthMap } from '../probes/store';
import { loadSystemSettings } from '../settings';
import { resolveStore } from '../store';
import { fetchRuleSetTexts } from './ruleset-text';
import { parseTemplateIr } from './template-dto';

/** POST /api/templates/simulate-route — single-connection route resolution. */
export async function simulateTemplateRoute(
  deps: AppDeps,
  body: SimulateRouteRequest,
): Promise<ReturnType<typeof simulateRoute>> {
  const systemSettings = await loadSystemSettings(deps.dbRuntime, deps.appSecret);
  const ruleSetContents = await fetchRuleSetTexts(
    body.ir,
    systemSettings.dto.ruleMirror,
    systemSettings.dto.ruleMirrorProxyPrefix,
    deps.fetchFn,
  );
  return simulateRoute({
    ir: body.ir,
    input: body.input,
    portId: body.portId,
    platform: body.platform,
    processName: body.processName,
    srcIp: body.srcIp,
    dstPort: body.dstPort,
    ruleSetContents,
  });
}

async function loadPreviewInputs(deps: AppDeps, id: string, body: PreviewTemplateRequest) {
  const store = resolveStore(deps);
  let ir = body.ir;
  if (!ir) {
    const row = await store.templates.getTemplateById(id);
    if (!row) {
      throw new ApiError(404, 'Template not found', 'NOT_FOUND');
    }
    ir = parseTemplateIr(resolveEffectiveTemplateIrJson(row));
  }

  const pool = body.poolId ? await store.pools.getNodePoolById(body.poolId) : undefined;
  if (body.poolId && !pool) throw new ApiError(404, '节点池不存在', 'NOT_FOUND');
  let cleaningConfig: InPlaceCleaningConfig | undefined;
  let sourceIds = body.sourceIds;
  let includeAllManualNodes = body.includeAllManualNodes;
  let manualNodeIds = body.manualNodeIds;

  if (pool) {
    const poolSourceIds = parseJsonArray<string>(pool.sourceIdsJson);
    sourceIds =
      poolSourceIds.length > 0
        ? poolSourceIds
        : (await store.sources.listEnabledSourceIds()).map((row) => row.id);
    includeAllManualNodes = pool.includeAllManualNodes === 1;
    manualNodeIds = parseJsonArray<string>(pool.manualNodeIdsJson);
    cleaningConfig = await store.settings.getCleaningConfig();
  } else if (body.useGlobalCleaning) {
    if (sourceIds.length === 0) {
      sourceIds = (await store.sources.listEnabledSourceIds()).map((row) => row.id);
    }
    cleaningConfig = await store.settings.getCleaningConfig();
  }

  const [gathered, systemSettings, nodeHealthMap] = await Promise.all([
    gatherNodesForCompile(deps, {
      sourceIds,
      includeAllManualNodes,
      manualNodeIds,
    }),
    loadSystemSettings(deps.dbRuntime, deps.appSecret),
    loadNodeHealthMap(deps.dbRuntime),
  ]);

  const poolFilter = pool
    ? {
        sourceIds: parseJsonArray<string>(pool.sourceIdsJson),
        includeAllManualNodes: pool.includeAllManualNodes === 1,
        manualNodeIds: parseJsonArray<string>(pool.manualNodeIdsJson),
        onlyQuality: pool.onlyQuality === 1,
        regions: parseJsonArray<string>(pool.regionsJson),
        excludeRegions: parseJsonArray<string>(pool.excludeRegionsJson),
      }
    : undefined;

  return { ir, gathered, systemSettings, nodeHealthMap, cleaningConfig, poolFilter };
}

/** POST /api/templates/:id/preview — compiles a profile view over gathered nodes. */
export async function previewTemplate(
  deps: AppDeps,
  id: string,
  body: PreviewTemplateRequest,
  publicBaseUrl: string,
  options?: { redactCredentials?: boolean },
): Promise<PreviewTemplateResponse> {
  const { ir, gathered, systemSettings, nodeHealthMap, cleaningConfig, poolFilter } =
    await loadPreviewInputs(deps, id, body);

  const compiled = compileTemplate({
    ir,
    nodes: gathered.nodes,
    target: body.target,
    mode: 'preview',
    queryOverrides: body.queryOverrides,
    publicBaseUrl,
    ruleMirror: body.queryOverrides.ruleMirror ?? systemSettings.dto.ruleMirror,
    ruleMirrorProxyPrefix: systemSettings.dto.ruleMirrorProxyPrefix,
    nodeHealthMap,
    ...(cleaningConfig ? { cleaningConfig } : {}),
    ...(poolFilter ? { poolFilter } : {}),
    ...(options?.redactCredentials ? { redactCredentials: true } : {}),
  });

  return {
    target: compiled.target,
    content: compiled.content,
    contentType: compiled.contentType,
    diagnostics: [...gathered.diagnostics, ...compiled.diagnostics],
    topology: compiled.topology,
    stats: compiled.stats,
    clientView: compiled.clientView,
    previewNodes: compiled.previewNodes,
    cleaningSource: compiled.cleaningSource,
  };
}

/** POST /api/templates/:id/rules-flat — compiles flat ordered rule table for preview & MCP. */
export async function previewTemplateRulesFlat(
  deps: AppDeps,
  id: string,
  body: PreviewTemplateRequest,
): Promise<RulesFlatResult & { cleaningSource: 'global' | 'template' }> {
  const { ir, gathered, systemSettings, nodeHealthMap, cleaningConfig, poolFilter } =
    await loadPreviewInputs(deps, id, body);

  const plan = resolveTemplateGraph({
    ir,
    nodes: gathered.nodes,
    mode: 'preview',
    queryOverrides: body.queryOverrides,
    ruleMirror: body.queryOverrides.ruleMirror ?? systemSettings.dto.ruleMirror,
    ruleMirrorProxyPrefix: systemSettings.dto.ruleMirrorProxyPrefix,
    nodeHealthMap,
    ...(cleaningConfig ? { cleaningConfig } : {}),
    ...(poolFilter ? { poolFilter } : {}),
  });

  const flat = compileRulesFlat(plan);
  return {
    ...flat,
    cleaningSource: plan.cleaningSource,
  };
}
