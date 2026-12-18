import type {
  PortBinding,
  PortBindingProtocol,
  PortBindingRoutingMode,
  ProxyGroupSpec,
  TargetRef,
  TemplateIRv1,
} from '@subdeck/shared';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Network,
  Pencil,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { SemanticBadge, V3Button, V3Dialog, V3Switch } from '@/components/v3/Primitives';
import { cn } from '@/lib/format';

export interface PortBindingsPanelProps {
  ir: TemplateIRv1;
  targetOptions: Array<{ value: string; label: string }>;
  expanded: boolean;
  onToggleExpanded: () => void;
  onUpdateIr: (updater: (prev: TemplateIRv1) => TemplateIRv1) => void;
  onSelectSimPort?: (portId: string) => void;
}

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

interface PortQuickPreset {
  id: string;
  label: string;
  badge: string;
  port: number;
  name: string;
  protocol: PortBindingProtocol;
  routingMode: PortBindingRoutingMode;
  bypassLanAndCn: boolean;
  autoMapAi?: boolean;
}

const PORT_QUICK_PRESETS: readonly PortQuickPreset[] = [
  {
    id: 'ai-dev-17890',
    label: '17890 · AI / 开发分流口',
    badge: '独立分流',
    port: 17890,
    name: 'AI / 开发独立分流',
    protocol: 'mixed',
    routingMode: 'sub-rules',
    bypassLanAndCn: true,
    autoMapAi: true,
  },
  {
    id: 'pure-proxy-27890',
    label: '27890 · 全局纯代理直通',
    badge: '纯代直通',
    port: 27890,
    name: '全局纯代理直通',
    protocol: 'mixed',
    routingMode: 'direct-proxy',
    bypassLanAndCn: false,
  },
  {
    id: 'custom-37890',
    label: '37890 · 自定义隔离分流口',
    badge: '自定义',
    port: 37890,
    name: '自定义业务隔离口',
    protocol: 'mixed',
    routingMode: 'sub-rules',
    bypassLanAndCn: true,
  },
];

function portTone(binding: PortBinding): 'violet' | 'emerald' | 'sky' | 'neutral' {
  if (!binding.enabled) return 'neutral';
  if (binding.routingMode === 'direct-proxy') return 'emerald';
  if (binding.port === 17890) return 'violet';
  return 'sky';
}

function cleanPortDisplayName(binding: PortBinding): string {
  const prefix = String(binding.port);
  const trimmed = binding.name.trim();
  if (trimmed.startsWith(prefix)) {
    const rest = trimmed.slice(prefix.length).replace(/^[\s:·-]+/, '').trim();
    return rest || trimmed;
  }
  return trimmed;
}

