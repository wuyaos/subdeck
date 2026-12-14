import {
  TemplateIRv1Schema,
  type Diagnostic,
  type NodeHealthDto,
  type ProxyNode,
  type QueryOverrides,
  type RuleMirror,
  type TargetFormat,
  type TemplateIRv1,
} from '@subdeck/shared';
import yaml from 'yaml';
import { filterPlanByProtocolMatrix } from './compilers/protocol-matrix';
import { COMPILERS, COMPILER_PLUGINS } from './compilers/registry';
import type { CompileResult } from './compilers/types';
import { buildClientViewSnapshot } from './graph/client-view';
import { analyzeGroupDag, validateGroupReferences } from './graph/dag';
import { expandRelayGroups, getRelayExitGroupId } from './graph/relay';
import { resolveTemplateGraph } from './graph/resolve';

export {
  parseSubscription,
  parseUserinfoHeader,
  parseSubscriptionName,
  parseUpdateIntervalHeader,
  detectTargetFromUserAgent,
  normalizeTargetAlias,
  parseProxyUri,
  encodeProxyUri,
  decodeBase64Utf8,
  encodeBase64Utf8,
  type ParsedSubscription,
  type ParseSourceMeta,
} from './parsers/index';

export { runNodePipeline, type PipelineRunResult, type PipelineRenameEntry } from './pipeline/run-pipeline';
export {
  computeNodeHealthKey,
  extractUpstreamQualityTags,
  fnv1aHex,
  type UpstreamExtractedQuality,
} from './pipeline/dedup';
export { matchBuiltinEmoji, detectNodeRegion, flagEmojiToIso2 } from './pipeline/emoji';
export { detectMultiplier, filterNodes, toJsFlagRegex, type FilteredNodeEntry } from './pipeline/filter';
export {
  applyFlagFronting,
  applySourcePrefix,
  buildCleanBadgeName,
  disambiguateNodeNames,
  extractLineTags,
  insertEmojiAfterPrefix,
  iso2ToFlagEmoji,
  regionCodeToLabel,
  sanitizeP1NodeName,
  type CleanBadgeNameInput,
} from './pipeline/rename';

export {
  ANDROID_PKG_RE,
  detectPlatformFromUserAgent,
  expandCustomRuleValues,
  expandCustomRuleValuesForPlatform,
  getCustomRulePorts,
  hasActiveProcessRules,
  inferDefaultPlatforms,
  isAndroidPackageName,
  isProcessRuleType,
  resolveEffectivePlatform,
  resolvePortCustomRuleTarget,
  ruleAppliesToPlatform,
  ruleAppliesToPort,
  ruleValueAppliesToPlatform,
} from './rules/custom-rules';
export {
  clashYamlToCustomRules,
  customRulesToClashYaml,
  parseClashRuleEntry,
  type CustomRulesYamlParseResult,
  type ParsedClashRuleEntry,
  type YamlParseError,
} from './rules/custom-rules-yaml';
export {
  isSafePublicHttpUrl,
  simulateRoute,
  type RouteSimulationInput,
} from './rules/route-simulator';

export { resolveTemplateGraph } from './graph/resolve';
export { buildClientViewSnapshot } from './graph/client-view';
export { expandRelayGroups, getRelayExitGroupId } from './graph/relay';
export {
  hasQualityCriteria,
  matchNode,
  matchNodes,
  matchNodesWithHealth,
  scoreNodeQuality,
  sortNodesByQuality,
  type QualityMatchResult,
} from './graph/matcher';
export { normalizeGroupNameNoEmoji, resolveGroupDisplayNames } from './graph/group-names';

export {
  convertClashRulesetToSingbox,
  type ConvertedRuleSetResult,
} from './converters/clash-ruleset-to-singbox';

export { COMPILERS, type CompilerMeta } from './compilers/registry';
export type { CompileResult, CapabilityLevel, CompilerPlugin } from './compilers/types';
export { DEFAULT_GHPROXY_PREFIX, rewriteRuleSourceUrl } from './compilers/mirror';

export interface CompileInput {
  ir: TemplateIRv1;
  nodes: ProxyNode[];
  target: TargetFormat;
  mode: 'validate' | 'preview' | 'distribute';
  queryOverrides?: QueryOverrides;
  publicBaseUrl?: string;
  ruleMirror?: RuleMirror;
  ruleMirrorProxyPrefix?: string | null;
  nodeHealthMap?: ReadonlyMap<string, NodeHealthDto>;
}

