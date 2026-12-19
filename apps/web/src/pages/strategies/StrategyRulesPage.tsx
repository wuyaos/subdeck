import {
  type CustomRule,
  CustomRuleTypeSchema,
  createDefaultTemplateIR,
  type DevicePlatform,
  type ProxyGroupSpec,
  type RelayGroupSpec,
  type TargetFormat,
  type TargetRef,
  type TemplateIRv1,
} from '@subdeck/shared';
import type { CatalogRuleSetEntry } from '@subdeck/shared/presets';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FileCode2,
  GitCompare,
  Layers,
  LayoutGrid,
  Pencil,
  Play,
  Save,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { useLocation, useSearch } from 'wouter';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { useToast } from '@/components/ui/Toast';
import { ClientViewPreview } from '@/components/v3/ClientViewPreview';
import { V3CodeViewer } from '@/components/v3/CodeViewer';
import {
  PanelCard,
  PanelHead,
  SemanticBadge,
  V3Button,
  V3Dialog,
  V3Dropdown,
  V3Switch,
} from '@/components/v3/Primitives';
import { cn } from '@/lib/format';
import { AddCustomRuleDialog, AddCustomRuleSetDialog } from './CustomRuleDialogs';
import { PortBindingsPanel } from './PortBindingsPanel';
import { buildUnifiedRuleItems, reorderVisibleRuleEntries } from './rule-order-helpers';

type StrategyViewMode = 'edit' | 'client' | 'summary' | 'catalog';
type SummaryFormat = 'mihomo' | 'singbox' | 'mihomo-js' | 'rules-flat';

type GroupTierKey = 'core' | 'ai' | 'region' | 'service' | 'multiport';

interface GroupTierMeta {
  key: GroupTierKey;
  label: string;
  badgeTone: 'indigo' | 'violet' | 'sky' | 'emerald' | 'amber';
}

const GROUP_TIERS: readonly GroupTierMeta[] = [
  { key: 'core', label: '核心入口', badgeTone: 'indigo' },
  { key: 'ai', label: 'AI 专用', badgeTone: 'violet' },
  { key: 'region', label: '地区自动', badgeTone: 'sky' },
  { key: 'service', label: '业务分流', badgeTone: 'emerald' },
  { key: 'multiport', label: '多端口', badgeTone: 'amber' },
];

const QUICK_SIM_DOMAINS = [
  { label: 'ChatGPT', value: 'api.openai.com' },
  { label: 'Claude', value: 'claude.ai' },
  { label: 'Gemini', value: 'generativelanguage.googleapis.com' },
  { label: 'GitHub', value: 'github.com' },
  { label: '微信', value: 'wx.qq.com' },
] as const;

function classifyPolicyGroupTier(grp: ProxyGroupSpec): GroupTierKey {
  const hay = `${grp.id} ${grp.name}`.toLowerCase();
  if (/17890|27890|multiport|port[-_]|端口|爬虫|开发端口/.test(hay)) {
    return 'multiport';
  }
  if (
    /\bai\b|openai|chatgpt|claude|gemini|copilot|perplexity|cursor|grok|人工智能|(?:^|[-_\s])ai(?:[-_\s]|$)|ai(?=[\u4e00-\u9fa5])|(?<=[\u4e00-\u9fa5])ai/i.test(
      hay,
    )
  ) {
    return 'ai';
  }
  const dyn = grp.members.find((m) => m.kind === 'dynamic');
  const matcher = dyn && dyn.kind === 'dynamic' ? dyn.matcher : undefined;
  if (
    (matcher?.regions.length ?? 0) > 0 ||
    /香港|台湾|日本|新加坡|美国|韩国|英国|德国|欧洲|北美|狮城|其他地区|其他测速|中国自动|region[-_]|auto[-_](hk|tw|jp|sg|us|kr|uk|de|eu|other|cn)/.test(
      hay,
    )
  ) {
    return 'region';
  }
  if (
    /^(grp[-_])?(proxy|select|auto|manual|fallback|final|default|direct|low[-_]?mult|all[-_]?nodes)$/.test(
      grp.id.toLowerCase(),
    ) ||
    /节点选择|自动选择|手动选择|手动切换|故障转移|漏网之鱼|final兜底|默认代理|低倍省流|全部节点|全球直连|主力/.test(
      grp.name.toLowerCase(),
    )
  ) {
    return 'core';
  }
  return 'service';
}

function hasAdvancedQualityFilter(grp: ProxyGroupSpec): boolean {
  const dyn = grp.members.find((m) => m.kind === 'dynamic');
  const matcher = dyn && dyn.kind === 'dynamic' ? dyn.matcher : undefined;
  return Boolean(
    matcher?.maxMultiplier != null ||
      matcher?.excludeCnRedirect ||
      matcher?.excludeCfBlocked ||
      matcher?.maxFraudScore != null ||
      (matcher?.ispTypes?.length ?? 0) > 0 ||
      (matcher?.requireChecks?.length ?? 0) > 0 ||
      (matcher?.requireAnyCheck?.length ?? 0) > 0 ||
      grp.qualitySort?.enabled,
  );
}

function shortGroupTypeLabel(type: ProxyGroupSpec['type']): string {
  switch (type) {
    case 'select':
      return '手动';
    case 'url-test':
      return '测速';
    case 'fallback':
      return '容灾';
    case 'load-balance':
      return '均衡';
    default:
      return type;
  }
}

const SIM_PRESETS = [
  {
    group: 'AI 研发',
    items: [
      { label: 'ChatGPT (api.openai.com)', value: 'api.openai.com' },
      { label: 'Claude (claude.ai)', value: 'claude.ai' },
      {
        label: 'Gemini (generativelanguage.googleapis.com)',
        value: 'generativelanguage.googleapis.com',
      },
      { label: 'GitHub (github.com)', value: 'github.com' },
    ],
  },
  {
    group: '流媒体与社交',
    items: [
      { label: 'Netflix (www.netflix.com)', value: 'www.netflix.com' },
      { label: 'YouTube (www.youtube.com)', value: 'www.youtube.com' },
      { label: 'Telegram (web.telegram.org)', value: 'web.telegram.org' },
    ],
  },
  {
    group: '国内与直连 IP',
    items: [
      { label: '微信 (wx.qq.com)', value: 'wx.qq.com' },
      { label: '局域网 (192.168.1.1)', value: '192.168.1.1' },
      { label: '阿里 DNS (223.5.5.5)', value: '223.5.5.5' },
    ],
  },
] as const;

function encodeTargetRef(ref: TargetRef): string {
  return ref.kind === 'builtin' ? `builtin:${ref.target}` : `group:${ref.groupId}`;
}

function decodeTargetRef(raw: string): TargetRef {
  if (raw.startsWith('builtin:')) {
    const t = raw.slice('builtin:'.length);
    if (t === 'REJECT' || t === 'REJECT_DROP') return { kind: 'builtin', target: t };
    return { kind: 'builtin', target: 'DIRECT' };
  }
  return { kind: 'group', groupId: raw.slice('group:'.length) };
}

function targetDisplayLabel(ref: TargetRef, groups: readonly ProxyGroupSpec[]): string {
  if (ref.kind === 'builtin') return ref.target;
  return groups.find((g) => g.id === ref.groupId)?.name ?? ref.groupId;
}

const PLATFORM_OPTIONS: Array<{ id: DevicePlatform; label: string }> = [
  { id: 'router', label: '软路由' },
  { id: 'desktop', label: '桌面端' },
  { id: 'mobile', label: '移动端' },
];

type IspTypeValue = 'residential' | 'hosting' | 'business' | 'mobile';

const ISP_TYPE_OPTIONS: ReadonlyArray<{ id: IspTypeValue; label: string }> = [
  { id: 'residential', label: '家宽 residential' },
  { id: 'business', label: '商宽 business' },
  { id: 'hosting', label: '机房 hosting' },
  { id: 'mobile', label: '移动 mobile' },
];

const QUALITY_CHECK_OPTIONS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'openai', label: 'openai' },
  { id: 'claude', label: 'claude' },
  { id: 'gemini', label: 'gemini' },
  { id: 'copilot', label: 'copilot' },
  { id: 'netflix', label: 'netflix' },
  { id: 'disney', label: 'disney' },
  { id: 'youtube', label: 'youtube' },
  { id: 'tiktok', label: 'tiktok' },
];

const MAX_MULTIPLIER_CHIPS: ReadonlyArray<{ label: string; value: string }> = [
  { label: '不限', value: '' },
  { label: '≤0.5x', value: '0.5' },
  { label: '≤1.0x', value: '1' },
  { label: '≤1.5x', value: '1.5' },
  { label: '≤2.0x', value: '2' },
];

const AI_DEFAULT_CHECKS = ['openai', 'claude', 'gemini'] as const;

function parseOptionalPositiveNumber(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const n = Number(trimmed);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function parseOptionalClampedInt(raw: string, min: number, max: number): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const n = Math.round(Number(trimmed));
  if (!Number.isFinite(n)) return undefined;
  return Math.min(max, Math.max(min, n));
}

