import type {
  BuiltinTarget,
  ClientViewPrunedGroup,
  CompileStats,
  CustomRule,
  Diagnostic,
  InPlaceCleaningConfig,
  NodeHealthDto,
  PlatformFilter,
  ProxyGroupSpec,
  ProxyNode,
  RuleMirror,
  RuleSetBinding,
  TargetRef,
  TemplateIRv1,
  TopologyGraph,
} from '@subdeck/shared';

export interface ResolvedProxyNode extends ProxyNode {
  dialerTarget?: string;
  isChainedClone?: boolean;
}

export type ResolvedGroupMember =
  | { kind: 'builtin'; target: BuiltinTarget }
  | { kind: 'group'; groupId: string }
  | { kind: 'node'; nodeId: string };

export interface ResolvedGroup {
  spec: ProxyGroupSpec;
  displayName: string;
  members: ResolvedGroupMember[];
  totalHitCount: number;
  editorKind?: 'group' | 'relay-entry' | 'relay-exit';
  editorId?: string;
}

export interface ResolvedCompilePlan {
  ir: TemplateIRv1;
  mode: 'validate' | 'preview' | 'distribute';
  platform?: PlatformFilter;
  publicBaseUrl?: string;
  ruleMirror?: RuleMirror;
  ruleMirrorProxyPrefix?: string | null;
  nodeHealthMap?: ReadonlyMap<string, NodeHealthDto>;
  nodes: ResolvedProxyNode[];
  nodeById: Map<string, ResolvedProxyNode>;
  groups: ResolvedGroup[];
  groupById: Map<string, ResolvedGroup>;
  ruleSets: RuleSetBinding[];
  customRules: CustomRule[];
  finalTarget: TargetRef;
  dnsProxyGroupId: string | null;
  diagnostics: Diagnostic[];
  topology: TopologyGraph;
  stats: CompileStats;
  prunedGroups: ClientViewPrunedGroup[];
  pruneWhenEmptyIds?: ReadonlySet<string>;
  cleaningSource: 'global' | 'template';
  cleaningConfig?: InPlaceCleaningConfig;
  inputNodes?: readonly ProxyNode[];
}
