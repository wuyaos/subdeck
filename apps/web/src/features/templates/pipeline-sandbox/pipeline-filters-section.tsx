import type { NodePipeline, ProxyProtocol } from '@subdeck/shared';
import { Badge, Card, ChipInput, FieldLabel, Switch } from '@/components/ui/Primitives';
import { COMMON_REGIONS } from '@/lib/ir-utils';
import { PROTOCOL_OPTIONS } from './sandbox-samples';

export interface PipelineSectionProps {
  pipeline: NodePipeline;
  readOnly: boolean;
  update: (updater: (prev: NodePipeline) => NodePipeline) => void;
}

/** Section 1：节点过滤与倍率控制（行为与原 NodePipelineTab 完全一致）。 */
export function FiltersSection({ pipeline, readOnly, update }: PipelineSectionProps) {
  const toggleRegion = (field: 'includeRegions' | 'excludeRegions', code: string) => {
    if (readOnly) return;
    const current = pipeline.filters[field];
    const next = current.includes(code) ? current.filter((c) => c !== code) : [...current, code];
    update((p) => ({ ...p, filters: { ...p.filters, [field]: next } }));
  };

  const toggleProtocol = (proto: ProxyProtocol) => {
    if (readOnly) return;
    const current = pipeline.filters.protocolAllowlist ?? [];
    const next = current.includes(proto) ? current.filter((p) => p !== proto) : [...current, proto];
    update((p) => ({
      ...p,
      filters: { ...p.filters, protocolAllowlist: next.length > 0 ? next : undefined },
    }));
  };

  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            节点过滤与倍率控制
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            无需手写正则，通过地区、关键词和倍率滑块过滤无效或高倍率节点
          </p>
        </div>
        <Switch
          checked={pipeline.filters.excludeInfoNodes}
          disabled={readOnly}
          onChange={(v) =>
            update((p) => ({ ...p, filters: { ...p.filters, excludeInfoNodes: v } }))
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
              update((p) => ({
                ...p,
                filters: { ...p.filters, includeKeywords: next },
              }))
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
              update((p) => ({
                ...p,
                filters: { ...p.filters, excludeKeywords: next },
              }))
            }
          />
        </FieldLabel>
      </div>

      {/* Multiplier & Protocols */}
      <div className="mt-5 grid grid-cols-1 gap-5 border-t border-slate-100 pt-4 dark:border-slate-800 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 dark:border-slate-700 dark:bg-slate-800/50">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              节点倍率上限过滤
            </span>
            <Switch
              checked={pipeline.filters.multiplierFilter.enabled}
              disabled={readOnly}
              onChange={(v) =>
                update((p) => ({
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
                <span className="text-slate-600 dark:text-slate-300">
                  最大允许倍率 (maxMultiplier)
                </span>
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
                  update((p) => ({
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
                  update((p) => ({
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
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            协议白名单 (留空不限制)
          </span>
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
  );
}