function toggleStringList(list: readonly string[], item: string): string[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

export function StrategyRulesPage({
  schemeIdParam,
  initialView,
}: {
  schemeIdParam: string | null;
  initialView?: StrategyViewMode;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [, setLocation] = useLocation();
  const searchStr = useSearch();
  const urlView = useMemo(() => {
    const raw = new URLSearchParams(searchStr).get('view');
    if (raw === 'edit' || raw === 'client' || raw === 'summary' || raw === 'catalog') return raw;
    return initialView ?? null;
  }, [searchStr, initialView]);

  const [viewMode, setViewMode] = useState<StrategyViewMode>(() => urlView ?? 'edit');

  useEffect(() => {
    if (urlView) setViewMode(urlView);
  }, [urlView]);
  const [draftIr, setDraftIr] = useState<TemplateIRv1 | null>(null);
  const [dirty, setDirty] = useState(false);

  // Sub-view 1 states
  const [portsExpanded, setPortsExpanded] = useState(false);
  const [filterGroupId, setFilterGroupId] = useState<string | null>(null);
  const [ruleSearch, setRuleSearch] = useState('');
  const [collapsedTiers, setCollapsedTiers] = useState<Record<string, boolean>>({});
  const [expandedRuleKey, setExpandedRuleKey] = useState<string | null>(null);
  const [excludeDraftByRs, setExcludeDraftByRs] = useState<Record<string, string>>({});

  // Simulator states
  const [simPortId, setSimPortId] = useState('main');
  const [simInput, setSimInput] = useState('api.openai.com');

  // Preview states
  const [clientPreviewTarget, setClientPreviewTarget] = useState<'mihomo' | 'singbox'>('mihomo');
  const [summaryFormat, setSummaryFormat] = useState<SummaryFormat>('mihomo');
  const [catalogSearch, setCatalogSearch] = useState('');

  // Dialogs
  const [newSchemeOpen, setNewSchemeOpen] = useState(false);
  const [newSchemeName, setNewSchemeName] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');

  const [addGroupOpen, setAddGroupOpen] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [addGroupKind, setAddGroupKind] = useState<'group' | 'relay'>('group');
  const [groupName, setGroupName] = useState('');
  const [groupType, setGroupType] = useState<ProxyGroupSpec['type']>('url-test');
  const [groupRegions, setGroupRegions] = useState('');
  const [groupAdvancedOpen, setGroupAdvancedOpen] = useState(false);
  const [groupMaxMultiplier, setGroupMaxMultiplier] = useState('');
  const [groupExcludeRegions, setGroupExcludeRegions] = useState('');
  const [groupExcludeKeywords, setGroupExcludeKeywords] = useState('');
  const [groupExcludeCnRedirect, setGroupExcludeCnRedirect] = useState(false);
  const [groupExcludeCfBlocked, setGroupExcludeCfBlocked] = useState(false);
  const [groupMaxFraudScore, setGroupMaxFraudScore] = useState('');
  const [groupMinSurvivingNodes, setGroupMinSurvivingNodes] = useState('');
  const [groupIspTypes, setGroupIspTypes] = useState<IspTypeValue[]>([]);
  const [groupRequireChecks, setGroupRequireChecks] = useState<string[]>([]);
  const [groupRequireAnyCheck, setGroupRequireAnyCheck] = useState<string[]>([]);
  const [groupQsEnabled, setGroupQsEnabled] = useState(false);
  const [groupQsPrioritizeResi, setGroupQsPrioritizeResi] = useState(true);
  const [groupQsPreferredChecks, setGroupQsPreferredChecks] = useState<string[]>([]);
  const [groupHcIntervalSec, setGroupHcIntervalSec] = useState('');
  const [groupHcToleranceMs, setGroupHcToleranceMs] = useState('');
  const [groupHcTimeoutMs, setGroupHcTimeoutMs] = useState('');
  const [groupHcMaxFailedTimes, setGroupHcMaxFailedTimes] = useState('');
  const [relayDialerGroupId, setRelayDialerGroupId] = useState('');
  const [relayLandingNodeId, setRelayLandingNodeId] = useState('');
  const [diffOpen, setDiffOpen] = useState(false);

  const [addCustomRuleOpen, setAddCustomRuleOpen] = useState(false);
  const [addCustomRuleSetOpen, setAddCustomRuleSetOpen] = useState(false);

  const templatesQuery = useQuery({
    queryKey: queryKeys.templates.all(),
    queryFn: api.listTemplates,
  });

  const sourcesQuery = useQuery({
    queryKey: queryKeys.sources.all(),
    queryFn: api.listSources,
  });

  const manualNodesQuery = useQuery({
    queryKey: queryKeys.manualNodes.all(),
    queryFn: api.listManualNodes,
  });

  const catalogQuery = useQuery({
    queryKey: ['catalog-rulesets'],
    queryFn: api.listCatalogRulesets,
    enabled: viewMode === 'catalog',
  });

  const schemes = templatesQuery.data ?? [];
  const selectedId = schemeIdParam ?? schemes[0]?.id ?? null;

  const detailQuery = useQuery({
    queryKey: queryKeys.templates.detail(selectedId),
    queryFn: () => api.getTemplate(selectedId ?? ''),
    enabled: Boolean(selectedId),
  });

  useEffect(() => {
    if (detailQuery.data) {
      const nextIr = structuredClone(detailQuery.data.ir);
      setDraftIr(nextIr);
      setDirty(false);
      setFilterGroupId(null);
      setExpandedRuleKey(null);
      // For large schemes (>12 groups), keep Core & AI expanded and fold secondary tiers by default
      // so the rule order table & port tester remain immediately visible above the fold.
      setCollapsedTiers(
        nextIr.groups.length > 12 ? { region: true, service: true, multiport: true } : {},
      );
    }
  }, [detailQuery.data]);

  const activeDetail = detailQuery.data ?? null;
  const ir = draftIr ?? activeDetail?.ir ?? null;

  const enabledSourceIds = useMemo(
    () => (sourcesQuery.data ?? []).filter((s) => s.enabled).map((s) => s.id),
    [sourcesQuery.data],
  );

  // Client view preview query (uses V3 global cleaning over all enabled sources by default)
  const clientPreviewQuery = useQuery({
    queryKey: ['v3-strategy-client-preview', selectedId, clientPreviewTarget, enabledSourceIds, ir],
    queryFn: () =>
      api.previewTemplate(selectedId ?? '', {
        ir: ir ?? undefined,
        useGlobalCleaning: true,
        sourceIds: enabledSourceIds,
        includeAllManualNodes: true,
        manualNodeIds: [],
        target: clientPreviewTarget,
        queryOverrides: {},
      }),
    enabled: viewMode === 'client' && Boolean(selectedId) && Boolean(ir) && sourcesQuery.isSuccess,
  });

  // Summary compiled file preview query (uses V3 global cleaning over all enabled sources by default)
  const summaryPreviewQuery = useQuery({
    queryKey: ['v3-strategy-summary', selectedId, summaryFormat, enabledSourceIds, ir],
    queryFn: async () => {
      if (summaryFormat === 'rules-flat') {
        const res = await api.previewTemplateRulesFlat(selectedId ?? '', {
          ir: ir ?? undefined,
          useGlobalCleaning: true,
          sourceIds: enabledSourceIds,
          includeAllManualNodes: true,
          manualNodeIds: [],
          target: 'mihomo',
          queryOverrides: {},
        });
        return { content: res.text, cleaningSource: res.cleaningSource };
      }
      const res = await api.previewTemplate(selectedId ?? '', {
        ir: ir ?? undefined,
        useGlobalCleaning: true,
        sourceIds: enabledSourceIds,
        includeAllManualNodes: true,
        manualNodeIds: [],
        target: summaryFormat as TargetFormat,
        queryOverrides: {},
      });
      return { content: res.content, cleaningSource: res.cleaningSource };
    },
    enabled: viewMode === 'summary' && Boolean(selectedId) && Boolean(ir) && sourcesQuery.isSuccess,
  });

  // Route simulator mutation
  const simMut = useMutation({
    mutationFn: () => {
      if (!ir) throw new Error('策略未加载');
      return api.simulateRoute({
        ir,
        input: simInput.trim(),
        portId: simPortId,
        platform: 'all',
      });
    },
    onError: (err) => toast.error('路由模拟失败', err instanceof Error ? err.message : String(err)),
  });

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!activeDetail || !ir) throw new Error('无待保存策略');
      return api.updateTemplate(activeDetail.id, {
        revision: activeDetail.revision,
        ir,
      });
    },
    onSuccess: (updated) => {
      void qc.invalidateQueries({ queryKey: queryKeys.templates.all() });
      void qc.setQueryData(queryKeys.templates.detail(updated.id), updated);
      setDirty(false);
      toast.success(updated.isBuiltin ? '已保存内置方案覆写' : '策略方案已保存');
    },
    onError: (err) => toast.error('保存失败', err instanceof Error ? err.message : String(err)),
  });

  const resetMut = useMutation({
    mutationFn: (id: string) => api.resetBuiltinTemplate(id),
    onSuccess: (updated) => {
      void qc.invalidateQueries({ queryKey: queryKeys.templates.all() });
      void qc.setQueryData(queryKeys.templates.detail(updated.id), updated);
      setDraftIr(structuredClone(updated.ir));
      setDirty(false);
      toast.success('已恢复官方内置默认配置');
    },
    onError: (err) => toast.error('恢复失败', err instanceof Error ? err.message : String(err)),
  });

  const cloneMut = useMutation({
    mutationFn: (id: string) => api.cloneTemplate(id),
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: queryKeys.templates.all() });
      setLocation(`/strategies/${created.id}`);
      toast.success('已复制为自定义副本', created.name);
    },
    onError: (err) => toast.error('复制失败', err instanceof Error ? err.message : String(err)),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.deleteTemplate(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.templates.all() });
      setLocation('/strategies');
      toast.success('已删除自定义方案');
    },
    onError: (err) => toast.error('删除失败', err instanceof Error ? err.message : String(err)),
  });

  const createBlankMut = useMutation({
    mutationFn: async () => {
      const name = newSchemeName.trim() || '新建策略方案';
      const blankIr = createDefaultTemplateIR({
        meta: { name, description: '', tags: [], presetOrigin: 'custom' },
      });
      return api.createTemplate({ name, description: '', ir: blankIr });
    },
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: queryKeys.templates.all() });
      setNewSchemeOpen(false);
      setNewSchemeName('');
      setLocation(`/strategies/${created.id}`);
      toast.success('已新建策略方案');
    },
    onError: (err) => toast.error('新建失败', err instanceof Error ? err.message : String(err)),
  });

  const importMut = useMutation({
    mutationFn: () => api.importTemplate({ content: importText.trim(), format: 'auto' }),
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: queryKeys.templates.all() });
      setImportOpen(false);
      setImportText('');
      setLocation(`/strategies/${created.id}`);
      toast.success('已导入策略方案', created.name);
    },
    onError: (err) => toast.error('导入失败', err instanceof Error ? err.message : String(err)),
  });

  const updateIr = (updater: (prev: TemplateIRv1) => TemplateIRv1) => {
    setDraftIr((prev) => {
      const base = prev ?? activeDetail?.ir;
      if (!base) return prev;
      return updater(base);
    });
    setDirty(true);
  };

  const handleExportV3 = async () => {
    if (!activeDetail) return;
    try {
      const text = await api.exportTemplateText(activeDetail.id, 'v3');
      const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeDetail.name}.subdeck-strategy-v3.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('已导出纯方案 JSON (subdeck.strategy.v3)');
    } catch (err) {
      toast.error('导出失败', err instanceof Error ? err.message : String(err));
    }
  };

  const unifiedRules = useMemo(() => (ir ? buildUnifiedRuleItems(ir) : []), [ir]);

  const tieredGroups = useMemo(() => {
    if (!ir) return [];
    const buckets: Record<GroupTierKey, ProxyGroupSpec[]> = {
      core: [],
      ai: [],
      region: [],
      service: [],
      multiport: [],
    };
    for (const grp of ir.groups) {
      buckets[classifyPolicyGroupTier(grp)].push(grp);
    }
    return GROUP_TIERS.map((meta) => ({
      ...meta,
      groups: buckets[meta.key],
    })).filter((tier) => tier.groups.length > 0);
  }, [ir]);

  const visibleRules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    return unifiedRules.filter((item) => {
      const tgt = item.kind === 'custom' ? item.rule.target : item.ruleSet.target;
      if (filterGroupId && !(tgt.kind === 'group' && tgt.groupId === filterGroupId)) {
        return false;
      }
      if (!q) return true;
      const label = item.kind === 'custom' ? item.rule.value : item.ruleSet.name;
      const kindText = item.kind === 'custom' ? item.rule.type : item.ruleSet.id;
      const targetName = targetDisplayLabel(tgt, ir?.groups ?? []);
      return (
        label.toLowerCase().includes(q) ||
        kindText.toLowerCase().includes(q) ||
        targetName.toLowerCase().includes(q)
      );
    });
  }, [unifiedRules, filterGroupId, ruleSearch, ir?.groups]);

  const visibleRuleKeys = useMemo(
    () => visibleRules.map((r) => `${r.kind}:${r.id}`),
    [visibleRules],
  );

  const handleMoveRule = (key: string, delta: -1 | 1) => {
    if (!ir) return;
    const nextOrder = reorderVisibleRuleEntries(unifiedRules, visibleRuleKeys, key, delta);
    updateIr((prev) => ({ ...prev, ruleOrder: nextOrder }));
  };

  const resetGroupFormState = () => {
    setGroupName('');
    setGroupType('url-test');
    setGroupRegions('');
    setGroupAdvancedOpen(false);
    setGroupMaxMultiplier('');
    setGroupExcludeRegions('');
    setGroupExcludeKeywords('');
    setGroupExcludeCnRedirect(false);
    setGroupExcludeCfBlocked(false);
    setGroupMaxFraudScore('');
    setGroupMinSurvivingNodes('');
    setGroupIspTypes([]);
    setGroupRequireChecks([]);
    setGroupRequireAnyCheck([]);
    setGroupQsEnabled(false);
    setGroupQsPrioritizeResi(true);
    setGroupQsPreferredChecks([]);
    setGroupHcIntervalSec('');
    setGroupHcToleranceMs('');
    setGroupHcTimeoutMs('');
    setGroupHcMaxFailedTimes('');
  };

  const activeAdvancedFilterCount = useMemo(() => {
    let count = 0;
    if (groupMaxMultiplier.trim()) count += 1;
    if (groupExcludeRegions.trim()) count += 1;
    if (groupExcludeKeywords.trim()) count += 1;
    if (groupExcludeCnRedirect) count += 1;
    if (groupExcludeCfBlocked) count += 1;
    if (groupMaxFraudScore.trim()) count += 1;
    if (groupMinSurvivingNodes.trim()) count += 1;
    if (groupIspTypes.length > 0) count += 1;
    if (groupRequireChecks.length > 0) count += 1;
    if (groupRequireAnyCheck.length > 0) count += 1;
    if (groupQsEnabled) count += 1;
    if (
      groupType !== 'select' &&
      (groupHcIntervalSec.trim() ||
        groupHcToleranceMs.trim() ||
        groupHcTimeoutMs.trim() ||
        groupHcMaxFailedTimes.trim())
    ) {
      count += 1;
    }
    return count;
  }, [
    groupMaxMultiplier,
    groupExcludeRegions,
    groupExcludeKeywords,
    groupExcludeCnRedirect,
    groupExcludeCfBlocked,
    groupMaxFraudScore,
    groupMinSurvivingNodes,
    groupIspTypes,
    groupRequireChecks,
    groupRequireAnyCheck,
    groupQsEnabled,
    groupType,
    groupHcIntervalSec,
    groupHcToleranceMs,
    groupHcTimeoutMs,
    groupHcMaxFailedTimes,
  ]);

  const openEditGroup = (grp: ProxyGroupSpec) => {
    setEditingGroupId(grp.id);
    setAddGroupKind('group');
    setGroupName(grp.name);
    setGroupType(grp.type);
    const dyn = grp.members.find((m) => m.kind === 'dynamic');
    const matcher = dyn && dyn.kind === 'dynamic' ? dyn.matcher : undefined;
    setGroupRegions(matcher ? matcher.regions.join(', ') : '');
    setGroupMaxMultiplier(matcher?.maxMultiplier != null ? String(matcher.maxMultiplier) : '');
    setGroupExcludeRegions(matcher ? matcher.excludeRegions.join(', ') : '');
    setGroupExcludeKeywords(matcher ? matcher.excludeKeywords.join(', ') : '');
    setGroupExcludeCnRedirect(Boolean(matcher?.excludeCnRedirect));
    setGroupExcludeCfBlocked(Boolean(matcher?.excludeCfBlocked));
    setGroupMaxFraudScore(matcher?.maxFraudScore != null ? String(matcher.maxFraudScore) : '');
    setGroupMinSurvivingNodes(
      matcher?.minSurvivingNodes != null ? String(matcher.minSurvivingNodes) : '',
    );
    setGroupIspTypes(matcher?.ispTypes ? [...matcher.ispTypes] : []);
    setGroupRequireChecks(matcher?.requireChecks ? [...matcher.requireChecks] : []);
    setGroupRequireAnyCheck(matcher?.requireAnyCheck ? [...matcher.requireAnyCheck] : []);

    setGroupQsEnabled(Boolean(grp.qualitySort?.enabled));
    setGroupQsPrioritizeResi(grp.qualitySort?.prioritizeResidential ?? true);
    setGroupQsPreferredChecks(
      grp.qualitySort?.preferredChecks ? [...grp.qualitySort.preferredChecks] : [],
    );

    setGroupHcIntervalSec(
      grp.healthCheck?.intervalSec != null ? String(grp.healthCheck.intervalSec) : '',
    );
    setGroupHcToleranceMs(
      grp.healthCheck?.toleranceMs != null ? String(grp.healthCheck.toleranceMs) : '',
    );
    setGroupHcTimeoutMs(
      grp.healthCheck?.timeoutMs != null ? String(grp.healthCheck.timeoutMs) : '',
    );
    setGroupHcMaxFailedTimes(
      grp.healthCheck?.maxFailedTimes != null ? String(grp.healthCheck.maxFailedTimes) : '',
    );

    const hasAdvanced =
      Boolean(
        matcher &&
          (matcher.maxMultiplier != null ||
            matcher.excludeRegions.length > 0 ||
            matcher.excludeKeywords.length > 0 ||
            matcher.excludeCnRedirect ||
            matcher.excludeCfBlocked ||
            matcher.maxFraudScore != null ||
            matcher.minSurvivingNodes != null ||
            (matcher.ispTypes && matcher.ispTypes.length > 0) ||
            (matcher.requireChecks && matcher.requireChecks.length > 0) ||
            (matcher.requireAnyCheck && matcher.requireAnyCheck.length > 0)),
      ) ||
      Boolean(grp.qualitySort?.enabled) ||
      Boolean(
        grp.healthCheck &&
          (grp.healthCheck.intervalSec != null ||
            grp.healthCheck.toleranceMs != null ||
            grp.healthCheck.timeoutMs != null ||
            grp.healthCheck.maxFailedTimes != null),
      );
    setGroupAdvancedOpen(hasAdvanced);
    setAddGroupOpen(true);
  };

  const openEditRelay = (rg: RelayGroupSpec) => {
    setEditingGroupId(rg.id);
    setAddGroupKind('relay');
    setGroupName(rg.name);
    const dialer = rg.relayMembers.find((m) => m.kind === 'group');
    setRelayDialerGroupId(
      dialer && dialer.kind === 'group' ? dialer.groupId : (ir?.groups[0]?.id ?? ''),
    );
    const landing = rg.landingMembers.find((m) => m.kind === 'node');
    setRelayLandingNodeId(landing && landing.kind === 'node' ? landing.nodeId : '');
    setAddGroupOpen(true);
  };

  const handleSafeDeleteGroup = (groupId: string, name: string) => {
    if (!ir) return;
    const fallbackRef: TargetRef = { kind: 'builtin', target: 'DIRECT' };
    const rewrite = (ref: TargetRef): TargetRef =>
      ref.kind === 'group' && ref.groupId === groupId ? fallbackRef : ref;
    let rewrittenCount = 0;
    const countAndRewrite = (ref: TargetRef): TargetRef => {
      if (ref.kind === 'group' && ref.groupId === groupId) {
        rewrittenCount += 1;
        return fallbackRef;
      }
      return ref;
    };
    updateIr((prev) => ({
      ...prev,
      finalTarget: countAndRewrite(prev.finalTarget),
      dns: {
        ...prev.dns,
        dnsProxyGroupId: prev.dns.dnsProxyGroupId === groupId ? null : prev.dns.dnsProxyGroupId,
      },
      groups: prev.groups
        .filter((g) => g.id !== groupId)
        .map((g) => ({
          ...g,
          dialer:
            g.dialer && g.dialer.kind === 'group' && g.dialer.groupId === groupId ? null : g.dialer,
          members: g.members.filter((m) => !(m.kind === 'group' && m.groupId === groupId)),
        })),
      relayGroups: (prev.relayGroups ?? []).map((rg) => ({
        ...rg,
        relayMembers: rg.relayMembers.filter((m) => !(m.kind === 'group' && m.groupId === groupId)),
      })),
      ruleSets: prev.ruleSets.map((rs) => ({
        ...rs,
        target: countAndRewrite(rs.target),
        ...(rs.excludeTarget ? { excludeTarget: rewrite(rs.excludeTarget) } : {}),
      })),
      customRules: prev.customRules.map((r) => ({
        ...r,
        target: countAndRewrite(r.target),
      })),
      portBindings: (prev.portBindings ?? []).map((b) => ({
        ...b,
        target: countAndRewrite(b.target),
        ruleMappings: b.ruleMappings.map((m) => ({
          ...m,
          target: countAndRewrite(m.target),
        })),
      })),
    }));
    if (filterGroupId === groupId) setFilterGroupId(null);
    if (rewrittenCount > 0) {
      toast.info(
        `已删除分组「${name}」`,
        `自动将 ${rewrittenCount} 处引用回退为 DIRECT，点击保存生效`,
      );
    }
  };

  const handleAddGroupSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!ir || !groupName.trim()) return;
    const id = editingGroupId ?? `grp-${Date.now().toString(36)}`;
    if (addGroupKind === 'relay') {
      const dialerId = relayDialerGroupId || ir.groups[0]?.id;
      if (!dialerId) return;
      const existingRelay = editingGroupId
        ? (ir.relayGroups ?? []).find((r) => r.id === editingGroupId)
        : undefined;
      const relay: RelayGroupSpec = {
        id,
        name: groupName.trim(),
        type: existingRelay?.type ?? 'select',
        enabled: existingRelay?.enabled ?? true,
        relayMembers: [{ kind: 'group', groupId: dialerId }],
        landingMembers: relayLandingNodeId
          ? [{ kind: 'node', nodeId: relayLandingNodeId }]
          : [
              {
                kind: 'dynamic',
                matcher: {
                  includeAll: true,
                  regions: [],
                  excludeRegions: [],
                  keywords: [],
                  excludeKeywords: [],
                  sourceIds: [],
                  protocols: [],
                },
              },
            ],
        isolateLandingNodes: existingRelay?.isolateLandingNodes ?? true,
      };
      updateIr((prev) => ({
        ...prev,
        relayGroups: editingGroupId
          ? (prev.relayGroups ?? []).map((r) => (r.id === editingGroupId ? relay : r))
          : [...(prev.relayGroups ?? []), relay],
      }));
    } else {
      const regions = groupRegions
        .split(/[,\s]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      const excludeRegions = groupExcludeRegions
        .split(/[,\s]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      const excludeKeywords = groupExcludeKeywords
        .split(/[,，]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const maxMultiplier = parseOptionalPositiveNumber(groupMaxMultiplier);
      const maxFraudScore = parseOptionalClampedInt(groupMaxFraudScore, 0, 100);
      const minSurvivingNodes = parseOptionalClampedInt(groupMinSurvivingNodes, 1, 50);

      const existingGroup = editingGroupId
        ? ir.groups.find((g) => g.id === editingGroupId)
        : undefined;
      const buildDyn = (
        prev?: Extract<ProxyGroupSpec['members'][number], { kind: 'dynamic' }>['matcher'],
      ): Extract<ProxyGroupSpec['members'][number], { kind: 'dynamic' }>['matcher'] => ({
        includeAll: regions.length === 0,
        regions,
        excludeRegions,
        keywords: prev?.keywords ?? [],
        excludeKeywords,
        sourceIds: prev?.sourceIds ?? [],
        protocols: prev?.protocols ?? [],
        ...(maxMultiplier != null ? { maxMultiplier } : {}),
        ...(prev?.rawRegex ? { rawRegex: prev.rawRegex } : {}),
        ...(prev?.rawExcludeRegex ? { rawExcludeRegex: prev.rawExcludeRegex } : {}),
        ...(prev?.onlyAlive !== undefined ? { onlyAlive: prev.onlyAlive } : {}),
        ...(prev?.preferActualRegion !== undefined
          ? { preferActualRegion: prev.preferActualRegion }
          : {}),
        ...(groupExcludeCnRedirect ? { excludeCnRedirect: true } : {}),
        ...(groupExcludeCfBlocked ? { excludeCfBlocked: true } : {}),
        ...(maxFraudScore != null ? { maxFraudScore } : {}),
        ...(minSurvivingNodes != null ? { minSurvivingNodes } : {}),
        ...(groupIspTypes.length > 0 ? { ispTypes: groupIspTypes } : {}),
        ...(groupRequireChecks.length > 0 ? { requireChecks: groupRequireChecks } : {}),
        ...(groupRequireAnyCheck.length > 0 ? { requireAnyCheck: groupRequireAnyCheck } : {}),
      });

      const hasAnyDynamicFilter =
        regions.length > 0 ||
        excludeRegions.length > 0 ||
        excludeKeywords.length > 0 ||
        maxMultiplier != null ||
        groupExcludeCnRedirect ||
        groupExcludeCfBlocked ||
        maxFraudScore != null ||
        minSurvivingNodes != null ||
        groupIspTypes.length > 0 ||
        groupRequireChecks.length > 0 ||
        groupRequireAnyCheck.length > 0;

      let nextMembers: ProxyGroupSpec['members'];
      if (existingGroup) {
        const dynIdx = existingGroup.members.findIndex((m) => m.kind === 'dynamic');
        if (dynIdx >= 0) {
          const cur = existingGroup.members[dynIdx];
          nextMembers = existingGroup.members.map((m, i) =>
            i === dynIdx && cur?.kind === 'dynamic'
              ? { kind: 'dynamic', matcher: buildDyn(cur.matcher) }
              : m,
          );
        } else if (hasAnyDynamicFilter) {
          nextMembers = [...existingGroup.members, { kind: 'dynamic', matcher: buildDyn() }];
        } else {
          nextMembers = existingGroup.members;
        }
      } else {
        nextMembers = [{ kind: 'dynamic', matcher: buildDyn() }];
      }

      const nextQualitySort: ProxyGroupSpec['qualitySort'] = groupQsEnabled
        ? {
            enabled: true,
            prioritizeResidential: groupQsPrioritizeResi,
            preferredChecks: groupQsPreferredChecks,
          }
        : undefined;

      let nextHealthCheck: ProxyGroupSpec['healthCheck'];
      if (groupType !== 'select') {
        const intervalSec = parseOptionalClampedInt(groupHcIntervalSec, 30, 86400);
        const toleranceMs = parseOptionalClampedInt(groupHcToleranceMs, 0, 5000);
        const timeoutMs = parseOptionalClampedInt(groupHcTimeoutMs, 1000, 30000);
        const maxFailedTimes = parseOptionalClampedInt(groupHcMaxFailedTimes, 1, 10);
        const prevHc = existingGroup?.healthCheck;
        const candidate: NonNullable<ProxyGroupSpec['healthCheck']> = {
          ...(prevHc?.url ? { url: prevHc.url } : {}),
          ...(prevHc?.lazy !== undefined ? { lazy: prevHc.lazy } : {}),
          ...(prevHc?.expectedStatus ? { expectedStatus: prevHc.expectedStatus } : {}),
          ...(intervalSec != null ? { intervalSec } : {}),
          ...(toleranceMs != null ? { toleranceMs } : {}),
          ...(timeoutMs != null ? { timeoutMs } : {}),
          ...(maxFailedTimes != null ? { maxFailedTimes } : {}),
        };
        if (Object.keys(candidate).length > 0) {
          nextHealthCheck = candidate;
        }
      }

      const spec: ProxyGroupSpec = {
        id,
        name: groupName.trim(),
        ...(existingGroup?.plainName ? { plainName: existingGroup.plainName } : {}),
        type: groupType,
        ...(existingGroup?.strategy ? { strategy: existingGroup.strategy } : {}),
        ...(existingGroup?.icon ? { icon: existingGroup.icon } : {}),
        hidden: existingGroup?.hidden ?? false,
        members: nextMembers,
        dialer: existingGroup?.dialer ?? null,
        foldWhenWeak: existingGroup?.foldWhenWeak ?? false,
        isFoldableRegionGroup: existingGroup?.isFoldableRegionGroup ?? false,
        isFallbackOtherGroup: existingGroup?.isFallbackOtherGroup ?? false,
        ...(nextQualitySort ? { qualitySort: nextQualitySort } : {}),
        ...(nextHealthCheck ? { healthCheck: nextHealthCheck } : {}),
      };
      updateIr((prev) => ({
        ...prev,
        groups: editingGroupId
          ? prev.groups.map((g) => (g.id === editingGroupId ? spec : g))
          : [...prev.groups, spec],
      }));
    }
    setAddGroupOpen(false);
    setEditingGroupId(null);
    resetGroupFormState();
  };

  const handleBindCatalogEntry = (entry: CatalogRuleSetEntry) => {
    if (!ir) return;
    if (ir.ruleSets.some((r) => r.id === entry.id || r.catalogId === entry.id)) {
      toast.info('当前方案已包含此规则集');
      return;
    }
    const defaultTarget: TargetRef = ir.groups[0]
      ? { kind: 'group', groupId: ir.groups[0].id }
      : { kind: 'builtin', target: 'DIRECT' };
    updateIr((prev) => ({
      ...prev,
      ruleSets: [
        ...prev.ruleSets,
        {
          id: entry.id,
          catalogId: entry.id,
          name: entry.name,
          category: entry.category,
          enabled: true,
          target: defaultTarget,
          noResolve: entry.noResolve,
          useLiveConverter: entry.useLiveConverter,
          excludedItems: [],
          sources: entry.sources,
        },
      ],
    }));
    toast.success(`已加入「${entry.name}」，点击保存生效`);
  };

  const targetOptions = useMemo(() => {
    if (!ir) return [] as Array<{ value: string; label: string }>;
    return [
      ...ir.groups.map((g) => ({ value: `group:${g.id}`, label: g.name })),
      { value: 'builtin:DIRECT', label: 'DIRECT 直连' },
      { value: 'builtin:REJECT', label: 'REJECT 阻断' },
      { value: 'builtin:REJECT_DROP', label: 'REJECT-DROP 静默丢弃' },
    ];
  }, [ir]);

  const filteredCatalog = useMemo(() => {
    const list = catalogQuery.data ?? [];
    const kw = catalogSearch.trim().toLowerCase();
    if (!kw) return list;
    return list.filter(
      (c) =>
        c.name.toLowerCase().includes(kw) ||
        c.id.toLowerCase().includes(kw) ||
        c.category.toLowerCase().includes(kw),
    );
  }, [catalogQuery.data, catalogSearch]);

  return (
    <div className="v3-master-detail">
      {/* Left Master Column: Routing Schemes */}
      <PanelCard>
        <PanelHead
          title="策略方案"
          count={schemes.length}
          right={
            <V3Dropdown
              label="+ 新增"
              size="xs"
              variant="secondary"
              items={[
                { label: '新建空白方案', onSelect: () => setNewSchemeOpen(true) },
                { label: '导入纯方案 (.json / .yaml)', onSelect: () => setImportOpen(true) },
              ]}
            />
          }
        />
        <div className="v3-master-scroll flex flex-col gap-1.5 p-2">
          {schemes.map((item) => {
            const active = selectedId === item.id && viewMode !== 'catalog';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setLocation(`/strategies/${item.id}`);
                  if (viewMode === 'catalog') setViewMode('edit');
                }}
                className={cn(
                  'cursor-pointer rounded-lg border p-2 text-left transition-colors',
                  active
                    ? 'border-indigo-500/60 bg-indigo-500/5'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700',
                )}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {item.name}
                  </span>
                  {item.isBuiltin ? (
                    item.isModified ? (
                      <SemanticBadge tone="amber">内置·已改</SemanticBadge>
                    ) : (
                      <SemanticBadge tone="sky">内置</SemanticBadge>
                    )
                  ) : (
                    <SemanticBadge tone="violet">自定义</SemanticBadge>
                  )}
                </div>
                <div className="mt-1 flex items-center justify-between gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>
                    {item.groupCount} 分组 · {item.ruleSetCount} 规则集
                  </span>
                  {item.upstreamChanged && <SemanticBadge tone="amber">官方已更新</SemanticBadge>}
                </div>
              </button>
            );
          })}
        </div>
      </PanelCard>

      {/* Right Workspace Column */}
      <div className="v3-detail-container space-y-3">
        <PanelCard>
          <PanelHead
            title={viewMode === 'catalog' ? '规则集仓库' : (activeDetail?.name ?? '选择策略方案')}
            leftExtra={
              viewMode !== 'catalog' && activeDetail ? (
                <div className="flex items-center gap-1.5">
                  {activeDetail.isBuiltin ? (
                    activeDetail.isModified ? (
                      <SemanticBadge tone="amber">内置已微调</SemanticBadge>
                    ) : (
                      <SemanticBadge tone="sky">官方内置</SemanticBadge>
                    )
                  ) : (
                    <SemanticBadge tone="violet">自定义</SemanticBadge>
                  )}
                  {activeDetail.upstreamChanged && (
                    <SemanticBadge tone="amber">官方已更新</SemanticBadge>
                  )}
                  {dirty && <SemanticBadge tone="amber">未保存</SemanticBadge>}
                </div>
              ) : undefined
            }
            right={
              <div className="flex flex-wrap items-center gap-1.5">
                {activeDetail && (
                  <V3Dropdown
                    label="操作"
                    size="xs"
                    items={[
                      {
                        label: '复制为自定义副本',
                        onSelect: () => cloneMut.mutate(activeDetail.id),
                      },
                      {
                        label: '导出纯方案 JSON (v3)',
                        onSelect: () => void handleExportV3(),
                      },
                      ...(activeDetail.isBuiltin && activeDetail.isModified
                        ? [
                            ...(activeDetail.officialIr
                              ? [
                                  {
                                    label: '查看与官方基线差异',
                                    icon: <GitCompare className="h-3.5 w-3.5" />,
                                    onSelect: () => setDiffOpen(true),
                                  },
                                ]
                              : []),
                            {
                              label: activeDetail.upstreamChanged
                                ? '恢复默认（采用新官方版）'
                                : '恢复默认配置',
                              onSelect: () => resetMut.mutate(activeDetail.id),
                            },
                          ]
                        : []),
                      ...(!activeDetail.isBuiltin
                        ? [
                            {
                              label: '删除当前方案',
                              danger: true,
                              onSelect: () => deleteMut.mutate(activeDetail.id),
                            },
                          ]
                        : []),
                    ]}
                  />
                )}

                {viewMode === 'edit' && activeDetail && (
                  <V3Button
                    variant="primary"
                    size="xs"
                    disabled={!dirty || saveMut.isPending}
                    onClick={() => saveMut.mutate()}
                  >
                    <Save className="h-3 w-3" />
                    <span>{saveMut.isPending ? '保存中...' : '保存'}</span>
                  </V3Button>
                )}
              </div>
            }
          />

          {/* Segmented View Tab Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/60 px-3 py-2 dark:border-slate-800/80 dark:bg-slate-900/40">
            <div
              role="tablist"
              aria-label="策略视图切换"
              className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200/80 bg-white/90 p-0.5 dark:border-slate-800 dark:bg-slate-950/70"
            >
              {(
                [
                  { id: 'edit', label: '分流编排', icon: Layers },
                  { id: 'client', label: '客户端分组预览', icon: LayoutGrid },
                  { id: 'summary', label: '汇总文件预览', icon: FileCode2 },
                  { id: 'catalog', label: '规则集仓库', icon: BookOpen },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = viewMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    role="tab"
                    aria-selected={active}
                    type="button"
                    onClick={() => setViewMode(tab.id)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                      active
                        ? 'bg-indigo-600 text-white shadow-xs dark:bg-indigo-500'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100',
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
            {ir && viewMode === 'edit' && (
              <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>{ir.groups.length} 代理分组</span>
                <span>·</span>
                <span>{ir.ruleSets.length} 规则集</span>
                <span>·</span>
                <span>{ir.customRules.length} 自定义规则</span>
              </div>
            )}
          </div>

          {/* View 4: Ruleset Catalog */}
          {viewMode === 'catalog' && (
            <div className="space-y-2 p-3">
              <input
                type="search"
                className="v3-input w-full sm:max-w-xs"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="筛选内置规则集名称、ID 或分类..."
              />
              <section className="v3-table-wrap max-h-[64vh]" aria-label="规则集仓库列表">
                <table className="v3-table">
                  <thead>
                    <tr>
                      <th>规则集名称 / ID</th>
                      <th>分类与格式</th>
                      <th>特性</th>
                      <th className="text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCatalog.map((entry) => (
                      <tr key={entry.id}>
                        <td data-label="规则集">
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-900 dark:text-slate-100">
                              {entry.name}
                            </p>
                            <p className="truncate font-mono text-[10px] text-slate-400">
                              {entry.id}
                            </p>
                          </div>
                        </td>
                        <td data-label="分类格式">
                          <div className="flex items-center gap-1">
                            <SemanticBadge tone="sky">{entry.category}</SemanticBadge>
                            {entry.sources.mihomo && (
                              <SemanticBadge tone="neutral">
                                {entry.sources.mihomo.behavior}/{entry.sources.mihomo.format}
                              </SemanticBadge>
                            )}
                          </div>
                        </td>
                        <td data-label="特性">
                          {entry.noResolve ? (
                            <SemanticBadge tone="emerald">
                              <ShieldCheck className="h-3 w-3" />免 DNS 解析
                            </SemanticBadge>
                          ) : (
                            <span className="text-[11px] text-slate-400">标准解析</span>
                          )}
                        </td>
                        <td data-label="操作" className="text-right">
                          <V3Button
                            variant="secondary"
                            size="xs"
                            disabled={!ir}
                            onClick={() => handleBindCatalogEntry(entry)}
                          >
                            + 加入方案
                          </V3Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </div>
          )}

          {/* View 2: Client Group Preview */}
          {viewMode === 'client' && (
            <div className="space-y-3 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <label htmlFor="client-preview-target" className="text-xs text-slate-500">
                    目标客户端
                  </label>
                  <select
                    id="client-preview-target"
                    className="v3-select"
                    value={clientPreviewTarget}
                    onChange={(e) => setClientPreviewTarget(e.target.value as 'mihomo' | 'singbox')}
                  >
                    <option value="mihomo">Mihomo / Clash Meta</option>
                    <option value="singbox">Sing-box 1.12+</option>
                  </select>
                </div>
                {clientPreviewQuery.data && (
                  <span className="font-mono text-[11px] text-slate-500">
                    {clientPreviewQuery.data.stats.emittedGroupCount} 分组 ·{' '}
                    {clientPreviewQuery.data.stats.survivingNodeCount} 节点
                  </span>
                )}
              </div>

              <ClientViewPreview
                clientView={clientPreviewQuery.data?.clientView}
                loading={clientPreviewQuery.isLoading || clientPreviewQuery.isFetching}
              />
            </div>
          )}

          {/* View 3: Summary Compiled File Preview */}
          {viewMode === 'summary' && (
            <div className="space-y-3 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <label htmlFor="summary-fmt-select" className="text-xs text-slate-500">
                    汇总格式
                  </label>
                  <select
                    id="summary-fmt-select"
                    className="v3-select"
                    value={summaryFormat}
                    onChange={(e) => setSummaryFormat(e.target.value as SummaryFormat)}
                  >
                    <option value="mihomo">Mihomo YAML</option>
                    <option value="singbox">Sing-box JSON</option>
                    <option value="mihomo-js">Mihomo JS 覆写脚本</option>
                    <option value="rules-flat">汇总规则表 (rules-flat)</option>
                  </select>
                </div>
                {summaryPreviewQuery.data?.cleaningSource && (
                  <SemanticBadge tone="neutral">
                    清洗源：
                    {summaryPreviewQuery.data.cleaningSource === 'global'
                      ? '全局清洗'
                      : '方案内建管道'}
                  </SemanticBadge>
                )}
              </div>

              <V3CodeViewer
                content={summaryPreviewQuery.data?.content ?? ''}
                label={summaryFormat}
                loading={summaryPreviewQuery.isFetching}
                filename={`${activeDetail?.name ?? 'strategy'}.${summaryFormat === 'singbox' ? 'json' : summaryFormat === 'mihomo-js' ? 'js' : summaryFormat === 'rules-flat' ? 'txt' : 'yaml'}`}
              />
            </div>
          )}

          {/* View 1: Strategy Orchestration */}
          {viewMode === 'edit' && ir && (
            <div className="space-y-3 p-3">
              {/* 1. Visual Custom Multi-Port & Rule Binding Panel */}
              <PortBindingsPanel
                ir={ir}
                targetOptions={targetOptions}
                expanded={portsExpanded}
                onToggleExpanded={() => setPortsExpanded((v) => !v)}
                onUpdateIr={updateIr}
                onSelectSimPort={(portId) => {
                  setSimPortId(portId);
                  toast.info('已切换至该端口进行右侧命中测试');
                }}
              />

              {/* 2. Proxy Groups & Two-Hop Relay Groups */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      代理分组与链式代理 ({ir.groups.length + (ir.relayGroups?.length ?? 0)})
                    </span>
                    {filterGroupId && (
                      <button
                        type="button"
                        onClick={() => setFilterGroupId(null)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded bg-indigo-500/12 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300"
                      >
                        <span>
                          已按「{ir.groups.find((g) => g.id === filterGroupId)?.name}」筛选规则
                        </span>
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {tieredGroups.length > 2 && (
                      <V3Button
                        variant="ghost"
                        size="xs"
                        onClick={() => {
                          const anyCollapsed = tieredGroups.some((t) =>
                            Boolean(collapsedTiers[t.key]),
                          );
                          setCollapsedTiers(
                            anyCollapsed ? {} : { region: true, service: true, multiport: true },
                          );
                        }}
                      >
                        {tieredGroups.some((t) => Boolean(collapsedTiers[t.key]))
                          ? '全部展开'
                          : '仅看核心与 AI'}
                      </V3Button>
                    )}
                    <V3Dropdown
                      label="+ 添加分组"
                      size="xs"
                      items={[
                        {
                          label: '普通策略 / 测速分组',
                          onSelect: () => {
                            setEditingGroupId(null);
                            setAddGroupKind('group');
                            resetGroupFormState();
                            setAddGroupOpen(true);
                          },
                        },
                        {
                          label: '两跳链式代理组',
                          onSelect: () => {
                            setEditingGroupId(null);
                            setAddGroupKind('relay');
                            setGroupName('');
                            setRelayDialerGroupId(ir.groups[0]?.id ?? '');
                            setRelayLandingNodeId('');
                            setAddGroupOpen(true);
                          },
                        },
                      ]}
                    />
                  </div>
                </div>

                <div className="space-y-1.5 rounded-lg border border-slate-200/80 bg-slate-50/40 p-2 dark:border-slate-800/80 dark:bg-slate-950/30">
                  {tieredGroups.map((tier) => {
                    const isCollapsed = Boolean(collapsedTiers[tier.key]);
                    return (
                      <div
                        key={tier.key}
                        className="rounded-md border border-slate-200/70 bg-white/80 px-2.5 py-1.5 dark:border-slate-800/70 dark:bg-slate-900/60"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedTiers((prev) => ({
                              ...prev,
                              [tier.key]: !prev[tier.key],
                            }))
                          }
                          className="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
                        >
                          <div className="flex items-center gap-1.5">
                            {isCollapsed ? (
                              <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                            )}
                            <SemanticBadge tone={tier.badgeTone}>{tier.label}</SemanticBadge>
                            <span className="font-mono text-[10px] text-slate-400">
                              {tier.groups.length} 组
                            </span>
                          </div>
                          {isCollapsed && (
                            <span className="truncate text-[10px] text-slate-400">
                              {tier.groups
                                .slice(0, 4)
                                .map((g) => g.name)
                                .join(' · ')}
                              {tier.groups.length > 4 ? ' …' : ''}
                            </span>
                          )}
                        </button>

                        {!isCollapsed && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {tier.groups.map((grp) => {
                              const active = filterGroupId === grp.id;
                              const hasAdv = hasAdvancedQualityFilter(grp);
                              return (
                                <div
                                  key={grp.id}
                                  className={cn(
                                    'group inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs transition-colors',
                                    active
                                      ? 'border-indigo-500 bg-indigo-500/12 text-indigo-700 ring-1 ring-indigo-500/30 dark:text-indigo-300'
                                      : 'border-slate-200/90 bg-slate-50/70 hover:border-slate-300 hover:bg-white dark:border-slate-700/80 dark:bg-slate-900/90 dark:hover:border-slate-600',
                                  )}
                                >
                                  <button
                                    type="button"
                                    title="点击按此分组筛选下方规则"
                                    onClick={() =>
                                      setFilterGroupId((cur) => (cur === grp.id ? null : grp.id))
                                    }
                                    className="cursor-pointer font-medium"
                                  >
                                    {grp.name}
                                  </button>
                                  <span
                                    title={`策略类型：${grp.type}`}
                                    className="rounded bg-slate-200/70 px-1 py-0.25 text-[9px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                                  >
                                    {shortGroupTypeLabel(grp.type)}
                                  </span>
                                  {hasAdv && (
                                    <span
                                      title="已启用高级质量筛选或排序"
                                      className="inline-flex text-indigo-500 dark:text-indigo-400"
                                    >
                                      <SlidersHorizontal className="h-2.5 w-2.5" />
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    aria-label={`编辑分组 ${grp.name}`}
                                    onClick={() => openEditGroup(grp)}
                                    className="ml-0.5 cursor-pointer text-slate-400 hover:text-indigo-600"
                                  >
                                    <Pencil className="h-2.5 w-2.5" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`删除分组 ${grp.name}`}
                                    onClick={() => handleSafeDeleteGroup(grp.id, grp.name)}
                                    className="cursor-pointer text-slate-400 hover:text-rose-600"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {(ir.relayGroups?.length ?? 0) > 0 && (
                    <div className="rounded-md border border-violet-200/70 bg-violet-50/40 px-2.5 py-1.5 dark:border-violet-900/50 dark:bg-violet-950/20">
                      <div className="flex items-center gap-1.5">
                        <SemanticBadge tone="violet">两跳链式</SemanticBadge>
                        <span className="font-mono text-[10px] text-slate-400">
                          {ir.relayGroups?.length ?? 0} 组
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {(ir.relayGroups ?? []).map((rg) => (
                          <div
                            key={rg.id}
                            className="inline-flex items-center gap-1.5 rounded-md border border-violet-500/35 bg-violet-500/10 px-2 py-0.5 text-xs text-violet-700 dark:text-violet-300"
                          >
                            <span className="font-semibold">{rg.name}</span>
                            <ArrowRight className="h-3 w-3 opacity-70" />
                            <span className="text-[10px]">两跳链式</span>
                            <button
                              type="button"
                              aria-label={`编辑链式代理组 ${rg.name}`}
                              onClick={() => openEditRelay(rg)}
                              className="cursor-pointer opacity-70 hover:text-indigo-600"
                            >
                              <Pencil className="h-2.5 w-2.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`删除链式代理组 ${rg.name}`}
                              onClick={() =>
                                updateIr((prev) => ({
                                  ...prev,
                                  relayGroups: (prev.relayGroups ?? []).filter(
                                    (r) => r.id !== rg.id,
                                  ),
                                }))
                              }
                              className="cursor-pointer opacity-70 hover:text-rose-600"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* 3. Lower 7:5 Split — Unified Rule Pipeline Order & Route Simulator */}
              <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
                {/* Left 7 cols: Rule Order Table (click row to expand) */}
                <div className="min-w-0 rounded-lg border border-slate-200 xl:col-span-7 dark:border-slate-800">
                  <div className="panel-head">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold">分流规则顺序</span>
                      <SemanticBadge tone="neutral">{visibleRules.length}</SemanticBadge>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div className="relative">
                        <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                        <input
                          type="search"
                          value={ruleSearch}
                          onChange={(e) => setRuleSearch(e.target.value)}
                          placeholder="筛选规则..."
                          className="v3-input h-6 w-32 pl-6 text-[11px] sm:w-40"
                        />
                      </div>
                      <V3Dropdown
                        label="+ 新增规则"
                        size="xs"
                        items={[
                          {
                            label: '自定义规则（单条 / 批量粘贴）',
                            onSelect: () => setAddCustomRuleOpen(true),
                          },
                          {
                            label: '自定义规则集（内联包 / 远程 URL）',
                            onSelect: () => setAddCustomRuleSetOpen(true),
                          },
                        ]}
                      />
                    </div>
                  </div>

                  <div className="max-h-[460px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                    {visibleRules.map((item) => {
                      const key = `${item.kind}:${item.id}`;
                      const expanded = expandedRuleKey === key;
                      const enabled =
                        item.kind === 'custom' ? item.rule.enabled : item.ruleSet.enabled;
                      const target =
                        item.kind === 'custom' ? item.rule.target : item.ruleSet.target;

                      return (
                        <div
                          key={key}
                          className={cn(
                            'px-2.5 py-1.5 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-900/40',
                            !enabled && 'opacity-55',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedRuleKey((cur) => (cur === key ? null : key))
                              }
                              className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                            >
                              {expanded ? (
                                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              )}
                              <SemanticBadge tone={item.kind === 'custom' ? 'violet' : 'sky'}>
                                {item.kind === 'custom' ? item.rule.type : '规则集'}
                              </SemanticBadge>
                              <span
                                className={cn(
                                  'truncate text-xs font-medium text-slate-900 dark:text-slate-100',
                                  !enabled && 'line-through',
                                )}
                              >
                                {item.kind === 'custom' ? item.rule.value : item.ruleSet.name}
                              </span>
                              {item.kind === 'ruleset' &&
                                (item.ruleSet.sources.inlineRules?.length ?? 0) > 0 && (
                                  <SemanticBadge tone="emerald">
                                    内联 {item.ruleSet.sources.inlineRules?.length}
                                  </SemanticBadge>
                                )}
                              {item.kind === 'ruleset' &&
                                (item.ruleSet.excludedItems?.length ?? 0) > 0 && (
                                  <SemanticBadge tone="amber">
                                    排除 {item.ruleSet.excludedItems?.length}
                                  </SemanticBadge>
                                )}
                              {item.kind === 'custom' && (item.rule.ports?.length ?? 0) > 0 && (
                                <SemanticBadge tone="indigo">
                                  {item.rule.ports?.length === 1
                                    ? item.rule.ports[0] === 'main'
                                      ? '仅 7890'
                                      : `仅 :${(ir.portBindings ?? []).find((b) => b.id === item.rule.ports?.[0])?.port ?? item.rule.ports[0]}`
                                    : `${item.rule.ports?.length} 端口`}
                                </SemanticBadge>
                              )}
                              {item.kind === 'custom' && item.rule.comment && (
                                <span className="hidden truncate text-[10px] text-slate-400 sm:inline">
                                  · {item.rule.comment}
                                </span>
                              )}
                            </button>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <select
                                aria-label="规则分流目标"
                                className="v3-select h-6 text-[11px]"
                                value={encodeTargetRef(target)}
                                onChange={(e) => {
                                  const nextTarget = decodeTargetRef(e.target.value);
                                  updateIr((prev) =>
                                    item.kind === 'custom'
                                      ? {
                                          ...prev,
                                          customRules: prev.customRules.map((r) =>
                                            r.id === item.id ? { ...r, target: nextTarget } : r,
                                          ),
                                        }
                                      : {
                                          ...prev,
                                          ruleSets: prev.ruleSets.map((rs) =>
                                            rs.id === item.id ? { ...rs, target: nextTarget } : rs,
                                          ),
                                        },
                                  );
                                }}
                              >
                                {targetOptions.map((o) => (
                                  <option key={o.value} value={o.value}>
                                    {o.label}
                                  </option>
                                ))}
                              </select>

                              <V3Switch
                                checked={enabled}
                                ariaLabel="启停此规则"
                                onCheckedChange={(next) =>
                                  updateIr((prev) =>
                                    item.kind === 'custom'
                                      ? {
                                          ...prev,
                                          customRules: prev.customRules.map((r) =>
                                            r.id === item.id ? { ...r, enabled: next } : r,
                                          ),
                                        }
                                      : {
                                          ...prev,
                                          ruleSets: prev.ruleSets.map((rs) =>
                                            rs.id === item.id ? { ...rs, enabled: next } : rs,
                                          ),
                                        },
                                  )
                                }
                              />
                            </div>
                          </div>

                          {/* Expanded inline editor + visible-only Up/Down reorder */}
                          {expanded && (
                            <div className="mt-2 space-y-2 rounded-lg bg-slate-50 p-2.5 text-xs dark:bg-slate-950/60">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[11px] text-slate-500">
                                  优先级与细节（排序仅在当前可见列表间交换）
                                </span>
                                <div className="flex items-center gap-1">
                                  <V3Button
                                    variant="secondary"
                                    size="xs"
                                    onClick={() => handleMoveRule(key, -1)}
                                  >
                                    <ArrowUp className="h-3 w-3" />
                                    <span>上移</span>
                                  </V3Button>
                                  <V3Button
                                    variant="secondary"
                                    size="xs"
                                    onClick={() => handleMoveRule(key, 1)}
                                  >
                                    <ArrowDown className="h-3 w-3" />
                                    <span>下移</span>
                                  </V3Button>
                                  <V3Button
                                    variant="danger"
                                    size="xs"
                                    onClick={() =>
                                      updateIr((prev) =>
                                        item.kind === 'custom'
                                          ? {
                                              ...prev,
                                              customRules: prev.customRules.filter(
                                                (r) => r.id !== item.id,
                                              ),
                                            }
                                          : {
                                              ...prev,
                                              ruleSets: prev.ruleSets.filter(
                                                (rs) => rs.id !== item.id,
                                              ),
                                            },
                                      )
                                    }
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </V3Button>
                                </div>
                              </div>

                              {item.kind === 'ruleset' ? (
                                <div className="space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <V3Switch
                                      checked={item.ruleSet.noResolve}
                                      label="附加 ,no-resolve 免 DNS 解析"
                                      onCheckedChange={(v) =>
                                        updateIr((prev) => ({
                                          ...prev,
                                          ruleSets: prev.ruleSets.map((rs) =>
                                            rs.id === item.id ? { ...rs, noResolve: v } : rs,
                                          ),
                                        }))
                                      }
                                    />
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-[11px] text-slate-500">
                                        排除旁路目标
                                      </span>
                                      <select
                                        className="v3-select h-6 text-[11px]"
                                        value={
                                          item.ruleSet.excludeTarget
                                            ? encodeTargetRef(item.ruleSet.excludeTarget)
                                            : 'auto'
                                        }
                                        onChange={(e) =>
                                          updateIr((prev) => ({
                                            ...prev,
                                            ruleSets: prev.ruleSets.map((rs) =>
                                              rs.id === item.id
                                                ? {
                                                    ...rs,
                                                    excludeTarget:
                                                      e.target.value === 'auto'
                                                        ? undefined
                                                        : decodeTargetRef(e.target.value),
                                                  }
                                                : rs,
                                            ),
                                          }))
                                        }
                                      >
                                        <option value="auto">自动（代理→直连 / 直连→兜底）</option>
                                        {targetOptions.map((o) => (
                                          <option key={o.value} value={o.value}>
                                            {o.label}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[11px] text-slate-500">排除项：</span>
                                    {(item.ruleSet.excludedItems ?? []).map((ex) => (
                                      <button
                                        key={ex}
                                        type="button"
                                        onClick={() =>
                                          updateIr((prev) => ({
                                            ...prev,
                                            ruleSets: prev.ruleSets.map((rs) =>
                                              rs.id === item.id
                                                ? {
                                                    ...rs,
                                                    excludedItems: (rs.excludedItems ?? []).filter(
                                                      (x) => x !== ex,
                                                    ),
                                                  }
                                                : rs,
                                            ),
                                          }))
                                        }
                                        className="inline-flex cursor-pointer items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[11px] text-amber-700 dark:text-amber-300"
                                      >
                                        <span>{ex}</span>
                                        <X className="h-2.5 w-2.5" />
                                      </button>
                                    ))}
                                    <input
                                      className="v3-input h-6 w-40 font-mono text-[11px]"
                                      placeholder="+ 域名/IP 回车排除"
                                      value={excludeDraftByRs[item.id] ?? ''}
                                      onChange={(e) =>
                                        setExcludeDraftByRs((prev) => ({
                                          ...prev,
                                          [item.id]: e.target.value,
                                        }))
                                      }
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          const val = (excludeDraftByRs[item.id] ?? '').trim();
                                          if (!val) return;
                                          updateIr((prev) => ({
                                            ...prev,
                                            ruleSets: prev.ruleSets.map((rs) =>
                                              rs.id === item.id
                                                ? {
                                                    ...rs,
                                                    excludedItems: Array.from(
                                                      new Set([...(rs.excludedItems ?? []), val]),
                                                    ),
                                                  }
                                                : rs,
                                            ),
                                          }));
                                          setExcludeDraftByRs((prev) => ({
                                            ...prev,
                                            [item.id]: '',
                                          }));
                                        }
                                      }}
                                    />
                                  </div>
                                  {item.ruleSet.sources.inlineRules && (
                                    <div className="space-y-1 border-t border-slate-200/70 pt-2 dark:border-slate-800">
                                      <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                        内联规则内容（每行一条，支持 Clash 语法）
                                      </span>
                                      <textarea
                                        rows={4}
                                        className="w-full rounded border border-slate-200 bg-white p-2 font-mono text-[11px] outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900"
                                        value={item.ruleSet.sources.inlineRules.join('\n')}
                                        onChange={(e) => {
                                          const lines = e.target.value
                                            .split(/\r?\n/)
                                            .map((l) => l.trim())
                                            .filter(Boolean);
                                          updateIr((prev) => ({
                                            ...prev,
                                            ruleSets: prev.ruleSets.map((rs) =>
                                              rs.id === item.id
                                                ? {
                                                    ...rs,
                                                    sources: {
                                                      ...rs.sources,
                                                      inlineRules: lines,
                                                    },
                                                  }
                                                : rs,
                                            ),
                                          }));
                                        }}
                                      />
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <div className="space-y-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <select
                                      className="v3-select h-7 font-mono text-[11px]"
                                      value={item.rule.type}
                                      onChange={(e) =>
                                        updateIr((prev) => ({
                                          ...prev,
                                          customRules: prev.customRules.map((r) =>
                                            r.id === item.id
                                              ? { ...r, type: e.target.value as CustomRule['type'] }
                                              : r,
                                          ),
                                        }))
                                      }
                                    >
                                      {CustomRuleTypeSchema.options.map((t) => (
                                        <option key={t} value={t}>
                                          {t}
                                        </option>
                                      ))}
                                    </select>
                                    <input
                                      className="v3-input h-7 flex-1 font-mono text-[11px]"
                                      value={item.rule.value}
                                      onChange={(e) =>
                                        updateIr((prev) => ({
                                          ...prev,
                                          customRules: prev.customRules.map((r) =>
                                            r.id === item.id ? { ...r, value: e.target.value } : r,
                                          ),
                                        }))
                                      }
                                    />
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <select
                                      aria-label="自定义规则生效位置"
                                      className="v3-select h-6 text-[10px]"
                                      value={item.rule.position}
                                      onChange={(e) =>
                                        updateIr((prev) => ({
                                          ...prev,
                                          customRules: prev.customRules.map((r) =>
                                            r.id === item.id
                                              ? {
                                                  ...r,
                                                  position: e.target
                                                    .value as CustomRule['position'],
                                                }
                                              : r,
                                          ),
                                        }))
                                      }
                                    >
                                      <option value="top">置顶优先 (top)</option>
                                      <option value="before-final">兜底前 (before-final)</option>
                                    </select>
                                    <input
                                      aria-label="自定义规则备注"
                                      className="v3-input h-6 min-w-[120px] flex-1 text-[11px]"
                                      value={item.rule.comment ?? ''}
                                      placeholder="备注（可选）..."
                                      onChange={(e) =>
                                        updateIr((prev) => ({
                                          ...prev,
                                          customRules: prev.customRules.map((r) =>
                                            r.id === item.id
                                              ? {
                                                  ...r,
                                                  comment: e.target.value.trim() || undefined,
                                                }
                                              : r,
                                          ),
                                        }))
                                      }
                                    />
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[11px] text-slate-500">生效端口：</span>
                                    {[
                                      { id: 'main', label: '7890 主口' },
                                      ...(ir.portBindings ?? []).map((b) => ({
                                        id: b.id,
                                        label: `:${b.port} ${b.name}`,
                                      })),
                                    ].map((portOpt) => {
                                      const active = (item.rule.ports ?? []).includes(portOpt.id);
                                      return (
                                        <button
                                          key={portOpt.id}
                                          type="button"
                                          onClick={() =>
                                            updateIr((prev) => ({
                                              ...prev,
                                              customRules: prev.customRules.map((r) => {
                                                if (r.id !== item.id) return r;
                                                const cur = r.ports ?? [];
                                                const next = active
                                                  ? cur.filter((x) => x !== portOpt.id)
                                                  : [...cur, portOpt.id];
                                                return {
                                                  ...r,
                                                  ports: next.length > 0 ? next : undefined,
                                                };
                                              }),
                                            }))
                                          }
                                          className={cn(
                                            'cursor-pointer rounded border px-1.5 py-0.5 text-[10px]',
                                            active
                                              ? 'border-indigo-500 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
                                              : 'border-slate-200 text-slate-500 dark:border-slate-700',
                                          )}
                                        >
                                          {portOpt.label}
                                        </button>
                                      );
                                    })}
                                    {(item.rule.ports?.length ?? 0) === 0 && (
                                      <span className="text-[10px] text-slate-400">全端口生效</span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-[11px] text-slate-500">生效平台：</span>
                                      {PLATFORM_OPTIONS.map((plat) => {
                                        const active = (item.rule.platforms ?? []).includes(
                                          plat.id,
                                        );
                                        return (
                                          <button
                                            key={plat.id}
                                            type="button"
                                            onClick={() =>
                                              updateIr((prev) => ({
                                                ...prev,
                                                customRules: prev.customRules.map((r) => {
                                                  if (r.id !== item.id) return r;
                                                  const cur = r.platforms ?? [];
                                                  const next = active
                                                    ? cur.filter((x) => x !== plat.id)
                                                    : [...cur, plat.id];
                                                  return {
                                                    ...r,
                                                    platforms: next.length > 0 ? next : undefined,
                                                  };
                                                }),
                                              }))
                                            }
                                            className={cn(
                                              'cursor-pointer rounded border px-1.5 py-0.5 text-[10px]',
                                              active
                                                ? 'border-indigo-500 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
                                                : 'border-slate-200 text-slate-500 dark:border-slate-700',
                                            )}
                                          >
                                            {plat.label}
                                          </button>
                                        );
                                      })}
                                      {(item.rule.platforms?.length ?? 0) === 0 && (
                                        <span className="text-[10px] text-slate-400">全平台</span>
                                      )}
                                    </div>
                                    <V3Switch
                                      checked={Boolean(item.rule.noResolve)}
                                      label="no-resolve"
                                      onCheckedChange={(v) =>
                                        updateIr((prev) => ({
                                          ...prev,
                                          customRules: prev.customRules.map((r) =>
                                            r.id === item.id ? { ...r, noResolve: v } : r,
                                          ),
                                        }))
                                      }
                                    />
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Right 5 cols: Port Route Simulator (<select> + <optgroup>) */}
                <div className="min-w-0 rounded-lg border border-slate-200 xl:col-span-5 dark:border-slate-800">
                  <div className="panel-head">
                    <span className="text-xs font-semibold">端口命中测试</span>
                    <select
                      aria-label="模拟入站端口"
                      className="v3-select h-6 text-[11px]"
                      value={simPortId}
                      onChange={(e) => setSimPortId(e.target.value)}
                    >
                      <option value="main">7890 主口</option>
                      {(ir.portBindings ?? [])
                        .filter((b) => b.enabled)
                        .map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.port} ({b.name})
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="space-y-2.5 p-3">
                    <div className="flex gap-1.5">
                      <input
                        className="v3-input flex-1 font-mono"
                        value={simInput}
                        onChange={(e) => setSimInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && simInput.trim()) simMut.mutate();
                        }}
                        placeholder="输入域名或 IP，回车测试..."
                      />
                      <V3Button
                        variant="primary"
                        size="sm"
                        disabled={!simInput.trim() || simMut.isPending}
                        onClick={() => simMut.mutate()}
                      >
                        <Play className="h-3 w-3" />
                        <span>测试</span>
                      </V3Button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      {QUICK_SIM_DOMAINS.map((item) => (
                        <button
                          key={item.value}
                          type="button"
                          onClick={() => setSimInput(item.value)}
                          className={cn(
                            'cursor-pointer rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors',
                            simInput === item.value
                              ? 'border-indigo-500/60 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                          )}
                        >
                          {item.label}
                        </button>
                      ))}
                      <select
                        aria-label="选择场景预设测试目标"
                        className="v3-select h-6 text-[10px]"
                        value=""
                        onChange={(e) => {
                          if (e.target.value) setSimInput(e.target.value);
                        }}
                      >
                        <option value="">更多预设...</option>
                        {SIM_PRESETS.map((grp) => (
                          <optgroup key={grp.group} label={grp.group}>
                            {grp.items.map((it) => (
                              <option key={it.value} value={it.value}>
                                {it.label}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </div>

                    {simMut.data && (
                      <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/80 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/50">
                        <div className="flex items-center justify-between gap-2">
                          <SemanticBadge
                            tone={
                              simMut.data.matchSource === 'ruleset-exclude'
                                ? 'amber'
                                : simMut.data.targetId === 'DIRECT'
                                  ? 'emerald'
                                  : simMut.data.targetId.startsWith('REJECT')
                                    ? 'rose'
                                    : 'indigo'
                            }
                          >
                            {simMut.data.matchSource}
                          </SemanticBadge>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            → {simMut.data.targetName}
                          </span>
                        </div>
                        <p className="break-all font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {simMut.data.matchedLine}
                        </p>
                        {simMut.data.notes.length > 0 && (
                          <p className="text-[11px] text-slate-500">
                            {simMut.data.notes.join('；')}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </PanelCard>
      </div>

      {/* Dialog: New Blank Scheme */}
      <V3Dialog open={newSchemeOpen} onOpenChange={setNewSchemeOpen} title="新建空白策略方案">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createBlankMut.mutate();
          }}
          className="space-y-3"
        >
          <input
            required
            className="v3-input w-full"
            value={newSchemeName}
            onChange={(e) => setNewSchemeName(e.target.value)}
            placeholder="例如：家庭自用极简分流"
          />
          <div className="flex justify-end gap-2">
            <V3Button variant="secondary" onClick={() => setNewSchemeOpen(false)}>
              取消
            </V3Button>
            <V3Button type="submit" variant="primary" disabled={createBlankMut.isPending}>
              创建方案
            </V3Button>
          </div>
        </form>
      </V3Dialog>

      {/* Dialog: Import Strategy JSON/YAML */}
      <V3Dialog
        open={importOpen}
        onOpenChange={setImportOpen}
        title="导入策略方案 (v3 JSON / YAML)"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            importMut.mutate();
          }}
          className="space-y-3"
        >
          <textarea
            rows={8}
            required
            className="w-full rounded-lg border border-slate-300 bg-transparent p-2.5 font-mono text-xs outline-none focus:border-indigo-500 dark:border-slate-700"
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder="粘贴 subdeck.strategy.v3 JSON 或 TemplateIRv1 YAML..."
          />
          <div className="flex justify-end gap-2">
            <V3Button variant="secondary" onClick={() => setImportOpen(false)}>
              取消
            </V3Button>
            <V3Button type="submit" variant="primary" disabled={importMut.isPending}>
              确认导入
            </V3Button>
          </div>
        </form>
      </V3Dialog>

      {/* Dialog: Add / Edit Group / Two-Hop Relay Group */}
      <V3Dialog
        open={addGroupOpen}
        onOpenChange={(open) => {
          setAddGroupOpen(open);
          if (!open) setEditingGroupId(null);
        }}
        maxWidthClass={addGroupKind === 'group' ? 'max-w-xl' : 'max-w-lg'}
        title={
          editingGroupId
            ? addGroupKind === 'relay'
              ? '编辑两跳链式代理组'
              : '编辑代理分组'
            : addGroupKind === 'relay'
              ? '新建两跳链式代理组'
              : '新建代理分组'
        }
      >
        <form onSubmit={handleAddGroupSubmit} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="add-grp-name" className="block text-[11px] text-slate-500">
              分组名称
            </label>
            <input
              id="add-grp-name"
              required
              className="v3-input w-full"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder={
                addGroupKind === 'relay' ? '例如：美国家宽链式出口' : '例如：🇯🇵 日本高速'
              }
            />
          </div>

          {addGroupKind === 'group' ? (
            <>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="add-grp-type" className="block text-[11px] text-slate-500">
                    测速 / 选择模式
                  </label>
                  <select
                    id="add-grp-type"
                    className="v3-select w-full"
                    value={groupType}
                    onChange={(e) => setGroupType(e.target.value as ProxyGroupSpec['type'])}
                  >
                    <option value="url-test">url-test（自动测速优选）</option>
                    <option value="select">select（手动选择）</option>
                    <option value="fallback">fallback（故障转移）</option>
                    <option value="load-balance">load-balance（负载均衡）</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="add-grp-regions" className="block text-[11px] text-slate-500">
                    匹配地区 ISO2（逗号分隔，留空匹配全部）
                  </label>
                  <input
                    id="add-grp-regions"
                    className="v3-input w-full font-mono"
                    value={groupRegions}
                    onChange={(e) => setGroupRegions(e.target.value)}
                    placeholder="JP, SG"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-0.5">
                <V3Switch
                  checked={AI_DEFAULT_CHECKS.some((c) => groupRequireAnyCheck.includes(c))}
                  label="仅限 AI 解锁节点"
                  onCheckedChange={(checked) =>
                    setGroupRequireAnyCheck((prev) =>
                      checked
                        ? Array.from(new Set([...prev, ...AI_DEFAULT_CHECKS]))
                        : prev.filter(
                            (id) => !(AI_DEFAULT_CHECKS as readonly string[]).includes(id),
                          ),
                    )
                  }
                />
                <V3Switch
                  checked={groupIspTypes.includes('residential')}
                  label="仅限家宽节点"
                  onCheckedChange={(checked) =>
                    setGroupIspTypes((prev) =>
                      checked
                        ? prev.includes('residential')
                          ? prev
                          : [...prev, 'residential']
                        : prev.filter((t) => t !== 'residential'),
                    )
                  }
                />
              </div>

              {/* Collapsible Advanced Quality Filter & Sort Section */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/40">
                <button
                  type="button"
                  onClick={() => setGroupAdvancedOpen((v) => !v)}
                  className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span>高级质量筛选与排序</span>
                    {activeAdvancedFilterCount > 0 && (
                      <SemanticBadge tone="indigo">
                        已启用 {activeAdvancedFilterCount} 项
                      </SemanticBadge>
                    )}
                  </span>
                  {groupAdvancedOpen ? (
                    <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                  )}
                </button>

                {groupAdvancedOpen && (
                  <div className="space-y-3 border-t border-slate-200 p-3 text-xs dark:border-slate-800">
                    {/* maxMultiplier */}
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor="grp-max-multiplier"
                          className="text-[11px] font-medium text-slate-600 dark:text-slate-300"
                        >
                          倍率上限 (maxMultiplier)
                        </label>
                        <div className="flex flex-wrap gap-1">
                          {MAX_MULTIPLIER_CHIPS.map((chip) => {
                            const active = groupMaxMultiplier.trim() === chip.value;
                            return (
                              <button
                                key={chip.label}
                                type="button"
                                onClick={() => setGroupMaxMultiplier(chip.value)}
                                className={cn(
                                  'cursor-pointer rounded border px-1.5 py-0.5 text-[10px] transition-colors',
                                  active
                                    ? 'border-indigo-500 bg-indigo-500/12 font-medium text-indigo-700 dark:text-indigo-300'
                                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                                )}
                              >
                                {chip.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <input
                        id="grp-max-multiplier"
                        type="number"
                        step="0.1"
                        min="0.1"
                        className="v3-input w-full font-mono"
                        value={groupMaxMultiplier}
                        onChange={(e) => setGroupMaxMultiplier(e.target.value)}
                        placeholder="留空不限（例如 1.5）"
                      />
                    </div>

                    {/* excludeRegions & excludeKeywords */}
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <label
                            htmlFor="grp-ex-regions"
                            className="text-[11px] font-medium text-slate-600 dark:text-slate-300"
                          >
                            排除地区 ISO2
                          </label>
                          <button
                            type="button"
                            onClick={() => setGroupExcludeRegions('HK, MO, CN, RU, BY, KP, IR')}
                            className="cursor-pointer rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                          >
                            排除中港俄
                          </button>
                        </div>
                        <input
                          id="grp-ex-regions"
                          className="v3-input w-full font-mono"
                          value={groupExcludeRegions}
                          onChange={(e) => setGroupExcludeRegions(e.target.value)}
                          placeholder="HK, MO, CN, RU"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <label
                            htmlFor="grp-ex-keywords"
                            className="text-[11px] font-medium text-slate-600 dark:text-slate-300"
                          >
                            排除关键词（逗号分隔）
                          </label>
                          <button
                            type="button"
                            onClick={() => setGroupExcludeKeywords('高倍, 家宽, 住宅, 3x, 5x')}
                            className="cursor-pointer rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                          >
                            排除高倍家宽
                          </button>
                        </div>
                        <input
                          id="grp-ex-keywords"
                          className="v3-input w-full"
                          value={groupExcludeKeywords}
                          onChange={(e) => setGroupExcludeKeywords(e.target.value)}
                          placeholder="高倍, 家宽, 3x"
                        />
                      </div>
                    </div>

                    {/* Risk Switches + Fraud Score + Min Surviving */}
                    <div className="flex flex-wrap gap-4">
                      <V3Switch
                        checked={groupExcludeCnRedirect}
                        label="排除送中 (excludeCnRedirect)"
                        onCheckedChange={setGroupExcludeCnRedirect}
                      />
                      <V3Switch
                        checked={groupExcludeCfBlocked}
                        label="排除 CF 封锁 (excludeCfBlocked)"
                        onCheckedChange={setGroupExcludeCfBlocked}
                      />
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div className="space-y-1">
                        <label
                          htmlFor="grp-max-fraud"
                          className="block text-[11px] font-medium text-slate-600 dark:text-slate-300"
                        >
                          最高欺诈分 (0–100，留空不限)
                        </label>
                        <input
                          id="grp-max-fraud"
                          type="number"
                          min={0}
                          max={100}
                          className="v3-input w-full font-mono"
                          value={groupMaxFraudScore}
                          onChange={(e) => setGroupMaxFraudScore(e.target.value)}
                          placeholder="不限（推荐 ≤ 35）"
                        />
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor="grp-min-surviving"
                          className="block text-[11px] font-medium text-slate-600 dark:text-slate-300"
                        >
                          最低存活保底数 (1–50，默认 2)
                        </label>
                        <input
                          id="grp-min-surviving"
                          type="number"
                          min={1}
                          max={50}
                          className="v3-input w-full font-mono"
                          value={groupMinSurvivingNodes}
                          onChange={(e) => setGroupMinSurvivingNodes(e.target.value)}
                          placeholder="2"
                        />
                      </div>
                    </div>

                    {/* ISP Types */}
                    <div className="space-y-1">
                      <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        限定 ISP 类型（留空不限）
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {ISP_TYPE_OPTIONS.map((opt) => {
                          const active = groupIspTypes.includes(opt.id);
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                setGroupIspTypes((prev) =>
                                  prev.includes(opt.id)
                                    ? prev.filter((x) => x !== opt.id)
                                    : [...prev, opt.id],
                                )
                              }
                              className={cn(
                                'cursor-pointer rounded-md border px-2 py-0.5 text-[11px] transition-colors',
                                active
                                  ? 'border-emerald-500 bg-emerald-500/12 font-medium text-emerald-700 dark:text-emerald-300'
                                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                              )}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* requireChecks & requireAnyCheck */}
                    <div className="space-y-1">
                      <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        全满足解锁 (requireChecks)
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {QUALITY_CHECK_OPTIONS.map((chk) => {
                          const active = groupRequireChecks.includes(chk.id);
                          return (
                            <button
                              key={`req-all-${chk.id}`}
                              type="button"
                              onClick={() =>
                                setGroupRequireChecks((prev) => toggleStringList(prev, chk.id))
                              }
                              className={cn(
                                'cursor-pointer rounded border px-2 py-0.5 font-mono text-[11px] transition-colors',
                                active
                                  ? 'border-violet-500 bg-violet-500/12 font-medium text-violet-700 dark:text-violet-300'
                                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                              )}
                            >
                              {chk.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        任一解锁 (requireAnyCheck)
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {QUALITY_CHECK_OPTIONS.map((chk) => {
                          const active = groupRequireAnyCheck.includes(chk.id);
                          return (
                            <button
                              key={`req-any-${chk.id}`}
                              type="button"
                              onClick={() =>
                                setGroupRequireAnyCheck((prev) => toggleStringList(prev, chk.id))
                              }
                              className={cn(
                                'cursor-pointer rounded border px-2 py-0.5 font-mono text-[11px] transition-colors',
                                active
                                  ? 'border-sky-500 bg-sky-500/12 font-medium text-sky-700 dark:text-sky-300'
                                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                              )}
                            >
                              {chk.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* qualitySort */}
                    <div className="space-y-2 rounded-md border border-slate-200/80 bg-white/80 p-2.5 dark:border-slate-800 dark:bg-slate-900/60">
                      <div className="flex flex-wrap items-center gap-4">
                        <V3Switch
                          checked={groupQsEnabled}
                          label="启用质量置顶排序 (qualitySort)"
                          onCheckedChange={setGroupQsEnabled}
                        />
                        {groupQsEnabled && (
                          <V3Switch
                            checked={groupQsPrioritizeResi}
                            label="家宽/原生优先"
                            onCheckedChange={setGroupQsPrioritizeResi}
                          />
                        )}
                      </div>

                      {groupQsEnabled && (
                        <div className="space-y-1">
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                            优先加权解锁项 (preferredChecks)
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {QUALITY_CHECK_OPTIONS.map((chk) => {
                              const active = groupQsPreferredChecks.includes(chk.id);
                              return (
                                <button
                                  key={`qs-pref-${chk.id}`}
                                  type="button"
                                  onClick={() =>
                                    setGroupQsPreferredChecks((prev) =>
                                      toggleStringList(prev, chk.id),
                                    )
                                  }
                                  className={cn(
                                    'cursor-pointer rounded border px-2 py-0.5 font-mono text-[11px] transition-colors',
                                    active
                                      ? 'border-indigo-500 bg-indigo-500/12 font-medium text-indigo-700 dark:text-indigo-300'
                                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                                  )}
                                >
                                  {chk.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {groupType === 'fallback' && (
                        <p className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-700 dark:text-emerald-300">
                          搭配 fallback：主节点锁定最高分节点，故障时自动顺延，稳 IP 防风控
                        </p>
                      )}
                    </div>

                    {/* healthCheck overrides for url-test / fallback / load-balance */}
                    {groupType !== 'select' && (
                      <div className="space-y-1.5 rounded-md border border-slate-200/80 bg-white/80 p-2.5 dark:border-slate-800 dark:bg-slate-900/60">
                        <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          组级健康检查覆写 (healthCheck，留空跟随方案默认)
                        </span>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <div className="space-y-0.5">
                            <label
                              htmlFor="grp-hc-interval"
                              className="block text-[10px] text-slate-500"
                            >
                              间隔 (s)
                            </label>
                            <input
                              id="grp-hc-interval"
                              type="number"
                              min={30}
                              max={86400}
                              className="v3-input w-full font-mono"
                              value={groupHcIntervalSec}
                              onChange={(e) => setGroupHcIntervalSec(e.target.value)}
                              placeholder="300"
                            />
                          </div>
                          <div className="space-y-0.5">
                            <label
                              htmlFor="grp-hc-tolerance"
                              className="block text-[10px] text-slate-500"
                            >
                              容差 (ms)
                            </label>
                            <input
                              id="grp-hc-tolerance"
                              type="number"
                              min={0}
                              max={5000}
                              className="v3-input w-full font-mono"
                              value={groupHcToleranceMs}
                              onChange={(e) => setGroupHcToleranceMs(e.target.value)}
                              placeholder="50"
                            />
                          </div>
                          <div className="space-y-0.5">
                            <label
                              htmlFor="grp-hc-timeout"
                              className="block text-[10px] text-slate-500"
                            >
                              超时 (ms)
                            </label>
                            <input
                              id="grp-hc-timeout"
                              type="number"
                              min={1000}
                              max={30000}
                              className="v3-input w-full font-mono"
                              value={groupHcTimeoutMs}
                              onChange={(e) => setGroupHcTimeoutMs(e.target.value)}
                              placeholder="10000"
                            />
                          </div>
                          <div className="space-y-0.5">
                            <label
                              htmlFor="grp-hc-maxfail"
                              className="block text-[10px] text-slate-500"
                            >
                              最大失败次
                            </label>
                            <input
                              id="grp-hc-maxfail"
                              type="number"
                              min={1}
                              max={10}
                              className="v3-input w-full font-mono"
                              value={groupHcMaxFailedTimes}
                              onChange={(e) => setGroupHcMaxFailedTimes(e.target.value)}
                              placeholder="2"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1">
                <label htmlFor="relay-dialer" className="block text-[11px] text-slate-500">
                  前置跳板组（dialer-proxy）
                </label>
                <select
                  id="relay-dialer"
                  className="v3-select w-full"
                  value={relayDialerGroupId}
                  onChange={(e) => setRelayDialerGroupId(e.target.value)}
                >
                  {(ir?.groups ?? []).map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="relay-landing" className="block text-[11px] text-slate-500">
                  独享落地自建节点（可选，留空按全部匹配）
                </label>
                <select
                  id="relay-landing"
                  className="v3-select w-full"
                  value={relayLandingNodeId}
                  onChange={(e) => setRelayLandingNodeId(e.target.value)}
                >
                  <option value="">全部可用节点</option>
                  {(manualNodesQuery.data ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.server})
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <V3Button variant="secondary" onClick={() => setAddGroupOpen(false)}>
              取消
            </V3Button>
            <V3Button type="submit" variant="primary">
              {editingGroupId ? '保存修改' : '添加到方案'}
            </V3Button>
          </div>
        </form>
      </V3Dialog>

      {/* Dialog: Add Custom Rule (Single / Batch + Port Scope + Position + Comment) */}
      <AddCustomRuleDialog
        open={addCustomRuleOpen}
        onOpenChange={setAddCustomRuleOpen}
        ir={ir}
        targetOptions={targetOptions}
        onAddRules={(newRules) => {
          const topRules = newRules.filter((r) => r.position === 'top');
          const bottomRules = newRules.filter((r) => r.position !== 'top');
          updateIr((prev) => ({
            ...prev,
            customRules: [...topRules, ...prev.customRules, ...bottomRules],
            ...(prev.ruleOrder && prev.ruleOrder.length > 0
              ? {
                  ruleOrder: [
                    ...topRules.map((r) => ({ kind: 'custom' as const, id: r.id })),
                    ...prev.ruleOrder,
                    ...bottomRules.map((r) => ({ kind: 'custom' as const, id: r.id })),
                  ],
                }
              : {}),
          }));
          toast.success(`已添加 ${newRules.length} 条自定义规则，点击保存生效`);
        }}
      />

      {/* Dialog: Add Custom RuleSet (Inline Rules Pack / Remote URL) */}
      <AddCustomRuleSetDialog
        open={addCustomRuleSetOpen}
        onOpenChange={setAddCustomRuleSetOpen}
        ir={ir}
        targetOptions={targetOptions}
        onAddRuleSet={(newRuleSet) => {
          updateIr((prev) => ({
            ...prev,
            ruleSets: [newRuleSet, ...prev.ruleSets],
            ...(prev.ruleOrder && prev.ruleOrder.length > 0
              ? { ruleOrder: [{ kind: 'ruleset', id: newRuleSet.id }, ...prev.ruleOrder] }
              : {}),
          }));
          toast.success(`已加入自定义规则集「${newRuleSet.name}」，点击保存生效`);
        }}
      />

      {/* Dialog: Built-in Official Baseline vs User Override Diff */}
      <V3Dialog
        open={diffOpen}
        onOpenChange={setDiffOpen}
        title="内置方案微调差异对比（官方基线 vs 当前配置）"
        maxWidthClass="max-w-2xl"
        footer={
          activeDetail ? (
            <>
              <V3Button size="sm" onClick={() => setDiffOpen(false)}>
                关闭
              </V3Button>
              <V3Button
                size="sm"
                variant="danger"
                disabled={resetMut.isPending}
                onClick={() => {
                  resetMut.mutate(activeDetail.id);
                  setDiffOpen(false);
                }}
              >
                恢复默认（采用官方基线）
              </V3Button>
            </>
          ) : undefined
        }
      >
        {activeDetail?.officialIr && ir ? (
          <div className="space-y-3 text-xs">
            {activeDetail.upstreamChanged && (
              <div className="rounded-lg border border-amber-300 bg-amber-50/70 p-2.5 text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                官方内置预设已在新版本中更新；您的本地微调保持不变，可核对下方摘要后决定是否恢复采用新官方版。
              </div>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-800">
                <p className="mb-1.5 font-semibold text-sky-700 dark:text-sky-300">官方基线</p>
                <p>代理分组：{activeDetail.officialIr.groups.length} 个</p>
                <p>规则集：{activeDetail.officialIr.ruleSets.length} 条</p>
                <p>自定义规则：{activeDetail.officialIr.customRules.length} 条</p>
                <p>
                  启用多端口：
                  {(activeDetail.officialIr.portBindings ?? []).filter((b) => b.enabled).length} 个
                </p>
              </div>
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-2.5">
                <p className="mb-1.5 font-semibold text-amber-700 dark:text-amber-300">当前微调</p>
                <p>代理分组：{ir.groups.length} 个</p>
                <p>规则集：{ir.ruleSets.length} 条</p>
                <p>自定义规则：{ir.customRules.length} 条</p>
                <p>启用多端口：{(ir.portBindings ?? []).filter((b) => b.enabled).length} 个</p>
              </div>
            </div>
            <div className="max-h-[260px] space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 p-2.5 font-mono text-[11px] dark:border-slate-800">
              {ir.ruleSets
                .filter((rs) => (rs.excludedItems?.length ?? 0) > 0)
                .map((rs) => (
                  <div key={rs.id}>
                    [排除项] {rs.name}: {(rs.excludedItems ?? []).join(', ')}
                  </div>
                ))}
              {ir.ruleOrder && ir.ruleOrder.length > 0 && (
                <div>[自定义排序] 已启用 ruleOrder（{ir.ruleOrder.length} 项）</div>
              )}
              {ir.groups
                .filter((g) => !activeDetail.officialIr?.groups.some((og) => og.id === g.id))
                .map((g) => (
                  <div key={g.id} className="text-emerald-600 dark:text-emerald-400">
                    + 新增分组：{g.name} ({g.type})
                  </div>
                ))}
              {activeDetail.officialIr.groups
                .filter((og) => !ir.groups.some((g) => g.id === og.id))
                .map((og) => (
                  <div key={og.id} className="text-rose-600 dark:text-rose-400">
                    - 移除分组：{og.name} ({og.type})
                  </div>
                ))}
            </div>
          </div>
        ) : null}
      </V3Dialog>
    </div>
  );
}
