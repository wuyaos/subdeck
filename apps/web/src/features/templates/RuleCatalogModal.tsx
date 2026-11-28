import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  FileText,
  Globe,
  LayoutGrid,
  LayoutList,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ProxyGroupSpec,
  RelayGroupSpec,
  RuleSetBinding,
  RuleSetCategory,
  TargetRef,
} from '@subdeck/shared';
import {
  toRuleSetBinding,
  type CatalogCollection,
  type CatalogRuleSetEntry,
} from '@subdeck/shared/presets';
import {
  Badge,
  Button,
  FieldLabel,
  Input,
  Modal,
  Select,
  Switch,
  Textarea,
} from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import {
  buildTargetOptions,
  CATEGORY_LABELS,
  formatTargetName,
  parseTargetRef,
  serializeTargetRef,
  targetsEqual,
} from './strategy-utils';

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function guessMihomoFormat(url: string): 'yaml' | 'text' | 'mrs' {
  const lower = url.trim().toLowerCase().split('?')[0] ?? '';
  if (lower.endsWith('.mrs')) return 'mrs';
  if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'yaml';
  return 'text';
}

function guessSingboxFormat(url: string): 'binary' | 'source' {
  const lower = url.trim().toLowerCase().split('?')[0] ?? '';
  return lower.endsWith('.srs') ? 'binary' : 'source';
}

/**
 * Parse Clash `.list` / `.yaml` (`payload:` lines) or plain domain/CIDR lines into normalized
 * inline rules compatible with both Mihomo and Sing-box rule compilation.
 */
function parseInlineRuleText(raw: string): string[] {
  const lines = raw.split(/\r?\n/);
  const result: string[] = [];

  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//') || line === 'payload:') {
      continue;
    }
    if (line.startsWith('- ')) {
      line = line.slice(2).trim();
    }
    line = line.replace(/^['"]|['"]$/g, '').trim();
    if (!line) continue;

    // Strip inline comments only outside commas if present cleanly
    const hashIdx = line.indexOf(' #');
    if (hashIdx > 0) line = line.slice(0, hashIdx).trim();

    if (line.includes(',')) {
      // Already standard Clash rule line such as DOMAIN-SUFFIX,example.com or IP-CIDR,1.2.3.0/24,no-resolve
      result.push(line);
      continue;
    }

    if (/^\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2}$/.test(line)) {
      result.push(`IP-CIDR,${line},no-resolve`);
    } else if (/^[0-9a-fA-F:]+\/\d{1,3}$/.test(line) && line.includes(':')) {
      result.push(`IP-CIDR6,${line},no-resolve`);
    } else if (line.startsWith('+.') || line.startsWith('*.')) {
      result.push(`DOMAIN-SUFFIX,${line.slice(2)}`);
    } else if (line.startsWith('.')) {
      result.push(`DOMAIN-SUFFIX,${line.slice(1)}`);
    } else if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(line)) {
      result.push(`DOMAIN-SUFFIX,${line}`);
    }
  }

  return result;
}

