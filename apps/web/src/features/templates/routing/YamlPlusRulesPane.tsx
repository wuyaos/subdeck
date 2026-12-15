import { clashYamlToCustomRules, inferDefaultPlatforms } from '@subdeck/engine';
import type {
  CustomRule,
  CustomRuleType,
  DevicePlatform,
  PortBinding,
  ProxyGroupSpec,
  TargetRef,
} from '@subdeck/shared';
import { Sparkles } from 'lucide-react';
import { LazyYamlEditor } from '@/components/ui/LazyYamlEditor';
import { BubbleRuleCardList } from './BubbleRuleCardList';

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

export function YamlPlusRulesPane({
  mode,
  yamlDraft,
  setYamlDraft,
  yamlErrors,
  setYamlErrors,
  readOnly,
  groups,
  rules,
  subRulePorts,
  highlightedRuleId,
  onChange,
}: {
  mode: 'visual' | 'yaml';
  yamlDraft: string;
  setYamlDraft: (val: string) => void;
  yamlErrors: Array<{ line?: number; message: string }>;
  setYamlErrors: (errors: Array<{ line?: number; message: string }>) => void;
  readOnly: boolean;
  groups: ProxyGroupSpec[];
  rules: CustomRule[];
  subRulePorts: PortBinding[];
  highlightedRuleId?: string;
  onChange: (next: CustomRule[]) => void;
}) {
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

  return mode === 'yaml' ? (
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
          暂无自定义规则，点击上方「添加规则」或「快捷添加」，或切换到 YAML 模式粘贴 Clash 规则。
        </div>
      ) : (
        <BubbleRuleCardList
          rules={rules}
          groups={groups}
          subRulePorts={subRulePorts}
          readOnly={readOnly}
          highlightedRuleId={highlightedRuleId}
          updateRule={updateRule}
          togglePort={togglePort}
          togglePlatform={togglePlatform}
          onChange={onChange}
        />
      )}
    </div>
  );
}
