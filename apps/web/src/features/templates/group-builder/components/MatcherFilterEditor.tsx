import type { GroupMemberRef, SourceSummaryDto } from '@subdeck/shared';
import { ChevronDown, ChevronUp, Sliders } from 'lucide-react';
import { type Dispatch, type SetStateAction, useState } from 'react';
import { ChipInput, FieldLabel, Switch } from '@/components/ui/Primitives';
import { COMMON_REGIONS } from '@/lib/ir-utils';
import { PROTOCOLS } from '../../strategy-utils';

interface MatcherFilterEditorProps {
  member: Extract<GroupMemberRef, { kind: 'dynamic' }>;
  sources: readonly SourceSummaryDto[];
  readOnly: boolean;
  onChange: (next: GroupMemberRef) => void;
  showAdvanced: boolean;
  setShowAdvanced: Dispatch<SetStateAction<boolean>>;
}

export function MatcherFilterEditor({
  member,
  sources,
  readOnly,
  onChange,
  showAdvanced,
  setShowAdvanced,
}: MatcherFilterEditorProps) {
  const [showMoreRegions, setShowMoreRegions] = useState(false);

  const visibleRegions = showMoreRegions ? COMMON_REGIONS : COMMON_REGIONS.slice(0, 14);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Switch
          disabled={readOnly}
          checked={member.matcher.includeAll}
          onChange={(v) =>
            onChange({ kind: 'dynamic', matcher: { ...member.matcher, includeAll: v } })
          }
          label="匹配全部存活节点"
        />
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400"
        >
          <Sliders className="h-3 w-3" />
          {showAdvanced ? '收起高级选项' : '倍率与高级筛选'}
          {showAdvanced ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>
      </div>

      {!member.matcher.includeAll && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
              按地区筛选 (点选即匹配)
            </span>
            <button
              type="button"
              onClick={() => setShowMoreRegions((v) => !v)}
              className="cursor-pointer text-[11px] text-indigo-600 hover:underline dark:text-indigo-400"
            >
              {showMoreRegions ? '收起部分地区' : `展开全部 (${COMMON_REGIONS.length})`}
            </button>
          </div>
          <div className="flex flex-wrap gap-1">
            {visibleRegions.map((r) => {
              const selected = member.matcher.regions.includes(r.code);
              return (
                <button
                  key={r.code}
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    const next = selected
                      ? member.matcher.regions.filter((c) => c !== r.code)
                      : [...member.matcher.regions, r.code];
                    onChange({
                      kind: 'dynamic',
                      matcher: { ...member.matcher, regions: next },
                    });
                  }}
                  className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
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
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FieldLabel label="包含关键词">
          <ChipInput
            disabled={readOnly}
            values={member.matcher.keywords}
            placeholder="如 家宽、IPLC、原生..."
            onChange={(next) =>
              onChange({ kind: 'dynamic', matcher: { ...member.matcher, keywords: next } })
            }
          />
        </FieldLabel>
        <FieldLabel label="排除关键词">
          <ChipInput
            disabled={readOnly}
            tone="rose"
            values={member.matcher.excludeKeywords}
            placeholder="如 高倍率、维护、官网..."
            onChange={(next) =>
              onChange({
                kind: 'dynamic',
                matcher: { ...member.matcher, excludeKeywords: next },
              })
            }
          />
        </FieldLabel>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
            限定节点来源 (留空不限)
          </span>
          <div className="mt-1 flex flex-wrap gap-1">
            <button
              type="button"
              disabled={readOnly}
              onClick={() => {
                const has = member.matcher.sourceIds.includes('manual');
                const next = has
                  ? member.matcher.sourceIds.filter((s) => s !== 'manual')
                  : [...member.matcher.sourceIds, 'manual'];
                onChange({ kind: 'dynamic', matcher: { ...member.matcher, sourceIds: next } });
              }}
              className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] ${
                member.matcher.sourceIds.includes('manual')
                  ? 'border-indigo-500 bg-indigo-600 text-white'
                  : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              自建节点
            </button>
            {sources.map((src) => {
              const has = member.matcher.sourceIds.includes(src.id);
              return (
                <button
                  key={src.id}
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    const next = has
                      ? member.matcher.sourceIds.filter((s) => s !== src.id)
                      : [...member.matcher.sourceIds, src.id];
                    onChange({
                      kind: 'dynamic',
                      matcher: { ...member.matcher, sourceIds: next },
                    });
                  }}
                  className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] ${
                    has
                      ? 'border-indigo-500 bg-indigo-600 text-white'
                      : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {src.name}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
            限定协议 (留空不限)
          </span>
          <div className="mt-1 flex flex-wrap gap-1">
            {PROTOCOLS.map((proto) => {
              const has = member.matcher.protocols.includes(proto);
              return (
                <button
                  key={proto}
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    const next = has
                      ? member.matcher.protocols.filter((p) => p !== proto)
                      : [...member.matcher.protocols, proto];
                    onChange({
                      kind: 'dynamic',
                      matcher: { ...member.matcher, protocols: next },
                    });
                  }}
                  className={`cursor-pointer rounded-md border px-1.5 py-0.5 text-[11px] ${
                    has
                      ? 'border-indigo-500 bg-indigo-600 text-white'
                      : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {proto}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}
