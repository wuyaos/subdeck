import {
  type CustomRule,
  CustomRuleTypeSchema,
  type RuleSetBinding,
  type RuleSetCategory,
  type TargetRef,
  type TemplateIRv1,
} from '@subdeck/shared';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { SemanticBadge, V3Button, V3Dialog, V3Switch } from '@/components/v3/Primitives';
import { cn } from '@/lib/format';

function decodeTargetRef(raw: string): TargetRef {
  if (raw.startsWith('builtin:')) {
    const t = raw.slice('builtin:'.length);
    if (t === 'REJECT' || t === 'REJECT_DROP') return { kind: 'builtin', target: t };
    return { kind: 'builtin', target: 'DIRECT' };
  }
  return { kind: 'group', groupId: raw.slice('group:'.length) };
}

const VALID_CUSTOM_TYPES = new Set<string>(CustomRuleTypeSchema.options);

function isIpv4Cidr(val: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}(\/\d{1,2})?$/.test(val);
}

function isIpv6Cidr(val: string): boolean {
  return val.includes(':') && /^[0-9a-fA-F:]+(\/\d{1,3})?$/.test(val);
}

interface ParsedRuleLine {
  type: CustomRule['type'];
  value: string;
  noResolve: boolean;
}

/**
 * Parse multiline text into CustomRule entries.
 * Supports:
 * - Clash standard lines: `DOMAIN-SUFFIX,cursor.sh`, `IP-CIDR,10.0.0.0/8,no-resolve`, `DOMAIN,a.com,PROXY`
 * - Bare domains: `cursor.sh` -> uses `defaultType`
 * - Bare IP/CIDR: `10.0.0.0/8` -> auto-detects `IP-CIDR` / `IP-CIDR6` with `noResolve: true`
 */
