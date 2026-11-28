import { useState } from 'react';
import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import type { ProxyProtocol, TemplateIRv1 } from '@subdeck/shared';
import { COMMON_REGIONS } from '@/lib/ir-utils';
import { Badge, Button, Card, ChipInput, FieldLabel, Input, Select, Switch } from '@/components/ui/Primitives';

const PROTOCOL_OPTIONS: ProxyProtocol[] = [
  'vless',
  'vmess',
  'trojan',
  'ss',
  'hysteria2',
  'tuic',
  'wireguard',
  'socks5',
  'http',
  'anytls',
];

export function NodePipelineTab({
  ir,
  readOnly,
  onChange,
}: {
  ir: TemplateIRv1;
  readOnly: boolean;
  onChange: (next: TemplateIRv1) => void;
}) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const pipeline = ir.nodePipeline;

  const updatePipeline = (updater: (prev: TemplateIRv1['nodePipeline']) => TemplateIRv1['nodePipeline']) => {
    if (readOnly) return;
    onChange({ ...ir, nodePipeline: updater(ir.nodePipeline) });
  };

  const toggleRegion = (field: 'includeRegions' | 'excludeRegions', code: string) => {
    if (readOnly) return;
    const current = pipeline.filters[field];
    const next = current.includes(code)
      ? current.filter((c) => c !== code)
      : [...current, code];
    updatePipeline((p) => ({ ...p, filters: { ...p.filters, [field]: next } }));
  };

  const toggleProtocol = (proto: ProxyProtocol) => {
    if (readOnly) return;
    const current = pipeline.filters.protocolAllowlist ?? [];
    const next = current.includes(proto)
      ? current.filter((p) => p !== proto)
      : [...current, proto];
    updatePipeline((p) => ({
      ...p,
      filters: { ...p.filters, protocolAllowlist: next.length > 0 ? next : undefined },
    }));
  };

  return (
    <div className="space-y-5">
      {/* Section 1: Filters */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">节点过滤与倍率控制</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              无需手写正则，通过地区、关键词和倍率滑块过滤无效或高倍率节点
            </p>
          </div>
          <Switch
            checked={pipeline.filters.excludeInfoNodes}
            disabled={readOnly}
            onChange={(v) =>
              updatePipeline((p) => ({ ...p, filters: { ...p.filters, excludeInfoNodes: v } }))
            }
            label="自动过滤官网/流量/到期提示节点"
          />
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              仅保留地区 (留空表示全部地区)
            </label>
            <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-700 dark:bg-slate-800/60">
              {COMMON_REGIONS.slice(0, 18).map((r) => {
                const selected = pipeline.filters.includeRegions.includes(r.code);
                return (
                  <button
                    key={r.code}
                    type="button"
                    disabled={readOnly}
                    onClick={() => toggleRegion('includeRegions', r.code)}
                    className={`cursor-pointer rounded-md border px-2 py-1 text-xs transition-colors ${
                      selected
                        ? 'border-indigo-500 bg-indigo-600 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    {r.flag} {r.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">排除地区</label>
            <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-700 dark:bg-slate-800/60">
              {COMMON_REGIONS.slice(0, 18).map((r) => {
                const selected = pipeline.filters.excludeRegions.includes(r.code);
                return (
                  <button
                    key={r.code}
                    type="button"
                    disabled={readOnly}
                    onClick={() => toggleRegion('excludeRegions', r.code)}
                    className={`cursor-pointer rounded-md border px-2 py-1 text-xs transition-colors ${
                      selected
                        ? 'border-rose-500 bg-rose-600 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    {r.flag} {r.label}
                  </button>
                );
              })}
            </div>
          </div>

          <FieldLabel label="必须包含关键词 (任一命中)" hint="回车添加标签">
            <ChipInput
              values={pipeline.filters.includeKeywords}
              disabled={readOnly}
              tone="emerald"
              placeholder="如 IPLC, IEPL, 专线..."
              onChange={(next) =>
                updatePipeline((p) => ({ ...p, filters: { ...p.filters, includeKeywords: next } }))
              }
            />
          </FieldLabel>

          <FieldLabel label="排除关键词 (命中即过滤)" hint="回车添加标签">
            <ChipInput
              values={pipeline.filters.excludeKeywords}
              disabled={readOnly}
              tone="rose"
              placeholder="如 测试, 维护, 倍率..."
              onChange={(next) =>
                updatePipeline((p) => ({ ...p, filters: { ...p.filters, excludeKeywords: next } }))
              }
            />
          </FieldLabel>
        </div>

        {/* Multiplier & Protocols */}
        <div className="mt-5 grid grid-cols-1 gap-5 border-t border-slate-100 pt-4 dark:border-slate-800 lg:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 dark:border-slate-700 dark:bg-slate-800/50">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">节点倍率上限过滤</span>
              <Switch
                checked={pipeline.filters.multiplierFilter.enabled}
                disabled={readOnly}
                onChange={(v) =>
                  updatePipeline((p) => ({
                    ...p,
                    filters: {
                      ...p.filters,
                      multiplierFilter: { ...p.filters.multiplierFilter, enabled: v },
                    },
                  }))
                }
                label="启用倍率过滤"
              />
            </div>

            {pipeline.filters.multiplierFilter.enabled && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-300">最大允许倍率 (maxMultiplier)</span>
                  <Badge tone="indigo">
                    ≤ {pipeline.filters.multiplierFilter.maxMultiplier ?? 3}x
                  </Badge>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={10}
                  step={0.5}
                  disabled={readOnly}
                  value={pipeline.filters.multiplierFilter.maxMultiplier ?? 3}
                  onChange={(e) =>
                    updatePipeline((p) => ({
                      ...p,
                      filters: {
                        ...p.filters,
                        multiplierFilter: {
                          ...p.filters.multiplierFilter,
                          maxMultiplier: Number(e.target.value),
                        },
                      },
                    }))
                  }
                  className="w-full accent-indigo-600"
                />
                <Switch
                  checked={pipeline.filters.multiplierFilter.includeUnknown}
                  disabled={readOnly}
                  onChange={(v) =>
                    updatePipeline((p) => ({
                      ...p,
                      filters: {
                        ...p.filters,
                        multiplierFilter: { ...p.filters.multiplierFilter, includeUnknown: v },
                      },
                    }))
                  }
                  label="保留未标注倍率的节点"
                />
              </div>
            )}
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 dark:border-slate-700 dark:bg-slate-800/50">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">协议白名单 (留空不限制)</span>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {PROTOCOL_OPTIONS.map((proto) => {
                const active = (pipeline.filters.protocolAllowlist ?? []).includes(proto);
                return (
                  <button
                    key={proto}
                    type="button"
                    disabled={readOnly}
                    onClick={() => toggleProtocol(proto)}
                    className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'border-indigo-500 bg-indigo-600 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {proto.toUpperCase()}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </Card>

      {/* Section 2: Dedup & Rename */}
      <Card className="p-5">
        <h3 className="mb-4 text-sm font-semibold text-slate-900 dark:text-slate-100">节点去重与重命名美化</h3>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="space-y-2.5 rounded-xl border border-slate-200 p-3.5 dark:border-slate-700">
            <Switch
              checked={pipeline.dedup.enabled}
              disabled={readOnly}
              onChange={(v) => updatePipeline((p) => ({ ...p, dedup: { ...p.dedup, enabled: v } }))}
              label="启用节点自动去重"
            />
            {pipeline.dedup.enabled && (
              <>
                <FieldLabel label="去重判断维度">
                  <Select
                    disabled={readOnly}
                    value={pipeline.dedup.strategy}
                    onChange={(e) =>
                      updatePipeline((p) => ({
                        ...p,
                        dedup: {
                          ...p.dedup,
                          strategy: e.target.value as TemplateIRv1['nodePipeline']['dedup']['strategy'],
                        },
                      }))
                    }
                  >
                    <option value="server_port_type_creds">地址+端口+协议+凭据 (推荐)</option>
                    <option value="server_port_type">地址+端口+协议</option>
                    <option value="name">仅按节点名称</option>
                  </Select>
                </FieldLabel>
                <FieldLabel label="冲突保留">
                  <Select
                    disabled={readOnly}
                    value={pipeline.dedup.keep}
                    onChange={(e) =>
                      updatePipeline((p) => ({
                        ...p,
                        dedup: { ...p.dedup, keep: e.target.value as 'first' | 'last' },
                      }))
                    }
                  >
                    <option value="first">保留最先出现</option>
                    <option value="last">保留最后出现</option>
                  </Select>
                </FieldLabel>
              </>
            )}
          </div>

          <div className="space-y-3 rounded-xl border border-slate-200 p-3.5 dark:border-slate-700">
            <Switch
              checked={pipeline.rename.sourcePrefix.enabled}
              disabled={readOnly}
              onChange={(v) =>
                updatePipeline((p) => ({
                  ...p,
                  rename: { ...p.rename, sourcePrefix: { ...p.rename.sourcePrefix, enabled: v } },
                }))
              }
              label="添加来源前缀标签"
            />
            <FieldLabel label="前缀格式">
              <Select
                disabled={readOnly || !pipeline.rename.sourcePrefix.enabled}
                value={pipeline.rename.sourcePrefix.format}
                onChange={(e) =>
                  updatePipeline((p) => ({
                    ...p,
                    rename: {
                      ...p.rename,
                      sourcePrefix: {
                        ...p.rename.sourcePrefix,
                        format: e.target.value as 'bracket' | 'dash' | 'none',
                      },
                    },
                  }))
                }
              >
                <option value="bracket">[来源] 节点名</option>
                <option value="dash">来源 - 节点名</option>
                <option value="none">不加分隔符</option>
              </Select>
            </FieldLabel>
            <Switch
              checked={pipeline.rename.flagFronting}
              disabled={readOnly}
              onChange={(v) =>
                updatePipeline((p) => ({ ...p, rename: { ...p.rename, flagFronting: v } }))
              }
              label="国旗前置 (保留 [来源] 前缀)"
            />
          </div>

          <div className="space-y-3 rounded-xl border border-slate-200 p-3.5 dark:border-slate-700">
            <Switch
              checked={pipeline.rename.emojiTagging.enabled}
              disabled={readOnly}
              onChange={(v) =>
                updatePipeline((p) => ({
                  ...p,
                  rename: { ...p.rename, emojiTagging: { ...p.rename.emojiTagging, enabled: v } },
                }))
              }
              label="自动识别并补全地区国旗"
            />
            <Switch
              checked={pipeline.rename.emojiTagging.useBuiltin364Rules}
              disabled={readOnly || !pipeline.rename.emojiTagging.enabled}
              onChange={(v) =>
                updatePipeline((p) => ({
                  ...p,
                  rename: {
                    ...p.rename,
                    emojiTagging: { ...p.rename.emojiTagging, useBuiltin364Rules: v },
                  },
                }))
              }
              label="内置 364 地区国旗自动识别"
            />
            <Switch
              checked={pipeline.rename.emojiTagging.removeOldEmoji}
              disabled={readOnly || !pipeline.rename.emojiTagging.enabled}
              onChange={(v) =>
                updatePipeline((p) => ({
                  ...p,
                  rename: {
                    ...p.rename,
                    emojiTagging: { ...p.rename.emojiTagging, removeOldEmoji: v },
                  },
                }))
              }
              label="重新识别前清除旧 Emoji"
            />
            <Switch
              checked={pipeline.rename.dedupNodeNames}
              disabled={readOnly}
              onChange={(v) =>
                updatePipeline((p) => ({ ...p, rename: { ...p.rename, dedupNodeNames: v } }))
              }
              label="重名节点自动序号防冲突"
            />
          </div>
        </div>
      </Card>

      {/* Section 3: Collapsible Advanced Replacements & Regex */}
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
                    updatePipeline((p) => ({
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
                    updatePipeline((p) => ({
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
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">节点名称字符串替换列表</span>
                {!readOnly && (
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      updatePipeline((p) => ({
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
                        updatePipeline((p) => ({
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
                        updatePipeline((p) => ({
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
                        updatePipeline((p) => ({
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
                          updatePipeline((p) => ({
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
    </div>
  );
}
