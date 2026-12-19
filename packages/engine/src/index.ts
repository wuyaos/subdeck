import {
  type Diagnostic,
  type InPlaceCleaningConfig,
  type NodeHealthDto,
  type ProxyNode,
  type QueryOverrides,
  type RuleMirror,
  type TargetFormat,
  type TemplateIRv1,
  TemplateIRv1Schema,
} from '@subdeck/shared';
import yaml from 'yaml';
import { filterPlanByProtocolMatrix } from './compilers/protocol-matrix';
import { COMPILER_PLUGINS } from './compilers/registry';
import type { CompileResult } from './compilers/types';
import { buildClientViewSnapshot } from './graph/client-view';
import { analyzeGroupDag, validateGroupReferences } from './graph/dag';
import { expandRelayGroups } from './graph/relay';
import { encodeProxyUri } from './parsers/index';
import { resolveTemplateGraph } from './graph/resolve';

export { DEFAULT_GHPROXY_PREFIX, rewriteRuleSourceUrl } from './compilers/mirror';
export { COMPILERS, type CompilerMeta } from './compilers/registry';
export {
  compileRulesFlat,
  type FlatRuleEntry,
  type RulesFlatResult,
} from './compilers/rules-flat';
export type { CapabilityLevel, CompileResult, CompilerPlugin } from './compilers/types';
export {
  type ConvertedRuleSetResult,
  convertClashRulesetToSingbox,
} from './converters/clash-ruleset-to-singbox';
export { buildClientViewSnapshot } from './graph/client-view';
export { normalizeGroupNameNoEmoji, resolveGroupDisplayNames } from './graph/group-names';
export {
  hasQualityCriteria,
  matchNode,
  matchNodes,
  matchNodesWithHealth,
  type QualityMatchResult,
  scoreNodeQuality,
  sortNodesByQuality,
} from './graph/matcher';
export { expandRelayGroups, getRelayExitGroupId } from './graph/relay';
export { resolveTemplateGraph } from './graph/resolve';
export {
  decodeBase64Utf8,
  detectTargetFromUserAgent,
  encodeBase64Utf8,
  encodeProxyUri,
  normalizeTargetAlias,
  type ParsedSubscription,
  type ParseSourceMeta,
  parseProxyUri,
  parseSubscription,
  parseSubscriptionName,
  parseUpdateIntervalHeader,
  parseUserinfoHeader,
} from './parsers/index';
export {
  computeNodeHealthKey,
  extractUpstreamQualityTags,
  fnv1aHex,
  type UpstreamExtractedQuality,
} from './pipeline/dedup';
export { detectNodeRegion, flagEmojiToIso2, matchBuiltinEmoji } from './pipeline/emoji';
export {
  detectMultiplier,
  type FilteredNodeEntry,
  filterNodes,
  toJsFlagRegex,
} from './pipeline/filter';
export {
  applyVirtualNodePoolFilter,
  type BlockedNodeEntry,
  type InPlaceCleaningResult,
  type PoolFilterResult,
  runInPlaceCleaning,
  type VirtualPoolFilterSpec,
} from './pipeline/in-place-cleaning';
export {
  applyFlagFronting,
  applySourcePrefix,
  type BadgeExtractionMode,
  buildCleanBadgeName,
  type CleanBadgeNameInput,
  disambiguateNodeNames,
  type ExtractedHealthBadges,
  extractHealthBadges,
  extractLineTags,
  formatProtocolShort,
  insertEmojiAfterPrefix,
  iso2ToFlagEmoji,
  regionCodeToLabel,
  sanitizeP1NodeName,
} from './pipeline/rename';
export {
  type PipelineRenameEntry,
  type PipelineRunResult,
  runNodePipeline,
} from './pipeline/run-pipeline';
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
  type CustomRulesYamlParseResult,
  clashYamlToCustomRules,
  customRulesToClashYaml,
  type ParsedClashRuleEntry,
  parseClashRuleEntry,
  type YamlParseError,
} from './rules/custom-rules-yaml';
export {
  type EffectiveRuleEntry,
  type ParsedExcludedRule,
  parseExcludedItem,
  resolveEffectiveRulePipeline,
  resolveExcludeBypassTarget,
} from './rules/pipeline-order';
export {
  isSafePublicHttpUrl,
  type RouteSimulationInput,
  simulateRoute,
} from './rules/simulator';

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
  cleaningConfig?: InPlaceCleaningConfig;
  poolFilter?: import('./pipeline/in-place-cleaning').VirtualPoolFilterSpec;
  /** Redact node passwords/UUIDs/private keys before target emission (e.g. MCP read-only previews). */
  redactCredentials?: boolean;
}