function parseRuleLines(
  raw: string,
  defaultType: CustomRule['type'],
  defaultNoResolve: boolean,
): ParsedRuleLine[] {
  const result: ParsedRuleLine[] = [];
  const seen = new Set<string>();

  for (const rawLine of raw.split(/\r?\n/)) {
    const stripped = rawLine
      .replace(/^\s*[-*]\s*/, '')
      .replace(/^['"]|['"]$/g, '')
      .trim();
    if (!stripped || stripped.startsWith('#') || stripped.startsWith('//')) continue;

    const parts = stripped.split(',').map((p) => p.trim());
    const maybeType = parts[0]?.toUpperCase() ?? '';

    let type: CustomRule['type'] = defaultType;
    let value = stripped;
    let noResolve = defaultNoResolve;

    if (VALID_CUSTOM_TYPES.has(maybeType) && parts[1]) {
      type = maybeType as CustomRule['type'];
      value = parts[1];
      if (parts.some((p) => p.toLowerCase() === 'no-resolve')) {
        noResolve = true;
      } else if (
        type === 'IP-CIDR' ||
        type === 'IP-CIDR6' ||
        type === 'IP-ASN' ||
        type === 'GEOIP'
      ) {
        noResolve = true;
      }
    } else if (isIpv4Cidr(stripped)) {
      type = 'IP-CIDR';
      value = stripped.includes('/') ? stripped : `${stripped}/32`;
      noResolve = true;
    } else if (isIpv6Cidr(stripped)) {
      type = 'IP-CIDR6';
      value = stripped.includes('/') ? stripped : `${stripped}/128`;
      noResolve = true;
    } else {
      value = parts[0] ?? stripped;
    }

    if (!value) continue;
    const dedupKey = `${type}:${value}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    result.push({ type, value, noResolve });
  }

  return result;
}

export interface AddCustomRuleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ir: TemplateIRv1 | null;
  targetOptions: Array<{ value: string; label: string }>;
  onAddRules: (rules: CustomRule[]) => void;
}

export function AddCustomRuleDialog({
  open,
  onOpenChange,
  ir,
  targetOptions,
  onAddRules,
}: AddCustomRuleDialogProps) {
  const [mode, setMode] = useState<'single' | 'batch'>('single');
  const [ruleType, setRuleType] = useState<CustomRule['type']>('DOMAIN-SUFFIX');
  const [targetRaw, setTargetRaw] = useState('builtin:DIRECT');
  const [singleValue, setSingleValue] = useState('');
  const [batchText, setBatchText] = useState('');
  const [position, setPosition] = useState<CustomRule['position']>('top');
  const [selectedPorts, setSelectedPorts] = useState<string[]>([]);
  const [noResolve, setNoResolve] = useState(false);
  const [comment, setComment] = useState('');
  const defaultTargetRef = useRef(targetOptions[0]?.value ?? 'builtin:DIRECT');
  defaultTargetRef.current = targetOptions[0]?.value ?? 'builtin:DIRECT';

  useEffect(() => {
    if (open) {
      setTargetRaw(defaultTargetRef.current);
      setSingleValue('');
      setBatchText('');
      setPosition('top');
      setSelectedPorts([]);
      setNoResolve(false);
      setComment('');
    }
  }, [open]);

  const portOptions = useMemo(() => {
    const list = [{ id: 'main', label: '7890 主口' }];
    for (const b of ir?.portBindings ?? []) {
      list.push({ id: b.id, label: `:${b.port} ${b.name}` });
    }
    return list;
  }, [ir?.portBindings]);

  const parsedBatch = useMemo(
    () => (mode === 'batch' ? parseRuleLines(batchText, ruleType, noResolve) : []),
    [mode, batchText, ruleType, noResolve],
  );

  const togglePort = (id: string) => {
    setSelectedPorts((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const target = decodeTargetRef(targetRaw);
    const trimmedComment = comment.trim() || undefined;
    const ports = selectedPorts.length > 0 ? [...selectedPorts] : undefined;
    const nowTag = Date.now().toString(36);

    if (mode === 'single') {
      const val = singleValue.trim();
      if (!val) return;
      const parsed = parseRuleLines(val, ruleType, noResolve)[0] ?? {
        type: ruleType,
        value: val,
        noResolve,
      };
      onAddRules([
        {
          id: `cr-${nowTag}`,
          enabled: true,
          position,
          type: parsed.type,
          value: parsed.value,
          target,
          ...(ports ? { ports } : {}),
          ...(parsed.noResolve ? { noResolve: true } : {}),
          ...(trimmedComment ? { comment: trimmedComment } : {}),
        },
      ]);
      onOpenChange(false);
      return;
    }

    if (parsedBatch.length === 0) return;
    const created: CustomRule[] = parsedBatch.map((item, idx) => ({
      id: `cr-${nowTag}-${idx}`,
      enabled: true,
      position,
      type: item.type,
      value: item.value,
      target,
      ...(ports ? { ports } : {}),
      ...(item.noResolve ? { noResolve: true } : {}),
      ...(trimmedComment ? { comment: trimmedComment } : {}),
    }));
    onAddRules(created);
    onOpenChange(false);
  };

  return (
    <V3Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="新增自定义规则"
      description="支持单条添加或批量粘贴多行（自动识别 Clash 规则行、裸域名与 IP/CIDR），可指定端口作用域与备注。"
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-900">
          {(
            [
              { id: 'single', label: '单条规则' },
              { id: 'batch', label: '批量粘贴多行' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id)}
              className={cn(
                'cursor-pointer rounded px-2.5 py-1 text-xs font-medium transition-colors',
                mode === tab.id
                  ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="space-y-1">
            <label htmlFor="cr-type" className="block text-[11px] text-slate-500">
              {mode === 'batch' ? '默认类型（裸域名使用）' : '规则类型'}
            </label>
            <select
              id="cr-type"
              className="v3-select w-full font-mono text-xs"
              value={ruleType}
              onChange={(e) => {
                const next = e.target.value as CustomRule['type'];
                setRuleType(next);
                if (next === 'IP-CIDR' || next === 'IP-CIDR6' || next === 'GEOIP') {
                  setNoResolve(true);
                }
              }}
            >
              {CustomRuleTypeSchema.options.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="cr-target" className="block text-[11px] text-slate-500">
              分流目标
            </label>
            <select
              id="cr-target"
              className="v3-select w-full text-xs"
              value={targetRaw}
              onChange={(e) => setTargetRaw(e.target.value)}
            >
              {targetOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="cr-pos" className="block text-[11px] text-slate-500">
              生效位置
            </label>
            <select
              id="cr-pos"
              className="v3-select w-full text-xs"
              value={position}
              onChange={(e) => setPosition(e.target.value as CustomRule['position'])}
            >
              <option value="top">置顶优先（最高优先级）</option>
              <option value="before-final">兜底前（规则集之后）</option>
            </select>
          </div>
        </div>

        {mode === 'single' ? (
          <div className="space-y-1">
            <label htmlFor="cr-val" className="block text-[11px] text-slate-500">
              匹配值（也可直接贴 `DOMAIN-SUFFIX,xxx.com` 自动识别）
            </label>
            <input
              id="cr-val"
              required
              className="v3-input w-full font-mono"
              value={singleValue}
              onChange={(e) => setSingleValue(e.target.value)}
              placeholder="例如：cursor.sh 或 10.0.0.0/8"
            />
          </div>
        ) : (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="cr-batch" className="block text-[11px] text-slate-500">
                批量规则（每行一条，支持裸域名、IP/CIDR 或 Clash 标准行）
              </label>
              <SemanticBadge tone={parsedBatch.length > 0 ? 'indigo' : 'neutral'}>
                已识别 {parsedBatch.length} 条
              </SemanticBadge>
            </div>
            <textarea
              id="cr-batch"
              rows={5}
              required
              className="w-full rounded-lg border border-slate-300 bg-transparent p-2.5 font-mono text-xs outline-none focus:border-indigo-500 dark:border-slate-700"
              value={batchText}
              onChange={(e) => setBatchText(e.target.value)}
              placeholder={
                'cursor.sh\nDOMAIN-KEYWORD,anthropic\nIP-CIDR,10.20.0.0/16,no-resolve\n# 支持 # 注释自动忽略'
              }
            />
          </div>
        )}

        {/* Port Scope */}
        <div className="space-y-1.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
              生效端口作用域（不选表示全部端口生效）
            </span>
            {selectedPorts.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedPorts([])}
                className="cursor-pointer text-[10px] text-slate-400 hover:text-slate-600"
              >
                重置为全端口
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {portOptions.map((p) => {
              const active = selectedPorts.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => togglePort(p.id)}
                  className={cn(
                    'cursor-pointer rounded border px-2 py-0.5 text-[11px] font-medium transition-colors',
                    active
                      ? 'border-indigo-500 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                  )}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <input
            aria-label="规则备注"
            className="v3-input min-w-[180px] flex-1 text-xs"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="备注（可选），例如：公司内网直连 / 自用 AI 站点"
          />
          <V3Switch checked={noResolve} label="no-resolve" onCheckedChange={setNoResolve} />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <V3Button variant="secondary" onClick={() => onOpenChange(false)}>
            取消
          </V3Button>
          <V3Button
            type="submit"
            variant="primary"
            disabled={mode === 'single' ? !singleValue.trim() : parsedBatch.length === 0}
          >
            {mode === 'batch' ? `批量添加 (${parsedBatch.length})` : '添加规则'}
          </V3Button>
        </div>
      </form>
    </V3Dialog>
  );
}

const CATEGORY_OPTIONS: ReadonlyArray<{ value: RuleSetCategory; label: string }> = [
  { value: 'custom', label: '自定义 (custom)' },
  { value: 'ai', label: 'AI 服务 (ai)' },
  { value: 'dev', label: '开发工具 (dev)' },
  { value: 'china', label: '国内/内网直连 (china)' },
  { value: 'streaming', label: '流媒体 (streaming)' },
  { value: 'adblock', label: '广告拦截 (adblock)' },
  { value: 'social', label: '社交通讯 (social)' },
  { value: 'pt', label: 'PT 站点 (pt)' },
  { value: 'scraper', label: '刮削 (scraper)' },
];

export interface AddCustomRuleSetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ir: TemplateIRv1 | null;
  targetOptions: Array<{ value: string; label: string }>;
  onAddRuleSet: (ruleSet: RuleSetBinding) => void;
}

export function AddCustomRuleSetDialog({
  open,
  onOpenChange,
  ir,
  targetOptions,
  onAddRuleSet,
}: AddCustomRuleSetDialogProps) {
  const [sourceMode, setSourceMode] = useState<'inline' | 'remote'>('inline');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<RuleSetCategory>('custom');
  const [targetRaw, setTargetRaw] = useState('builtin:DIRECT');
  const [noResolve, setNoResolve] = useState(true);

  // Inline rules mode
  const [inlineText, setInlineText] = useState('');

  // Remote URL mode
  const [mihomoUrl, setMihomoUrl] = useState('');
  const [mihomoBehavior, setMihomoBehavior] = useState<'classical' | 'domain' | 'ipcidr'>(
    'classical',
  );
  const [mihomoFormat, setMihomoFormat] = useState<'mrs' | 'yaml' | 'text'>('yaml');
  const [singboxUrl, setSingboxUrl] = useState('');
  const [singboxFormat, setSingboxFormat] = useState<'binary' | 'source'>('binary');
  const [error, setError] = useState<string | null>(null);
  const defaultTargetRef = useRef(targetOptions[0]?.value ?? 'builtin:DIRECT');
  defaultTargetRef.current = targetOptions[0]?.value ?? 'builtin:DIRECT';

  useEffect(() => {
    if (open) {
      setName('');
      setCategory('custom');
      setTargetRaw(defaultTargetRef.current);
      setNoResolve(true);
      setInlineText('');
      setMihomoUrl('');
      setMihomoBehavior('classical');
      setMihomoFormat('yaml');
      setSingboxUrl('');
      setSingboxFormat('binary');
      setError(null);
    }
  }, [open]);

  const normalizedInlineLines = useMemo(() => {
    return parseRuleLines(inlineText, 'DOMAIN-SUFFIX', false).map(
      (item) => `${item.type},${item.value}${item.noResolve ? ',no-resolve' : ''}`,
    );
  }, [inlineText]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('请填写规则集名称');
      return;
    }

    const usedIds = new Set((ir?.ruleSets ?? []).map((rs) => rs.id));
    const slug = trimmedName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24);
    let id = `custom-${slug || Date.now().toString(36)}`;
    let idx = 2;
    while (usedIds.has(id)) {
      id = `custom-${slug || 'rs'}-${idx++}`;
    }

    const target = decodeTargetRef(targetRaw);

    if (sourceMode === 'inline') {
      if (normalizedInlineLines.length === 0) {
        setError('请至少填写一条有效规则');
        return;
      }
      onAddRuleSet({
        id,
        name: trimmedName,
        category,
        enabled: true,
        target,
        noResolve,
        useLiveConverter: false,
        sources: {
          inlineRules: normalizedInlineLines,
        },
      });
      onOpenChange(false);
      return;
    }

    const mUrl = mihomoUrl.trim();
    const sUrl = singboxUrl.trim();
    if (!mUrl && !sUrl) {
      setError('请至少填写一个 Mihomo 或 Sing-box 规则集 URL');
      return;
    }
    const isValidHttpUrl = (raw: string): boolean => {
      try {
        const parsed = new URL(raw);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    };
    if (mUrl && !isValidHttpUrl(mUrl)) {
      setError('Mihomo 规则集 URL 须为合法的 http:// 或 https:// 地址');
      return;
    }
    if (sUrl && !isValidHttpUrl(sUrl)) {
      setError('Sing-box 规则集 URL 须为合法的 http:// 或 https:// 地址');
      return;
    }

    onAddRuleSet({
      id,
      name: trimmedName,
      category,
      enabled: true,
      target,
      noResolve,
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
    });
    onOpenChange(false);
  };

  return (
    <V3Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="新增自定义规则集"
      description="支持创建内联规则包（集中管理一组域名/IP，并可直接被自定义端口引用）或挂载远程 .mrs/.yaml/.list/.srs 规则源。"
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-900">
          {(
            [
              { id: 'inline', label: '内联规则包 (inlineRules)' },
              { id: 'remote', label: '远程 URL 规则集' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSourceMode(tab.id);
                setError(null);
              }}
              className={cn(
                'cursor-pointer rounded px-2.5 py-1 text-xs font-medium transition-colors',
                sourceMode === tab.id
                  ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="space-y-1">
            <label htmlFor="crs-name" className="block text-[11px] text-slate-500">
              规则集名称
            </label>
            <input
              id="crs-name"
              required
              className="v3-input w-full text-xs"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              placeholder="例如：公司内网直连 / 自用 AI 补充"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="crs-cat" className="block text-[11px] text-slate-500">
              语义分类（影响正交端口自动识别）
            </label>
            <select
              id="crs-cat"
              className="v3-select w-full text-xs"
              value={category}
              onChange={(e) => setCategory(e.target.value as RuleSetCategory)}
            >
              {CATEGORY_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="crs-target" className="block text-[11px] text-slate-500">
              分流目标
            </label>
            <select
              id="crs-target"
              className="v3-select w-full text-xs"
              value={targetRaw}
              onChange={(e) => setTargetRaw(e.target.value)}
            >
              {targetOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {sourceMode === 'inline' ? (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="crs-inline" className="block text-[11px] text-slate-500">
                规则列表（每行一条：裸域名自动转 DOMAIN-SUFFIX，或直接写 Clash 语法）
              </label>
              <SemanticBadge tone={normalizedInlineLines.length > 0 ? 'emerald' : 'neutral'}>
                {normalizedInlineLines.length} 条规则
              </SemanticBadge>
            </div>
            <textarea
              id="crs-inline"
              rows={6}
              required
              className="w-full rounded-lg border border-slate-300 bg-transparent p-2.5 font-mono text-xs outline-none focus:border-indigo-500 dark:border-slate-700"
              value={inlineText}
              onChange={(e) => {
                setInlineText(e.target.value);
                setError(null);
              }}
              placeholder={
                'corp.internal.local\nDOMAIN-SUFFIX,my-ai-gateway.dev\nIP-CIDR,10.0.0.0/8,no-resolve'
              }
            />
          </div>
        ) : (
          <div className="space-y-2.5 rounded-lg border border-slate-200/80 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="space-y-1">
              <label htmlFor="crs-m-url" className="block text-[11px] text-slate-500">
                Mihomo / Clash Meta 规则集 URL
              </label>
              <input
                id="crs-m-url"
                type="url"
                className="v3-input w-full font-mono text-xs"
                value={mihomoUrl}
                onChange={(e) => {
                  const u = e.target.value;
                  setMihomoUrl(u);
                  if (u.endsWith('.mrs')) setMihomoFormat('mrs');
                  else if (u.endsWith('.list') || u.endsWith('.txt')) setMihomoFormat('text');
                  else if (u.endsWith('.yaml') || u.endsWith('.yml')) setMihomoFormat('yaml');
                  setError(null);
                }}
                placeholder="https://raw.githubusercontent.com/.../rules.yaml 或 .mrs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label htmlFor="crs-m-beh" className="block text-[11px] text-slate-500">
                  Mihomo Behavior
                </label>
                <select
                  id="crs-m-beh"
                  className="v3-select w-full font-mono text-xs"
                  value={mihomoBehavior}
                  onChange={(e) =>
                    setMihomoBehavior(e.target.value as 'classical' | 'domain' | 'ipcidr')
                  }
                >
                  <option value="classical">classical（混合规则）</option>
                  <option value="domain">domain（纯域名）</option>
                  <option value="ipcidr">ipcidr（纯 IP 段）</option>
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="crs-m-fmt" className="block text-[11px] text-slate-500">
                  Mihomo Format
                </label>
                <select
                  id="crs-m-fmt"
                  className="v3-select w-full font-mono text-xs"
                  value={mihomoFormat}
                  onChange={(e) => setMihomoFormat(e.target.value as 'mrs' | 'yaml' | 'text')}
                >
                  <option value="mrs">mrs（二进制）</option>
                  <option value="yaml">yaml</option>
                  <option value="text">text（.list / .txt）</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 border-t border-slate-200/70 pt-2 sm:grid-cols-3 dark:border-slate-800">
              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="crs-s-url" className="block text-[11px] text-slate-500">
                  Sing-box 规则集 URL（可选）
                </label>
                <input
                  id="crs-s-url"
                  type="url"
                  className="v3-input w-full font-mono text-xs"
                  value={singboxUrl}
                  onChange={(e) => {
                    const u = e.target.value;
                    setSingboxUrl(u);
                    if (u.endsWith('.json')) setSingboxFormat('source');
                    else if (u.endsWith('.srs')) setSingboxFormat('binary');
                  }}
                  placeholder="https://.../rule.srs 或 .json"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="crs-s-fmt" className="block text-[11px] text-slate-500">
                  Sing-box 格式
                </label>
                <select
                  id="crs-s-fmt"
                  className="v3-select w-full font-mono text-xs"
                  value={singboxFormat}
                  onChange={(e) => setSingboxFormat(e.target.value as 'binary' | 'source')}
                >
                  <option value="binary">binary (.srs)</option>
                  <option value="source">source (.json)</option>
                </select>
              </div>
            </div>
          </div>
        )}

        <V3Switch
          checked={noResolve}
          label="IP 规则免 DNS 解析 (no-resolve)"
          onCheckedChange={setNoResolve}
        />

        {error && (
          <p className="rounded border border-rose-300/60 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-600 dark:text-rose-300">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <V3Button variant="secondary" onClick={() => onOpenChange(false)}>
            取消
          </V3Button>
          <V3Button type="submit" variant="primary">
            加入当前方案
          </V3Button>
        </div>
      </form>
    </V3Dialog>
  );
}
