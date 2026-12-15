import { inferDefaultPlatforms, isProcessRuleType } from '@subdeck/engine';
import type {
  CustomRule,
  CustomRuleType,
  DevicePlatform,
  PortBinding,
  ProxyGroupSpec,
  TargetRef,
} from '@subdeck/shared';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { Badge, ChipInput, Input, Select } from '@/components/ui/Primitives';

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

function encodeTarget(t: TargetRef): string {
  return t.kind === 'builtin' ? `builtin:${t.target}` : `group:${t.groupId}`;
}

function decodeTarget(val: string): TargetRef {
  if (val.startsWith('builtin:')) {
    return { kind: 'builtin', target: val.slice(8) as 'DIRECT' | 'REJECT' | 'REJECT_DROP' };
  }
  return { kind: 'group', groupId: val.slice(6) };
}

export function BubbleRuleCardList({
  rules,
  groups,
  subRulePorts,
  readOnly,
  highlightedRuleId,
  updateRule,
  togglePort,
  togglePlatform,
  onChange,
}: {
  rules: CustomRule[];
  groups: ProxyGroupSpec[];
  subRulePorts: PortBinding[];
  readOnly: boolean;
  highlightedRuleId?: string;
  updateRule: (id: string, patch: Partial<CustomRule>) => void;
  togglePort: (rule: CustomRule, portId: string) => void;
  togglePlatform: (rule: CustomRule, plat: DevicePlatform) => void;
  onChange: (next: CustomRule[]) => void;
}) {
  return (
    <div className="space-y-2">
      {rules.map((rule) => {
        const ruleValues = rule.values && rule.values.length > 0 ? rule.values : [rule.value];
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
                  onChange={(e) => updateRule(rule.id, { target: decodeTarget(e.target.value) })}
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
                onChange={(e) => updateRule(rule.id, { groupTitle: e.target.value || undefined })}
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
                软路由仅能匹配路由器本机进程，无法识别局域网设备进程（局域网分流请用 SRC-IP-CIDR）。
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