export function PortBindingsPanel({
  ir,
  targetOptions,
  expanded,
  onToggleExpanded,
  onUpdateIr,
  onSelectSimPort,
}: PortBindingsPanelProps) {
  const bindings = ir.portBindings ?? [];
  const ruleSetById = useMemo(
    () => new Map(ir.ruleSets.map((rs) => [rs.id, rs])),
    [ir.ruleSets],
  );

  // Focused port tab when expanded ('main' or a binding.id)
  const [selectedPortId, setSelectedPortId] = useState<string>(() => bindings[0]?.id ?? 'main');

  useEffect(() => {
    if (selectedPortId !== 'main' && !bindings.some((b) => b.id === selectedPortId)) {
      setSelectedPortId(bindings[0]?.id ?? 'main');
    }
  }, [bindings, selectedPortId]);

  const activeBinding = useMemo(
    () => (selectedPortId === 'main' ? null : (bindings.find((b) => b.id === selectedPortId) ?? null)),
    [bindings, selectedPortId],
  );

  // Per-port add-mapping draft state
  const [draftRsByPort, setDraftRsByPort] = useState<Record<string, string>>({});
  const [draftTargetByPort, setDraftTargetByPort] = useState<Record<string, string>>({});

  // Add / Edit Port Dialog state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formPort, setFormPort] = useState('17890');
  const [formName, setFormName] = useState('');
  const [formProtocol, setFormProtocol] = useState<PortBindingProtocol>('mixed');
  const [formListen, setFormListen] = useState('');
  const [formMode, setFormMode] = useState<PortBindingRoutingMode>('sub-rules');
  const [formTargetRaw, setFormTargetRaw] = useState('builtin:DIRECT');
  const [formBypassCn, setFormBypassCn] = useState(true);
  const [formAutoMapAi, setFormAutoMapAi] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const defaultTargetEncoded = useMemo(() => encodeTargetRef(ir.finalTarget), [ir.finalTarget]);

  const mainPort = ir.clientBase.mixedPort ?? 7890;

  const pickNextUnusedPort = (): number => {
    const used = new Set([mainPort, ...bindings.map((b) => b.port)]);
    for (const candidate of [17890, 27890, 37890, 47890]) {
      if (!used.has(candidate)) return candidate;
    }
    let p = 18000;
    while (used.has(p) && p < 65000) p += 1;
    return p;
  };

  const openCreateDialog = () => {
    const suggestedPort = pickNextUnusedPort();
    setEditingId(null);
    setFormPort(String(suggestedPort));
    setFormName(
      suggestedPort === 17890
        ? 'AI / 开发独立分流'
        : suggestedPort === 27890
          ? '全局纯代理直通'
          : `自定义端口 ${suggestedPort}`,
    );
    setFormProtocol('mixed');
    setFormListen('');
    setFormMode(suggestedPort === 27890 ? 'direct-proxy' : 'sub-rules');
    setFormTargetRaw(defaultTargetEncoded);
    setFormBypassCn(suggestedPort !== 27890);
    setFormAutoMapAi(suggestedPort === 17890);
    setFormError(null);
    setDialogOpen(true);
  };

  const openEditDialog = (binding: PortBinding) => {
    setEditingId(binding.id);
    setFormPort(String(binding.port));
    setFormName(binding.name);
    setFormProtocol(binding.protocol);
    setFormListen(binding.listen ?? '');
    setFormMode(binding.routingMode);
    setFormTargetRaw(encodeTargetRef(binding.target));
    setFormBypassCn(binding.bypassLanAndCn);
    setFormAutoMapAi(false);
    setFormError(null);
    setDialogOpen(true);
  };

  const applyQuickPreset = (preset: PortQuickPreset) => {
    setFormPort(String(preset.port));
    setFormName(preset.name);
    setFormProtocol(preset.protocol);
    setFormMode(preset.routingMode);
    setFormBypassCn(preset.bypassLanAndCn);
    setFormAutoMapAi(Boolean(preset.autoMapAi));
    const aiGroup = ir.groups.find((g) => g.id === 'ai' || g.name === 'AI');
    const proxyGroup = ir.groups.find((g) => g.id === 'proxy' || g.name === '节点选择');
    if (preset.autoMapAi && proxyGroup) {
      setFormTargetRaw(`group:${proxyGroup.id}`);
    } else if (preset.routingMode === 'direct-proxy' && (proxyGroup || aiGroup)) {
      const chosen = proxyGroup ?? aiGroup;
      setFormTargetRaw(chosen ? `group:${chosen.id}` : defaultTargetEncoded);
    } else {
      setFormTargetRaw(defaultTargetEncoded);
    }
    setFormError(null);
  };

  const handleSavePort = (e: FormEvent) => {
    e.preventDefault();
    const portNum = Number.parseInt(formPort.trim(), 10);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      setFormError('端口号必须是 1–65535 之间的整数');
      return;
    }
    if (portNum === mainPort) {
      setFormError(`${mainPort} 为主入站端口保留，请使用其他端口号`);
      return;
    }
    const conflict = bindings.find((b) => b.port === portNum && b.id !== editingId);
    if (conflict) {
      setFormError(`端口 ${portNum} 已被「${conflict.name}」占用`);
      return;
    }
    const trimmedName = formName.trim() || `端口 ${portNum}`;
    const trimmedListen = formListen.trim() || undefined;
    const target = decodeTargetRef(formTargetRaw);

    let createdId: string | null = null;
    if (!editingId) {
      const usedIds = new Set(bindings.map((b) => b.id));
      let nextId = `port-${portNum}`;
      let suffix = 2;
      while (usedIds.has(nextId)) {
        nextId = `port-${portNum}-${suffix++}`;
      }
      createdId = nextId;
    }

    onUpdateIr((prev) => {
      const current = prev.portBindings ?? [];
      if (editingId) {
        return {
          ...prev,
          portBindings: current.map((b) =>
            b.id === editingId
              ? {
                  ...b,
                  name: trimmedName,
                  port: portNum,
                  protocol: formProtocol,
                  listen: trimmedListen,
                  routingMode: formMode,
                  target,
                  bypassLanAndCn: formBypassCn,
                }
              : b,
          ),
        };
      }

      const newId = createdId ?? `port-${portNum}`;

      const initialMappings: PortBinding['ruleMappings'] = [];
      if (formMode === 'sub-rules' && formAutoMapAi) {
        const aiRuleSetIds = prev.ruleSets
          .filter(
            (rs) =>
              rs.category === 'ai' ||
              (rs.target.kind === 'group' &&
                (rs.target.groupId === 'ai' || rs.target.groupId === 'my-ai')),
          )
          .map((rs) => rs.id);
        const aiTargetGroup = prev.groups.find(
          (g) => g.id === 'port-17890-ai' || g.id === 'ai' || g.name === 'AI',
        );
        if (aiRuleSetIds.length > 0 && aiTargetGroup) {
          initialMappings.push({
            ruleSetIds: aiRuleSetIds,
            target: { kind: 'group', groupId: aiTargetGroup.id },
          });
        }
      }

      const created: PortBinding = {
        id: newId,
        name: trimmedName,
        enabled: true,
        protocol: formProtocol,
        port: portNum,
        ...(trimmedListen ? { listen: trimmedListen } : {}),
        routingMode: formMode,
        target,
        bypassLanAndCn: formBypassCn,
        ruleMappings: initialMappings,
      };
      return { ...prev, portBindings: [...current, created] };
    });

    if (createdId) {
      setSelectedPortId(createdId);
    }
    setDialogOpen(false);
    if (!expanded) onToggleExpanded();
  };

  const patchBinding = (bindingId: string, updater: (b: PortBinding) => PortBinding) => {
    onUpdateIr((prev) => ({
      ...prev,
      portBindings: (prev.portBindings ?? []).map((b) => (b.id === bindingId ? updater(b) : b)),
    }));
  };

  const deleteBinding = (bindingId: string) => {
    onUpdateIr((prev) => ({
      ...prev,
      portBindings: (prev.portBindings ?? []).filter((b) => b.id !== bindingId),
    }));
  };

  const moveMapping = (bindingId: string, index: number, delta: -1 | 1) => {
    patchBinding(bindingId, (b) => {
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= b.ruleMappings.length) return b;
      const copy = [...b.ruleMappings];
      const [moved] = copy.splice(index, 1);
      if (moved) copy.splice(nextIdx, 0, moved);
      return { ...b, ruleMappings: copy };
    });
  };

  const focusPort = (portId: string) => {
    setSelectedPortId(portId);
    if (!expanded) onToggleExpanded();
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/40">
      {/* Compact Multi-Port Summary & Direct Port Switcher Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <Network className="h-3.5 w-3.5" />
            <span>入站端口</span>
          </span>
          <button
            type="button"
            onClick={() => focusPort('main')}
            className={cn(
              'cursor-pointer rounded-md transition-all',
              expanded && selectedPortId === 'main' && 'ring-2 ring-indigo-500/60',
            )}
            title="点击编辑 7890 主入站口兜底出口"
          >
            <SemanticBadge tone="indigo">
              7890 主口 → {targetDisplayLabel(ir.finalTarget, ir.groups)}
            </SemanticBadge>
          </button>

          {bindings.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => focusPort(b.id)}
              className={cn(
                'cursor-pointer rounded-md transition-all',
                expanded && selectedPortId === b.id && 'ring-2 ring-indigo-500/60',
              )}
              title={`点击编辑端口 ${b.port}（${cleanPortDisplayName(b)}）`}
            >
              <SemanticBadge tone={portTone(b)}>
                {b.port}{' '}
                {b.enabled
                  ? `${cleanPortDisplayName(b)} · ${b.routingMode === 'sub-rules' ? `分流(${b.ruleMappings.length})` : '直通'}`
                  : '关闭'}
              </SemanticBadge>
            </button>
          ))}

          {bindings.length === 0 && (
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              未配置额外端口
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <V3Button variant="secondary" size="xs" onClick={openCreateDialog}>
            <Plus className="h-3 w-3" />
            <span>新增端口</span>
          </V3Button>
          <V3Button variant="ghost" size="xs" onClick={onToggleExpanded}>
            <span>端口配置</span>
            {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </V3Button>
        </div>
      </div>

      {/* Expanded Full-Width Focused Single-Port Editor (zero dead space) */}
      {expanded && (
        <div className="border-t border-slate-200 p-3 dark:border-slate-800">
          {!activeBinding ? (
            /* Main Port 7890 Editor */
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-indigo-200/80 bg-white px-3 py-2.5 dark:border-indigo-900/50 dark:bg-slate-900">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-indigo-500/12 px-1.5 py-0.5 font-mono text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                  :7890
                </span>
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  主入站端口（执行下方完整分流规则流水线）
                </span>
                <SemanticBadge tone="neutral">mixed</SemanticBadge>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Final 兜底出口
                </span>
                <select
                  aria-label="主端口默认兜底目标"
                  className="v3-select h-7 text-xs"
                  value={encodeTargetRef(ir.finalTarget)}
                  onChange={(e) =>
                    onUpdateIr((prev) => ({
                      ...prev,
                      finalTarget: decodeTargetRef(e.target.value),
                    }))
                  }
                >
                  {targetOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            /* Focused Custom Port Full-Width Editor */
            <div
              className={cn(
                'space-y-2.5 rounded-lg border bg-white p-3 transition-colors dark:bg-slate-900',
                activeBinding.enabled
                  ? 'border-slate-200 dark:border-slate-800'
                  : 'border-slate-200/60 opacity-75 dark:border-slate-800/60',
              )}
            >
              {/* Header Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="rounded bg-indigo-500/12 px-1.5 py-0.5 font-mono text-xs font-bold text-indigo-700 dark:text-indigo-300">
                    :{activeBinding.port}
                  </span>
                  <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {cleanPortDisplayName(activeBinding)}
                  </span>
                  <SemanticBadge tone="neutral">{activeBinding.protocol}</SemanticBadge>
                  {activeBinding.listen && (
                    <span className="font-mono text-[10px] text-slate-400">
                      {activeBinding.listen}
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {activeBinding.enabled && onSelectSimPort && (
                    <button
                      type="button"
                      title="切到右侧「端口命中测试」验证此端口"
                      onClick={() => onSelectSimPort(activeBinding.id)}
                      className="inline-flex cursor-pointer items-center gap-0.5 rounded border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:text-slate-300 dark:hover:text-indigo-300"
                    >
                      <Play className="h-2.5 w-2.5" />
                      <span>命中测试</span>
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`编辑端口 ${activeBinding.port}`}
                    title="编辑端口号、名称与协议"
                    onClick={() => openEditDialog(activeBinding)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600 hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:text-slate-300"
                  >
                    <Pencil className="h-2.5 w-2.5" />
                    <span>端口属性</span>
                  </button>
                  <V3Switch
                    checked={activeBinding.enabled}
                    ariaLabel={`启停端口 ${activeBinding.port}`}
                    onCheckedChange={(enabled) =>
                      patchBinding(activeBinding.id, (b) => ({ ...b, enabled }))
                    }
                  />
                  <button
                    type="button"
                    aria-label={`删除端口 ${activeBinding.port}`}
                    title="删除此端口绑定"
                    onClick={() => deleteBinding(activeBinding.id)}
                    className="cursor-pointer rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Controls Row: Mode + Target + Bypass LAN/CN on ONE crisp responsive row */}
              <div className="grid grid-cols-1 gap-2.5 rounded-md border border-slate-100 bg-slate-50/70 p-2.5 md:grid-cols-12 dark:border-slate-800/80 dark:bg-slate-950/40">
                <div className="space-y-1 md:col-span-3">
                  <span className="block text-[10px] font-medium text-slate-500">路由模式</span>
                  <div className="inline-flex w-full rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
                    {(
                      [
                        { id: 'sub-rules', label: '独立分流' },
                        { id: 'direct-proxy', label: '纯代直通' },
                      ] as const
                    ).map((modeOpt) => {
                      const active = activeBinding.routingMode === modeOpt.id;
                      return (
                        <button
                          key={modeOpt.id}
                          type="button"
                          onClick={() =>
                            patchBinding(activeBinding.id, (b) => ({
                              ...b,
                              routingMode: modeOpt.id,
                            }))
                          }
                          className={cn(
                            'flex-1 cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium transition-colors',
                            active
                              ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                              : 'text-slate-600 hover:text-slate-900 dark:text-slate-300',
                          )}
                        >
                          {modeOpt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1 md:col-span-4">
                  <label
                    htmlFor={`port-target-${activeBinding.id}`}
                    className="block text-[10px] font-medium text-slate-500"
                  >
                    {activeBinding.routingMode === 'sub-rules'
                      ? '未命中默认出口'
                      : '直通目标代理分组'}
                  </label>
                  <select
                    id={`port-target-${activeBinding.id}`}
                    className="v3-select h-7 w-full text-xs"
                    value={encodeTargetRef(activeBinding.target)}
                    onChange={(e) =>
                      patchBinding(activeBinding.id, (b) => ({
                        ...b,
                        target: decodeTargetRef(e.target.value),
                      }))
                    }
                  >
                    {targetOptions.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-end pb-1 md:col-span-5">
                  <V3Switch
                    checked={activeBinding.bypassLanAndCn}
                    label="局域网与国内直连绕行 (bypassLanAndCn)"
                    onCheckedChange={(bypassLanAndCn) =>
                      patchBinding(activeBinding.id, (b) => ({ ...b, bypassLanAndCn }))
                    }
                  />
                </div>
              </div>

              {/* Full-Width Visual Rule Mappings (sub-rules mode) */}
              {activeBinding.routingMode === 'sub-rules' && (
                <div className="space-y-2 rounded-md border border-slate-200/80 p-2.5 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      独立规则映射 ({activeBinding.ruleMappings.length})
                    </span>
                    <span className="text-[10px] text-slate-400">
                      自上而下优先匹配，未命中走默认出口
                    </span>
                  </div>

                  {activeBinding.ruleMappings.length === 0 ? (
                    <p className="py-2 text-[11px] text-slate-400">
                      尚未绑定规则集——当前该端口除绕行规则外，所有流量都将落入上方「未命中默认出口」。
                    </p>
                  ) : (
                    <div className="max-h-60 space-y-1.5 overflow-y-auto pr-0.5">
                      {activeBinding.ruleMappings.map((mp, mpIdx) => (
                        <div
                          key={`${activeBinding.id}-mp-${mp.ruleSetIds.join(',')}-${encodeTargetRef(mp.target)}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-100 bg-slate-50/70 px-2.5 py-1.5 text-[11px] dark:border-slate-800/70 dark:bg-slate-950/40"
                        >
                          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                            {mp.ruleSetIds.map((rsId) => {
                              const rs = ruleSetById.get(rsId);
                              return (
                                <span
                                  key={rsId}
                                  title={rs ? `${rs.name} (${rs.id})` : rsId}
                                  className="inline-flex items-center gap-1 rounded border border-sky-300/60 bg-sky-500/8 px-1.5 py-0.5 text-[10px] font-medium text-sky-700 dark:border-sky-800/60 dark:text-sky-300"
                                >
                                  <span>{rs?.name ?? rsId}</span>
                                  {mp.ruleSetIds.length > 1 && (
                                    <button
                                      type="button"
                                      aria-label={`从此映射移除 ${rs?.name ?? rsId}`}
                                      onClick={() =>
                                        patchBinding(activeBinding.id, (b) => ({
                                          ...b,
                                          ruleMappings: b.ruleMappings.map((item, idx) =>
                                            idx === mpIdx
                                              ? {
                                                  ...item,
                                                  ruleSetIds: item.ruleSetIds.filter(
                                                    (id) => id !== rsId,
                                                  ),
                                                }
                                              : item,
                                          ),
                                        }))
                                      }
                                      className="cursor-pointer opacity-70 hover:text-rose-500"
                                    >
                                      <X className="h-2.5 w-2.5" />
                                    </button>
                                  )}
                                </span>
                              );
                            })}
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <span className="text-[10px] text-slate-400">→</span>
                            <select
                              aria-label={`端口 ${activeBinding.port} 子规则目标`}
                              className="v3-select h-6 text-[11px]"
                              value={encodeTargetRef(mp.target)}
                              onChange={(e) =>
                                patchBinding(activeBinding.id, (b) => ({
                                  ...b,
                                  ruleMappings: b.ruleMappings.map((item, idx) =>
                                    idx === mpIdx
                                      ? { ...item, target: decodeTargetRef(e.target.value) }
                                      : item,
                                  ),
                                }))
                              }
                            >
                              {targetOptions.map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              disabled={mpIdx === 0}
                              aria-label="上移规则映射"
                              onClick={() => moveMapping(activeBinding.id, mpIdx, -1)}
                              className="cursor-pointer p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-30 dark:hover:text-slate-200"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={mpIdx === activeBinding.ruleMappings.length - 1}
                              aria-label="下移规则映射"
                              onClick={() => moveMapping(activeBinding.id, mpIdx, 1)}
                              className="cursor-pointer p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-30 dark:hover:text-slate-200"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              aria-label="移除规则映射"
                              onClick={() =>
                                patchBinding(activeBinding.id, (b) => ({
                                  ...b,
                                  ruleMappings: b.ruleMappings.filter((_, idx) => idx !== mpIdx),
                                }))
                              }
                              className="cursor-pointer p-0.5 text-slate-400 hover:text-rose-600"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Full-width Add New Rule Mapping Bar */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <select
                      aria-label={`为端口 ${activeBinding.port} 选择要绑定的规则集`}
                      className="v3-select h-7 min-w-[200px] flex-1 text-xs"
                      value={draftRsByPort[activeBinding.id] ?? ''}
                      onChange={(e) =>
                        setDraftRsByPort((prev) => ({
                          ...prev,
                          [activeBinding.id]: e.target.value,
                        }))
                      }
                    >
                      <option value="">+ 选择规则集加入此端口分流...</option>
                      {ir.ruleSets.map((rs) => (
                        <option key={rs.id} value={rs.id}>
                          {rs.name} ({rs.id})
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label={`为端口 ${activeBinding.port} 选择映射目标`}
                      className="v3-select h-7 text-xs"
                      value={
                        draftTargetByPort[activeBinding.id] ??
                        encodeTargetRef(activeBinding.target) ??
                        defaultTargetEncoded
                      }
                      onChange={(e) =>
                        setDraftTargetByPort((prev) => ({
                          ...prev,
                          [activeBinding.id]: e.target.value,
                        }))
                      }
                    >
                      {targetOptions.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    <V3Button
                      size="xs"
                      variant="secondary"
                      disabled={!(draftRsByPort[activeBinding.id] ?? '')}
                      onClick={() => {
                        const rsId = draftRsByPort[activeBinding.id] ?? '';
                        if (!rsId) return;
                        const nextTarget = decodeTargetRef(
                          draftTargetByPort[activeBinding.id] ??
                            encodeTargetRef(activeBinding.target) ??
                            defaultTargetEncoded,
                        );
                        patchBinding(activeBinding.id, (b) => ({
                          ...b,
                          ruleMappings: [
                            ...b.ruleMappings,
                            { ruleSetIds: [rsId], target: nextTarget },
                          ],
                        }));
                        setDraftRsByPort((prev) => ({ ...prev, [activeBinding.id]: '' }));
                      }}
                    >
                      <Plus className="h-3 w-3" />
                      <span>绑定规则</span>
                    </V3Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Custom Port Dialog */}
      <V3Dialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title={editingId ? '编辑自定义端口' : '新增自定义端口'}
        description="支持任意端口（1–65535），可独立设置纯代理直通或绑定专属规则集分流。"
      >
        <form onSubmit={handleSavePort} className="space-y-3">
          {!editingId && (
            <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
              <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                快捷端口预设（点击一键预填，可再自定义）
              </p>
              <div className="flex flex-wrap gap-1.5">
                {PORT_QUICK_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyQuickPreset(preset)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-indigo-400 hover:bg-indigo-50/60 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-500/60"
                  >
                    <span>{preset.label}</span>
                    <span className="rounded bg-indigo-500/10 px-1 text-[10px] text-indigo-600 dark:text-indigo-300">
                      {preset.badge}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label htmlFor="custom-port-num" className="block text-[11px] text-slate-500">
                监听端口号 (1–65535)
              </label>
              <input
                id="custom-port-num"
                type="number"
                required
                min={1}
                max={65535}
                className="v3-input w-full font-mono"
                value={formPort}
                onChange={(e) => {
                  setFormPort(e.target.value);
                  setFormError(null);
                }}
                placeholder="例如：37890"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="custom-port-proto" className="block text-[11px] text-slate-500">
                入站协议
              </label>
              <select
                id="custom-port-proto"
                className="v3-select w-full"
                value={formProtocol}
                onChange={(e) => setFormProtocol(e.target.value as PortBindingProtocol)}
              >
                <option value="mixed">mixed（HTTP + SOCKS5 混合）</option>
                <option value="http">http</option>
                <option value="socks">socks（SOCKS5）</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="custom-port-name" className="block text-[11px] text-slate-500">
                端口用途名称
              </label>
              <input
                id="custom-port-name"
                required
                className="v3-input w-full"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="例如：AI 独立口 / 浏览器隔离口"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="custom-port-listen" className="block text-[11px] text-slate-500">
                监听地址（选填，留空跟随客户端）
              </label>
              <input
                id="custom-port-listen"
                className="v3-input w-full font-mono"
                value={formListen}
                onChange={(e) => setFormListen(e.target.value)}
                placeholder="例如：0.0.0.0 或 127.0.0.1"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="custom-port-mode" className="block text-[11px] text-slate-500">
                路由模式
              </label>
              <select
                id="custom-port-mode"
                className="v3-select w-full"
                value={formMode}
                onChange={(e) => setFormMode(e.target.value as PortBindingRoutingMode)}
              >
                <option value="sub-rules">独立分流（sub-rules，可绑规则集）</option>
                <option value="direct-proxy">纯代理直通（direct-proxy，全量直走目标组）</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="custom-port-target" className="block text-[11px] text-slate-500">
                {formMode === 'sub-rules' ? '未命中时的默认出口' : '直通目标代理分组'}
              </label>
              <select
                id="custom-port-target"
                className="v3-select w-full"
                value={formTargetRaw}
                onChange={(e) => setFormTargetRaw(e.target.value)}
              >
                {targetOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <V3Switch
              checked={formBypassCn}
              label="局域网与国内直连绕行 (bypassLanAndCn)"
              onCheckedChange={setFormBypassCn}
            />
            {!editingId && formMode === 'sub-rules' && (
              <V3Switch
                checked={formAutoMapAi}
                label="创建时自动将本方案的 AI 规则集映射到 AI 组"
                onCheckedChange={setFormAutoMapAi}
              />
            )}
          </div>

          {formError && (
            <p className="rounded border border-rose-300/60 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-600 dark:text-rose-300">
              {formError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <V3Button variant="secondary" onClick={() => setDialogOpen(false)}>
              取消
            </V3Button>
            <V3Button type="submit" variant="primary">
              {editingId ? '保存端口设置' : '添加端口'}
            </V3Button>
          </div>
        </form>
      </V3Dialog>
    </div>
  );
}
