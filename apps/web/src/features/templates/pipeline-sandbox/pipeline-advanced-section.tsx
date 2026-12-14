import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button, Card, FieldLabel, Input, Switch } from '@/components/ui/Primitives';
import type { PipelineSectionProps } from './pipeline-filters-section';

/** Section 3：可折叠的高级正则过滤与名称替换（行为与原 NodePipelineTab 完全一致）。 */
export function AdvancedSection({ pipeline, readOnly, update }: PipelineSectionProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false);

  return (
    <Card className="overflow-hidden">
      <button
        type="button"
        onClick={() => setAdvancedOpen((v) => !v)}
        className="flex w-full cursor-pointer items-center justify-between px-5 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
      >
        <div>
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            高级正则过滤与名称替换 (可选)
          </span>
          <span className="ml-2 text-xs text-slate-400">
            {pipeline.rename.replacements.length} 条替换规则
          </span>
        </div>
        {advancedOpen ? (
          <ChevronDown className="h-4 w-4 text-slate-400" />
        ) : (
          <ChevronRight className="h-4 w-4 text-slate-400" />
        )}
      </button>

      {advancedOpen && (
        <div className="space-y-4 border-t border-slate-100 p-5 dark:border-slate-800">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FieldLabel label="高级包含正则 (advancedIncludeRegex)">
              <Input
                disabled={readOnly}
                value={pipeline.filters.advancedIncludeRegex ?? ''}
                onChange={(e) =>
                  update((p) => ({
                    ...p,
                    filters: {
                      ...p.filters,
                      advancedIncludeRegex: e.target.value || undefined,
                    },
                  }))
                }
                placeholder="留空不启用"
                className="font-mono text-xs"
              />
            </FieldLabel>
            <FieldLabel label="高级排除正则 (advancedExcludeRegex)">
              <Input
                disabled={readOnly}
                value={pipeline.filters.advancedExcludeRegex ?? ''}
                onChange={(e) =>
                  update((p) => ({
                    ...p,
                    filters: {
                      ...p.filters,
                      advancedExcludeRegex: e.target.value || undefined,
                    },
                  }))
                }
                placeholder="留空不启用"
                className="font-mono text-xs"
              />
            </FieldLabel>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                节点名称字符串替换列表
              </span>
              {!readOnly && (
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() =>
                    update((p) => ({
                      ...p,
                      rename: {
                        ...p.rename,
                        replacements: [
                          ...p.rename.replacements,
                          {
                            id: `rep_${Date.now()}`,
                            find: '',
                            replace: '',
                            isRegex: false,
                            caseInsensitive: true,
                          },
                        ],
                      },
                    }))
                  }
                >
                  <Plus className="h-3 w-3" /> 添加替换规则
                </Button>
              )}
            </div>

            {pipeline.rename.replacements.map((rep, idx) => (
              <div key={rep.id} className="grid grid-cols-12 items-center gap-2">
                <div className="col-span-4">
                  <Input
                    disabled={readOnly}
                    value={rep.find}
                    onChange={(e) =>
                      update((p) => ({
                        ...p,
                        rename: {
                          ...p.rename,
                          replacements: p.rename.replacements.map((item, i) =>
                            i === idx ? { ...item, find: e.target.value } : item,
                          ),
                        },
                      }))
                    }
                    placeholder="查找文本/正则"
                    className="font-mono text-xs"
                  />
                </div>
                <div className="col-span-4">
                  <Input
                    disabled={readOnly}
                    value={rep.replace}
                    onChange={(e) =>
                      update((p) => ({
                        ...p,
                        rename: {
                          ...p.rename,
                          replacements: p.rename.replacements.map((item, i) =>
                            i === idx ? { ...item, replace: e.target.value } : item,
                          ),
                        },
                      }))
                    }
                    placeholder="替换为 (可留空)"
                    className="font-mono text-xs"
                  />
                </div>
                <div className="col-span-4 flex items-center justify-between gap-2">
                  <Switch
                    disabled={readOnly}
                    checked={rep.isRegex}
                    onChange={(v) =>
                      update((p) => ({
                        ...p,
                        rename: {
                          ...p.rename,
                          replacements: p.rename.replacements.map((item, i) =>
                            i === idx ? { ...item, isRegex: v } : item,
                          ),
                        },
                      }))
                    }
                    label="正则"
                  />
                  {!readOnly && (
                    <Button
                      size="xs"
                      variant="outline"
                      className="text-rose-600 hover:border-rose-300 hover:text-rose-700 dark:text-rose-400"
                      onClick={() =>
                        update((p) => ({
                          ...p,
                          rename: {
                            ...p.rename,
                            replacements: p.rename.replacements.filter((_, i) => i !== idx),
                          },
                        }))
                      }
                    >
                      <Trash2 className="h-3 w-3 text-rose-500" /> 删除
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}
