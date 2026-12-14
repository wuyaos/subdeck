import { compileTemplate, simulateRoute } from '@subdeck/engine';
import type {
  PreviewTemplateRequest,
  PreviewTemplateResponse,
  SimulateRouteRequest,
} from '@subdeck/shared/models';
import { ApiError } from '../../middleware/error';
import type { AppDeps } from '../../types';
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

/** POST /api/templates/:id/preview — compiles a profile view over gathered nodes. */
export async function previewTemplate(
  deps: AppDeps,
  id: string,
  body: PreviewTemplateRequest,
  publicBaseUrl: string,
): Promise<PreviewTemplateResponse> {
  const store = resolveStore(deps);
  let ir = body.ir;
  if (!ir) {
    const row = await store.templates.getTemplateById(id);
    if (!row) {
      throw new ApiError(404, 'Template not found', 'NOT_FOUND');
    }
    ir = parseTemplateIr(row.irJson);
  }

  const [gathered, systemSettings, nodeHealthMap] = await Promise.all([
    gatherNodesForCompile(deps, {
      sourceIds: body.sourceIds,
      includeAllManualNodes: body.includeAllManualNodes,
      manualNodeIds: body.manualNodeIds,
    }),
    loadSystemSettings(deps.dbRuntime, deps.appSecret),
    loadNodeHealthMap(deps.dbRuntime),
  ]);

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
  });

  return {
    target: compiled.target,
    content: compiled.content,
    contentType: compiled.contentType,
    diagnostics: [...gathered.diagnostics, ...compiled.diagnostics],
    topology: compiled.topology,
    stats: compiled.stats,
    clientView: compiled.clientView,
  };
}