/**
 * Validate a `TemplateIRv1` structure, group/rule references, unified member+dialer DAG,
 * and optional YAML/JSON overrides without requiring live nodes.
 */
export function validateTemplateIR(
  ir: TemplateIRv1,
): { valid: boolean; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const parsed = TemplateIRv1Schema.safeParse(ir);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      diagnostics.push({
        code: 'BROKEN_GROUP_REF',
        severity: 'error',
        stage: 'graph',
        message: `Schema error at "${issue.path.join('.')}": ${issue.message}`,
      });
    }
    return { valid: false, diagnostics };
  }

  const validIr = parsed.data;
  const expanded = expandRelayGroups(validIr);
  const expandedIr = { ...validIr, groups: expanded.effectiveGroups };
  diagnostics.push(...validateGroupReferences(expandedIr, new Set()));

  const dag = analyzeGroupDag(expanded.effectiveGroups, 'validate');
  diagnostics.push(...dag.diagnostics);

  const mihomoYaml = validIr.advancedOverrides.mihomoYaml?.trim();
  if (mihomoYaml) {
    try {
      const obj = yaml.parse(mihomoYaml) as unknown;
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        diagnostics.push({
          code: 'OVERRIDE_PARSE_ERROR',
          severity: 'error',
          stage: 'override',
          entityType: 'override',
          message: 'Mihomo YAML override must be a YAML object.',
        });
      }
    } catch (err) {
      diagnostics.push({
        code: 'OVERRIDE_PARSE_ERROR',
        severity: 'error',
        stage: 'override',
        entityType: 'override',
        message: `Invalid Mihomo YAML override: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  const singboxJson = validIr.advancedOverrides.singboxJson?.trim();
  if (singboxJson) {
    try {
      const obj = JSON.parse(singboxJson) as unknown;
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        diagnostics.push({
          code: 'OVERRIDE_PARSE_ERROR',
          severity: 'error',
          stage: 'override',
          entityType: 'override',
          message: 'Sing-box JSON override must be a JSON object.',
        });
      }
    } catch (err) {
      diagnostics.push({
        code: 'OVERRIDE_PARSE_ERROR',
        severity: 'error',
        stage: 'override',
        entityType: 'override',
        message: `Invalid Sing-box JSON override: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  return {
    valid: !diagnostics.some((d) => d.severity === 'error'),
    diagnostics,
  };
}

/**
 * Execute the full 5-stage SubDeck compilation pipeline:
 *  Stage 1: Canonical input nodes
 *  Stage 2: Node cleaning, dedup, source prefix, flag-fronting, 364-rule emoji tagging
 *  Stage 3: Reference check, 3-color DFS DAG cycle check, threshold folding, empty-group guard,
 *           group display names, chain-proxy virtual node cloning, topology graph
 *  Stage 4: Protocol matrix filtering + post-filter empty-group guard
 *  Stage 5: Target compiler emission (Mihomo, Sing-box 1.12+, Surge, Loon, Shadowrocket, QuanX, Base64)
 */
export function compileTemplate(input: CompileInput): CompileResult {
  const compiler = COMPILER_PLUGINS.get(input.target);
  if (!compiler) {
    throw new Error(`Unsupported compile target: ${String(input.target)}`);
  }

  const resolvedPlan = resolveTemplateGraph({
    ir: input.ir,
    nodes: input.nodes,
    mode: input.mode,
    queryOverrides: input.queryOverrides,
    publicBaseUrl: input.publicBaseUrl,
    ruleMirror: input.ruleMirror,
    ruleMirrorProxyPrefix: input.ruleMirrorProxyPrefix,
    nodeHealthMap: input.nodeHealthMap,
  });

  const filteredPlan = filterPlanByProtocolMatrix(resolvedPlan, compiler);
  const compiled = compiler.compile(filteredPlan);
  const clientView = buildClientViewSnapshot(filteredPlan, input.target);

  return {
    target: input.target,
    content: compiled.content,
    contentType: compiler.contentType,
    fileExtension: compiler.fileExtension,
    diagnostics: [...filteredPlan.diagnostics, ...compiled.diagnostics],
    topology: filteredPlan.topology,
    stats: filteredPlan.stats,
    clientView,
  };
}