/**
 * Validate a `TemplateIRv1` structure, group/rule references, unified member+dialer DAG,
 * and optional YAML/JSON overrides without requiring live nodes.
 */
export function validateTemplateIR(ir: TemplateIRv1): {
  valid: boolean;
  diagnostics: Diagnostic[];
} {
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
    cleaningConfig: input.cleaningConfig,
    poolFilter: input.poolFilter,
  });

  const filteredPlan = filterPlanByProtocolMatrix(resolvedPlan, compiler);
  const sensitivePluginKeyRe = /pass|secret|token|key/i;
  const sensitiveHeaderKeyRe = /^(authorization|proxy-authorization)$/i;
  const redactRecord = (
    record: Record<string, unknown> | undefined,
    keyRe: RegExp,
  ): Record<string, unknown> | undefined => {
    if (!record) return undefined;
    let changed = false;
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(record)) {
      if (keyRe.test(k) && v !== undefined && v !== null && v !== '') {
        next[k] = '<REDACTED>';
        changed = true;
      } else {
        next[k] = v;
      }
    }
    return changed ? next : record;
  };
  const redactHeaders = (
    headers: Record<string, string> | undefined,
  ): Record<string, string> | undefined => {
    if (!headers) return undefined;
    let changed = false;
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers)) {
      if (sensitiveHeaderKeyRe.test(k) && v) {
        next[k] = '<REDACTED>';
        changed = true;
      } else {
        next[k] = v;
      }
    }
    return changed ? next : headers;
  };

  const planForEmit = input.redactCredentials
    ? {
        ...filteredPlan,
        nodes: filteredPlan.nodes.map((node) => {
          const redactedPluginOpts = redactRecord(node.pluginOpts, sensitivePluginKeyRe);
          const transportHeaders =
            node.transport && 'headers' in node.transport ? node.transport.headers : undefined;
          const redactedHeaders = redactHeaders(transportHeaders);
          return {
            ...node,
            ...(node.password !== undefined ? { password: '<REDACTED>' } : {}),
            ...(node.uuid !== undefined ? { uuid: '00000000-0000-0000-0000-000000000000' } : {}),
            ...(node.username !== undefined ? { username: '<REDACTED>' } : {}),
            ...(redactedPluginOpts ? { pluginOpts: redactedPluginOpts } : {}),
            ...(node.transport &&
            'headers' in node.transport &&
            redactedHeaders !== transportHeaders
              ? { transport: { ...node.transport, headers: redactedHeaders } }
              : {}),
            ...(node.tls?.reality
              ? {
                  tls: {
                    ...node.tls,
                    reality: {
                      ...node.tls.reality,
                      ...(node.tls.reality.shortId !== undefined ? { shortId: '<REDACTED>' } : {}),
                    },
                  },
                }
              : {}),
            ...(node.obfs?.password !== undefined
              ? { obfs: { ...node.obfs, password: '<REDACTED>' } }
              : {}),
            ...(node.wg
              ? {
                  wg: {
                    ...node.wg,
                    privateKey: '<REDACTED>',
                    ...(node.wg.preSharedKey !== undefined ? { preSharedKey: '<REDACTED>' } : {}),
                  },
                }
              : {}),
          };
        }),
      }
    : filteredPlan;
  const compiled = compiler.compile(planForEmit);
  const clientView = buildClientViewSnapshot(filteredPlan, input.target);

  const previewNodeCandidates =
    input.target === 'mihomo-js'
      ? []
      : input.target === 'mihomo' || input.target === 'singbox'
        ? filteredPlan.nodes
        : input.target === 'base64' || input.target === 'shadowrocket'
          ? filteredPlan.nodes.filter((n) => !n.isChainedClone && Boolean(encodeProxyUri(n)))
          : filteredPlan.nodes.filter((n) => !n.isChainedClone);

  return {
    target: input.target,
    content: compiled.content,
    contentType: compiler.contentType,
    fileExtension: compiler.fileExtension,
    diagnostics: [...filteredPlan.diagnostics, ...compiled.diagnostics],
    topology: filteredPlan.topology,
    stats: filteredPlan.stats,
    clientView,
    ...(input.mode === 'preview' && !input.redactCredentials
      ? {
          previewNodes: previewNodeCandidates.map((n) => ({
            key: JSON.stringify([n.meta?.sourceId, n.id]),
            name: n.name,
            source: n.meta?.isManual ? '自建' : (n.meta?.sourceName ?? '未知来源'),
          })),
        }
      : {}),
    cleaningSource: filteredPlan.cleaningSource,
  };
}
