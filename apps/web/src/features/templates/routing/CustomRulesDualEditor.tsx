import {
  clashYamlToCustomRules,
  customRulesToClashYaml,
  inferDefaultPlatforms,
  isProcessRuleType,
} from '@subdeck/engine';
import type {
  CustomRule,
  CustomRuleType,
  DevicePlatform,
  PortBinding,
  ProxyGroupSpec,
  TargetRef,
} from '@subdeck/shared';
import { AlertTriangle, Code2, LayoutGrid, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { LazyYamlEditor } from '@/components/ui/LazyYamlEditor';
import { Badge, Button, ChipInput, Input, Select } from '@/components/ui/Primitives';

const RULE_TYPES: CustomRuleType[] = [
  'DOMAIN-SUFFIX',
  'DOMAIN',
  'DOMAIN-KEYWORD',
  'DOMAIN-REGEX',
  'PROCESS-NAME',
  'PROCESS-PATH',
  'PROCESS-PATH-REGEX',
  'IP-CIDR',
  'IP-CIDR6',
  'SRC-IP-CIDR',
  'DST-PORT',
  'GEOIP',
  'GEOSITE',
];

const PLATFORM_LABELS: Array<{ id: DevicePlatform; label: string }> = [
  { id: 'desktop', label: '桌面' },
  { id: 'router', label: '软路由' },
  { id: 'mobile', label: '手机' },
];

const QUICK_CHIPS: Array<{
  label: string;
  type: CustomRuleType;
  value: string;
  target: TargetRef;
  groupTitle: string;
}> = [
  {
    label: 'Weixin.exe',
    type: 'PROCESS-NAME',
    value: 'Weixin.exe',
    target: { kind: 'builtin', target: 'DIRECT' },
    groupTitle: '直连进程',
  },
  {
    label: 'tailscaled.exe',
    type: 'PROCESS-NAME',
    value: 'tailscaled.exe',
    target: { kind: 'builtin', target: 'DIRECT' },
    groupTitle: '直连进程',
  },
  {
    label: 'node.exe',
    type: 'PROCESS-NAME',
    value: 'node.exe',
    target: { kind: 'group', groupId: 'ai' },
    groupTitle: 'CLI Agent',
  },
  {
    label: 'bigmodel.cn',
    type: 'DOMAIN-SUFFIX',
    value: 'bigmodel.cn',
    target: { kind: 'builtin', target: 'DIRECT' },
    groupTitle: '国内 AI 直连',
  },
  {
    label: 'llmapi.paratera.com',
    type: 'DOMAIN-SUFFIX',
    value: 'llmapi.paratera.com',
    target: { kind: 'builtin', target: 'DIRECT' },
    groupTitle: '国内 AI 直连',
  },
  {
    label: 'frp',
    type: 'DOMAIN-KEYWORD',
    value: 'frp',
    target: { kind: 'builtin', target: 'DIRECT' },
    groupTitle: '内网穿透直连',
  },
];

function encodeTarget(t: TargetRef): string {
  return t.kind === 'builtin' ? `builtin:${t.target}` : `group:${t.groupId}`;
}

function decodeTarget(val: string): TargetRef {
  if (val.startsWith('builtin:')) {
    return { kind: 'builtin', target: val.slice(8) as 'DIRECT' | 'REJECT' | 'REJECT_DROP' };
  }
  return { kind: 'group', groupId: val.slice(6) };
}

export function CustomRulesDualEditor({
  rules,
  groups,
  portBindings,
  readOnly,
  highlightedRuleId,
  onChange,
}: {
  rules: CustomRule[];
  groups: ProxyGroupSpec[];
  portBindings: PortBinding[];
  readOnly: boolean;
  highlightedRuleId?: string;
  onChange: (next: CustomRule[]) => void;
}) {
  const [mode, setMode] = useState<'visual' | 'yaml'>('visual');
  const [yamlDraft, setYamlDraft] = useState('');
  const [yamlErrors, setYamlErrors] = useState<Array<{ line?: number; message: string }>>([]);

  const subRulePorts = portBindings.filter((b) => b.enabled && b.routingMode === 'sub-rules');

  const switchToYaml = () => {
    setYamlDraft(customRulesToClashYaml(rules, groups));
    setYamlErrors([]);
    setMode('yaml');
  };

  const applyYamlAndSwitch = (targetMode: 'visual' | 'yaml') => {
    const parsed = clashYamlToCustomRules(yamlDraft, groups);
    setYamlErrors(parsed.errors);
    if (parsed.errors.length > 0) return;
    if (!readOnly) onChange(parsed.rules);
    if (targetMode === 'visual') setMode('visual');
  };

  const addQuickRule = (preset: (typeof QUICK_CHIPS)[number]) => {
    if (readOnly) return;
    const platforms = inferDefaultPlatforms(preset.type, preset.value);
    const hasAiGroup = groups.some((g) => g.id === 'ai');
    const target: TargetRef =
      preset.target.kind === 'group' && !hasAiGroup
        ? { kind: 'group', groupId: groups[0]?.id ?? 'proxy' }
        : preset.target;
    const ports = ['main', ...subRulePorts.map((p) => p.id)];
    onChange([
      {
        id: `cr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        enabled: true,
        position: 'top',
        type: preset.type,
        value: preset.value,
        values: [preset.value],
        groupTitle: preset.groupTitle,
        ports,
        ...(platforms ? { platforms } : {}),
        target,
      },
      ...rules,
    ]);
  };

  const addBlankRule = () => {
    if (readOnly) return;
    onChange([
      {
        id: `cr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        enabled: true,
        position: 'top',
        type: 'DOMAIN-SUFFIX',
        value: 'example.com',
        values: ['example.com'],
        ports: ['main'],
        target: { kind: 'builtin', target: 'DIRECT' },
      },
      ...rules,
    ]);
  };

  const updateRule = (id: string, patch: Partial<CustomRule>) => {
    if (readOnly) return;
    onChange(rules.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const togglePort = (rule: CustomRule, portId: string) => {
    if (readOnly) return;
    const current = rule.ports && rule.ports.length > 0 ? rule.ports : ['main'];
    const next = current.includes(portId)
      ? current.filter((p) => p !== portId)
      : [...current, portId];
    updateRule(rule.id, { ports: next.length > 0 ? next : ['main'] });
  };

  const togglePlatform = (rule: CustomRule, plat: DevicePlatform) => {
    if (readOnly) return;
    const current = rule.platforms ?? [];
    const next = current.includes(plat) ? current.filter((p) => p !== plat) : [...current, plat];
    updateRule(rule.id, { platforms: next.length > 0 ? next : undefined });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            自定义规则（{rules.length} 条）
          </span>
          {!readOnly && mode === 'visual' && (
            <Button size="sm" variant="secondary" onClick={addBlankRule}>
              <Plus className="h-3.5 w-3.5" />
              添加规则
            </Button>
          )}
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => (mode === 'yaml' ? applyYamlAndSwitch('visual') : setMode('visual'))}
            className={`flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              mode === 'visual'
                ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400'
                : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            可视化
          </button>
          <button
            type="button"
            onClick={switchToYaml}
            className={`flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              mode === 'yaml'
                ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400'
                : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            YAML
          </button>
        </div>
      </div>

      {mode === 'yaml' ? (
        <div className="space-y-2">
          <LazyYamlEditor
            value={yamlDraft}
            readOnly={readOnly}
            minHeight="240px"
            onChange={(val) => {
              setYamlDraft(val);
              const parsed = clashYamlToCustomRules(val, groups);
              setYamlErrors(parsed.errors);
              if (parsed.errors.length === 0 && !readOnly) {
                onChange(parsed.rules);
              }
            }}
          />
          {yamlErrors.length > 0 && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
              {yamlErrors.map((e, i) => (
                <div key={i}>
                  {e.line ? `第 ${e.line} 行：` : ''}
                  {e.message}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800/40">
              <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <Sparkles className="h-3 w-3 text-indigo-500" />
                快捷添加：
              </span>
              {QUICK_CHIPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => addQuickRule(chip)}
                  className="cursor-pointer rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-700 hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  + {chip.label}
                </button>
              ))}
            </div>
          )}

          {rules.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-400 dark:border-slate-700">
              暂无自定义规则，点击上方「添加规则」或「快捷添加」，或切换到 YAML 模式粘贴 Clash
              规则。
            </div>
          ) : (
            <div className="space-y-2">
              {rules.map((rule) => {
                const ruleValues =
                  rule.values && rule.values.length > 0 ? rule.values : [rule.value];
                const rulePorts = rule.ports && rule.ports.length > 0 ? rule.ports : ['main'];
                const rulePlatforms = rule.platforms ?? [];
                const isProc = isProcessRuleType(rule.type);
                const routerProcWarn = isProc && rulePlatforms.includes('router');
                const isHighlighted = highlightedRuleId === rule.id;

                return (
                  <div
                    key={rule.id}
                    className={`rounded-xl border p-3 transition-colors ${
                      isHighlighted
                        ? 'border-emerald-400 bg-emerald-50/60 ring-2 ring-emerald-200 dark:border-emerald-600 dark:bg-emerald-950/30 dark:ring-emerald-900'
                        : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900'
                    }`}
                  >
                    <div className="grid grid-cols-1 gap-2 md:grid-cols-12">
                      <div className="md:col-span-3">
                        <Select
                          value={rule.type}
                          disabled={readOnly}
                          onChange={(e) => {
                            const nextType = e.target.value as CustomRuleType;
                            const inferred = inferDefaultPlatforms(nextType, rule.value);
                            updateRule(rule.id, {
                              type: nextType,
                              ...(inferred ? { platforms: inferred } : {}),
                            });
                          }}
                          className="h-8 text-xs"
                        >
                          {RULE_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="md:col-span-5">
                        <ChipInput
                          values={ruleValues}
                          disabled={readOnly}
                          placeholder="回车添加多个匹配值..."
                          onChange={(nextVals) => {
                            const clean = nextVals.map((v) => v.trim()).filter(Boolean);
                            if (clean.length === 0) return;
                            updateRule(rule.id, { value: clean[0]!, values: clean });
                          }}
                        />
                      </div>
                      <div className="md:col-span-3">
                        <Select
                          value={encodeTarget(rule.target)}
                          disabled={readOnly}
                          onChange={(e) =>
                            updateRule(rule.id, { target: decodeTarget(e.target.value) })
                          }
                          className="h-8 text-xs"
                        >
                          <option value="builtin:DIRECT">DIRECT（直连）</option>
                          <option value="builtin:REJECT">REJECT（拦截）</option>
                          {groups.map((g) => (
                            <option key={g.id} value={`group:${g.id}`}>
                              {g.name}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="flex items-center justify-end gap-1 md:col-span-1">
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => onChange(rules.filter((r) => r.id !== rule.id))}
                            className="cursor-pointer rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                            title="删除规则"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                      <Input
                        value={rule.groupTitle ?? ''}
                        disabled={readOnly}
                        onChange={(e) =>
                          updateRule(rule.id, { groupTitle: e.target.value || undefined })
                        }
                        placeholder="分组标签（可选）"
                        className="h-6 w-28 text-[11px]"
                      />
                      <span className="text-slate-400">端口:</span>
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => togglePort(rule, 'main')}
                        className={`cursor-pointer rounded px-1.5 py-0.5 ${
                          rulePorts.includes('main')
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        主端口
                      </button>
                      {subRulePorts.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          disabled={readOnly}
                          onClick={() => togglePort(rule, p.id)}
                          className={`cursor-pointer rounded px-1.5 py-0.5 ${
                            rulePorts.includes(p.id)
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          同步 {p.port}
                        </button>
                      ))}

                      <span className="ml-1 text-slate-400">适用端:</span>
                      {PLATFORM_LABELS.map((pl) => {
                        const active = rulePlatforms.includes(pl.id);
                        return (
                          <button
                            key={pl.id}
                            type="button"
                            disabled={readOnly}
                            onClick={() => togglePlatform(rule, pl.id)}
                            className={`cursor-pointer rounded px-1.5 py-0.5 ${
                              active
                                ? 'bg-amber-600 text-white'
                                : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            {pl.label}
                          </button>
                        );
                      })}
                      {rulePlatforms.length === 0 && <Badge tone="neutral">全端</Badge>}
                    </div>

                    {routerProcWarn && (
                      <div className="mt-1.5 flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        软路由仅能匹配路由器本机进程，无法识别局域网设备进程（局域网分流请用
                        SRC-IP-CIDR）。
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
