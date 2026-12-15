import { clashYamlToCustomRules, customRulesToClashYaml } from '@subdeck/engine';
import type { CustomRule, PortBinding, ProxyGroupSpec } from '@subdeck/shared';
import { Code2, LayoutGrid, Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Primitives';
import { YamlPlusRulesPane } from './YamlPlusRulesPane';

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

      <YamlPlusRulesPane
        mode={mode}
        yamlDraft={yamlDraft}
        setYamlDraft={setYamlDraft}
        yamlErrors={yamlErrors}
        setYamlErrors={setYamlErrors}
        readOnly={readOnly}
        groups={groups}
        rules={rules}
        subRulePorts={subRulePorts}
        highlightedRuleId={highlightedRuleId}
        onChange={onChange}
      />
    </div>
  );
}