export function RuleCatalogModal({
  open,
  onClose,
  catalogEntries,
  boundRuleSets,
  groups,
  relayGroups = [],
  defaultTarget,
  readOnly,
  onAddRuleSet,
  onRetargetRuleSet,
  onRemoveRuleSet,
}: {
  open: boolean;
  onClose: () => void;
  catalogEntries: readonly CatalogRuleSetEntry[];
  boundRuleSets: readonly RuleSetBinding[];
  groups: readonly ProxyGroupSpec[];
  relayGroups?: readonly RelayGroupSpec[];
  defaultTarget: TargetRef;
  readOnly: boolean;
  onAddRuleSet: (binding: RuleSetBinding) => void;
  onRetargetRuleSet: (ruleSetId: string, target: TargetRef) => void;
  onRemoveRuleSet: (ruleSetId: string) => void;
}) {
  const toast = useToast();
  const [modalTab, setModalTab] = useState<'catalog' | 'import'>('catalog');
  const [searchText, setSearchText] = useState('');
  const [collectionFilter, setCollectionFilter] = useState<'all' | CatalogCollection>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | RuleSetCategory>('all');
  const [viewMode, setViewMode] = useState<'list' | 'card'>('list');

  // Manual import state
  const [importMode, setImportMode] = useState<'url' | 'inline'>('url');
  const [customName, setCustomName] = useState('');
  const [customCategory, setCustomCategory] = useState<RuleSetCategory>('custom');
  const [customTargetVal, setCustomTargetVal] = useState(() => serializeTargetRef(defaultTarget));
  const [customNoResolve, setCustomNoResolve] = useState(true);
  const [mihomoUrl, setMihomoUrl] = useState('');
  const [mihomoBehavior, setMihomoBehavior] = useState<'classical' | 'domain' | 'ipcidr'>('classical');
  const [mihomoFormat, setMihomoFormat] = useState<'yaml' | 'text' | 'mrs'>('yaml');
  const [singboxUrl, setSingboxUrl] = useState('');
  const [singboxFormat, setSingboxFormat] = useState<'binary' | 'source'>('binary');
  const [inlineText, setInlineText] = useState('');

  useEffect(() => {
    if (open) {
      setCustomTargetVal(serializeTargetRef(defaultTarget));
    }
  }, [open, defaultTarget]);

  const targetOptions = useMemo(
    () => buildTargetOptions(groups, relayGroups),
    [groups, relayGroups],
  );

  const boundByCatalogId = useMemo(() => {
    const map = new Map<string, RuleSetBinding>();
    for (const rs of boundRuleSets) {
      map.set(rs.catalogId ?? rs.id, rs);
    }
    return map;
  }, [boundRuleSets]);

  const filteredCatalog = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return catalogEntries.filter((entry) => {
      if (collectionFilter !== 'all' && entry.collection !== collectionFilter) return false;
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false;
      if (
        q &&
        !entry.name.toLowerCase().includes(q) &&
        !entry.description.toLowerCase().includes(q) &&
        !entry.id.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [catalogEntries, collectionFilter, categoryFilter, searchText]);

  const parsedInlineRules = useMemo(() => parseInlineRuleText(inlineText), [inlineText]);

  const handleImportManualRuleSet = () => {
    if (readOnly) return;
    const trimmedName = customName.trim();
    if (!trimmedName) {
      toast.error('请填写规则集名称');
      return;
    }

    const id = `custom_rs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const target = parseTargetRef(customTargetVal);

    if (importMode === 'url') {
      const mUrl = mihomoUrl.trim();
      const sUrl = singboxUrl.trim();
      if (!mUrl && !sUrl) {
        toast.error('请至少填写 Mihomo 或 Sing-box 远程规则集 URL');
        return;
      }
      if (mUrl && !isValidHttpUrl(mUrl)) {
        toast.error('Mihomo 规则集 URL 必须以 http:// 或 https:// 开头');
        return;
      }
      if (sUrl && !isValidHttpUrl(sUrl)) {
        toast.error('Sing-box 规则集 URL 必须以 http:// 或 https:// 开头');
        return;
      }

      const binding: RuleSetBinding = {
        id,
        name: trimmedName,
        category: customCategory,
        enabled: true,
        target,
        noResolve: customNoResolve,
        useLiveConverter: false,
        sources: {
          ...(mUrl
            ? {
                mihomo: {
                  url: mUrl,
                  behavior: mihomoBehavior,
                  format: mihomoFormat,
                  intervalSec: 86400,
                },
              }
            : {}),
          ...(sUrl
            ? {
                singbox: {
                  url: sUrl,
                  format: singboxFormat,
                  updateInterval: '24h',
                },
              }
            : {}),
        },
      };

      onAddRuleSet(binding);
      toast.success('已导入远程规则集并置顶', trimmedName);
      setCustomName('');
      setMihomoUrl('');
      setSingboxUrl('');
      onClose();
      return;
    }

    if (parsedInlineRules.length === 0) {
      toast.error('未识别到有效的规则行，请检查粘贴或上传的内容');
      return;
    }

    const binding: RuleSetBinding = {
      id,
      name: trimmedName,
      category: customCategory,
      enabled: true,
      target,
      noResolve: customNoResolve,
      useLiveConverter: false,
      sources: {
        inlineRules: parsedInlineRules,
      },
    };

    onAddRuleSet(binding);
    toast.success(`已导入 ${parsedInlineRules.length} 条内联规则`, trimmedName);
    setCustomName('');
    setInlineText('');
    onClose();
  };

  const targetDisplayName = formatTargetName(defaultTarget, groups, relayGroups);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="规则集管理与添加"
      subtitle={`新添加的规则集将自动置顶，当前默认指向「${targetDisplayName}」`}
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        {/* Top Modal Mode Switch */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setModalTab('catalog')}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                modalTab === 'catalog'
                  ? 'bg-white text-indigo-600 shadow-2xs dark:bg-slate-900 dark:text-indigo-400'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              <Search className="h-3.5 w-3.5" /> 内置规则库 ({catalogEntries.length})
            </button>
            <button
              type="button"
              onClick={() => setModalTab('import')}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                modalTab === 'import'
                  ? 'bg-white text-indigo-600 shadow-2xs dark:bg-slate-900 dark:text-indigo-400'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              <Upload className="h-3.5 w-3.5" /> 手动导入规则集 (URL / 文件)
            </button>
          </div>
        </div>

        {modalTab === 'catalog' ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <Input
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="搜索规则名称或 ID，如 OpenAI、Telegram、Emby、Netflix..."
                  className="pl-9"
                />
              </div>
              <Select
                value={collectionFilter}
                onChange={(e) => setCollectionFilter(e.target.value as 'all' | CatalogCollection)}
                className="w-36"
              >
                <option value="all">全部来源库</option>
                <option value="openclash">OpenClash</option>
                <option value="youko">Youko 规则</option>
                <option value="metacubex">MetaCubeX</option>
              </Select>
              <Select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as 'all' | RuleSetCategory)}
                className="w-36"
              >
                <option value="all">全部分类</option>
                {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                共 {filteredCatalog.length} 条
              </span>
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                    viewMode === 'list'
                      ? 'bg-white text-indigo-600 shadow-2xs dark:bg-slate-900 dark:text-indigo-400'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <LayoutList className="h-3.5 w-3.5" /> 列表
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('card')}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                    viewMode === 'card'
                      ? 'bg-white text-indigo-600 shadow-2xs dark:bg-slate-900 dark:text-indigo-400'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" /> 卡片
                </button>
              </div>
            </div>

            <div
              className={
                viewMode === 'list'
                  ? 'max-h-[54vh] space-y-1.5 overflow-y-auto pr-1'
                  : 'grid max-h-[54vh] grid-cols-1 gap-2.5 overflow-y-auto pr-1 md:grid-cols-2 lg:grid-cols-3'
              }
            >
              {filteredCatalog.length === 0 ? (
                <div className="col-span-full rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-400 dark:border-slate-700">
                  未找到匹配的规则集，请尝试更换关键词或筛选条件
                </div>
              ) : (
                filteredCatalog.map((entry) => {
                  const existing = boundByCatalogId.get(entry.id);
                  const targetsCurrent = existing ? targetsEqual(existing.target, defaultTarget) : false;

                  const actionControls = !existing ? (
                    <Button
                      size="xs"
                      disabled={readOnly}
                      onClick={() => onAddRuleSet(toRuleSetBinding(entry, defaultTarget))}
                    >
                      <Plus className="h-3 w-3" /> 添加并置顶
                    </Button>
                  ) : targetsCurrent ? (
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={readOnly}
                      onClick={() => onRemoveRuleSet(existing.id)}
                    >
                      <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" /> 已指向此组 (移除)
                    </Button>
                  ) : (
                    <>
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={readOnly}
                        onClick={() => onRetargetRuleSet(existing.id, defaultTarget)}
                      >
                        <ArrowRightLeft className="h-3 w-3" /> 改指此组
                      </Button>
                      <Button
                        size="xs"
                        variant="outline"
                        className="text-rose-600 hover:border-rose-300 hover:text-rose-700 dark:text-rose-400"
                        disabled={readOnly}
                        title="从模板移除"
                        onClick={() => onRemoveRuleSet(existing.id)}
                      >
                        <Trash2 className="h-3 w-3 text-rose-500" /> 移除
                      </Button>
                    </>
                  );

                  if (viewMode === 'list') {
                    return (
                      <div
                        key={entry.id}
                        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors ${
                          targetsCurrent
                            ? 'border-indigo-300 bg-indigo-50/50 dark:border-indigo-700 dark:bg-indigo-950/35'
                            : existing
                              ? 'border-slate-200 bg-slate-50/60 dark:border-slate-700 dark:bg-slate-800/40'
                              : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {entry.name}
                            </span>
                            <Badge tone="neutral">{entry.collection}</Badge>
                            <Badge tone="indigo">
                              {CATEGORY_LABELS[entry.category] ?? entry.category}
                            </Badge>
                            {entry.sources.singbox || entry.sources.builtinGeo ? (
                              <Badge tone="emerald">Sing-box 原生</Badge>
                            ) : entry.singboxApprox ? (
                              <Badge tone="amber">Sing-box 近似</Badge>
                            ) : (
                              <Badge tone="neutral">仅 Mihomo</Badge>
                            )}
                            {existing && !targetsCurrent && (
                              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                当前指向：{formatTargetName(existing.target, groups, relayGroups)}
                              </span>
                            )}
                          </div>
                          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {entry.description}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">{actionControls}</div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={entry.id}
                      className={`flex flex-col justify-between gap-2.5 rounded-xl border p-3.5 transition-colors ${
                        targetsCurrent
                          ? 'border-indigo-300 bg-indigo-50/50 dark:border-indigo-700 dark:bg-indigo-950/35'
                          : existing
                            ? 'border-slate-200 bg-slate-50/60 dark:border-slate-700 dark:bg-slate-800/40'
                            : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {entry.name}
                          </span>
                          <Badge tone="neutral">{entry.collection}</Badge>
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                          {entry.description}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1">
                          <Badge tone="indigo">
                            {CATEGORY_LABELS[entry.category] ?? entry.category}
                          </Badge>
                          {entry.sources.singbox || entry.sources.builtinGeo ? (
                            <Badge tone="emerald">Sing-box 原生</Badge>
                          ) : entry.singboxApprox ? (
                            <Badge tone="amber">Sing-box 近似</Badge>
                          ) : (
                            <Badge tone="neutral">仅 Mihomo</Badge>
                          )}
                        </div>
                        {existing && !targetsCurrent && (
                          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                            当前指向：{formatTargetName(existing.target, groups, relayGroups)}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-end gap-1.5 pt-1">
                        {actionControls}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        ) : (
          <div className="space-y-4">
            {/* Import Mode Switch */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setImportMode('url')}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                  importMode === 'url'
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-950/50 dark:text-indigo-300'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Globe className="h-3.5 w-3.5" /> 远程 URL 规则集 (Mihomo / Sing-box)
              </button>
              <button
                type="button"
                onClick={() => setImportMode('inline')}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                  importMode === 'inline'
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-950/50 dark:text-indigo-300'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <FileText className="h-3.5 w-3.5" /> 上传或粘贴规则文本 (全客户端通用)
              </button>
            </div>

            {/* Common Fields */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <FieldLabel label="规则集名称">
                <Input
                  disabled={readOnly}
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="例如：公司内网 / 自定义游戏加速"
                />
              </FieldLabel>
              <FieldLabel label="分类标签">
                <Select
                  disabled={readOnly}
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value as RuleSetCategory)}
                >
                  {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </FieldLabel>
              <FieldLabel label="命中后指向策略">
                <Select
                  disabled={readOnly}
                  value={customTargetVal}
                  onChange={(e) => setCustomTargetVal(e.target.value)}
                >
                  {targetOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </FieldLabel>
            </div>

            {importMode === 'url' ? (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-800/35">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  支持导入外部 `.yaml` / `.list` / `.mrs`（Mihomo）或 `.srs` / `.json`（Sing-box）规则集地址；GitHub 链接将自动套用全局国内镜像加速设置。
                </p>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-6">
                    <FieldLabel label="Mihomo / Clash 规则集 URL (可选)">
                      <Input
                        disabled={readOnly}
                        value={mihomoUrl}
                        onChange={(e) => {
                          const val = e.target.value;
                          setMihomoUrl(val);
                          setMihomoFormat(guessMihomoFormat(val));
                        }}
                        placeholder="https://raw.githubusercontent.com/.../rule.yaml"
                        className="font-mono text-xs"
                      />
                    </FieldLabel>
                  </div>
                  <div className="sm:col-span-3">
                    <FieldLabel label="Behavior">
                      <Select
                        disabled={readOnly}
                        value={mihomoBehavior}
                        onChange={(e) =>
                          setMihomoBehavior(e.target.value as 'classical' | 'domain' | 'ipcidr')
                        }
                      >
                        <option value="classical">classical</option>
                        <option value="domain">domain</option>
                        <option value="ipcidr">ipcidr</option>
                      </Select>
                    </FieldLabel>
                  </div>
                  <div className="sm:col-span-3">
                    <FieldLabel label="文件格式">
                      <Select
                        disabled={readOnly}
                        value={mihomoFormat}
                        onChange={(e) =>
                          setMihomoFormat(e.target.value as 'yaml' | 'text' | 'mrs')
                        }
                      >
                        <option value="yaml">yaml</option>
                        <option value="text">text (.list)</option>
                        <option value="mrs">mrs (二进制)</option>
                      </Select>
                    </FieldLabel>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-9">
                    <FieldLabel label="Sing-box 1.12+ 规则集 URL (可选)">
                      <Input
                        disabled={readOnly}
                        value={singboxUrl}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSingboxUrl(val);
                          setSingboxFormat(guessSingboxFormat(val));
                        }}
                        placeholder="https://raw.githubusercontent.com/.../rule.srs"
                        className="font-mono text-xs"
                      />
                    </FieldLabel>
                  </div>
                  <div className="sm:col-span-3">
                    <FieldLabel label="格式">
                      <Select
                        disabled={readOnly}
                        value={singboxFormat}
                        onChange={(e) =>
                          setSingboxFormat(e.target.value as 'binary' | 'source')
                        }
                      >
                        <option value="binary">binary (.srs)</option>
                        <option value="source">source (.json)</option>
                      </Select>
                    </FieldLabel>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-800/35">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="file"
                    accept=".list,.txt,.yaml,.yml"
                    disabled={readOnly}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const text = await file.text();
                      setInlineText(text);
                      if (!customName.trim()) {
                        setCustomName(file.name.replace(/\.(list|txt|ya?ml)$/i, ''));
                      }
                    }}
                    className="block text-xs text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-200 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100 dark:text-slate-400 dark:file:border-slate-700 dark:file:bg-slate-900 dark:file:text-slate-200 dark:hover:file:bg-slate-800"
                  />
                  <Badge tone={parsedInlineRules.length > 0 ? 'emerald' : 'neutral'}>
                    已识别 {parsedInlineRules.length} 条有效规则
                  </Badge>
                </div>

                <FieldLabel label="粘贴 Clash .list / YAML payload / 纯域名或 IP-CIDR (自动兼容 Mihomo 与 Sing-box)">
                  <Textarea
                    rows={8}
                    disabled={readOnly}
                    value={inlineText}
                    onChange={(e) => setInlineText(e.target.value)}
                    placeholder={`DOMAIN-SUFFIX,openai.com\nDOMAIN,api.example.com\nIP-CIDR,192.168.10.0/24,no-resolve\n# 也支持直接粘贴 Clash payload:\n# - '+.example.org'`}
                    className="font-mono text-xs"
                  />
                </FieldLabel>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
              <Switch
                disabled={readOnly}
                checked={customNoResolve}
                onChange={setCustomNoResolve}
                label="附加 no-resolve 参数 (避免 IP 规则触发本地 DNS 解析)"
              />
              <div className="flex items-center gap-2">
                <Button variant="outline" onClick={onClose}>
                  取消
                </Button>
                <Button disabled={readOnly} onClick={handleImportManualRuleSet}>
                  <Plus className="h-3.5 w-3.5" /> 导入规则集并置顶
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
