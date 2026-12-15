import type { PreviewTemplateResponse, ProfileSummaryDto, TemplateIRv1 } from '@subdeck/shared';
import { Eye, RefreshCw, X } from 'lucide-react';
import { formatRelativeTime } from '@/lib/format';
import { TopologyGraphView } from '../topology';
import { Badge, Button } from '../ui/Primitives';

export function PreviewDrawerHeader({
  mode,
  headerTitle,
  activeProfile,
  activeTemplateName,
  ir,
  loading,
  onRerun,
  onClose,
}: {
  mode: 'profile' | 'template';
  headerTitle: string;
  activeProfile: ProfileSummaryDto | null;
  activeTemplateName: string;
  ir?: TemplateIRv1;
  loading: boolean;
  onRerun: () => void;
  onClose: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
            <Eye className="h-4 w-4" />
          </div>
          <h2 className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">
            {headerTitle}
          </h2>
          <Badge tone={mode === 'profile' ? 'emerald' : 'indigo'}>
            {mode === 'profile' ? 'Profile 分发预览' : '模板编译预览'}
          </Badge>
          {mode === 'template' && ir && <Badge tone="amber">实时草稿</Badge>}
        </div>
        <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
          {mode === 'profile' && activeProfile
            ? `关联模板: ${activeTemplateName} | 订阅源 ${activeProfile.sourceIds.length} 个 | 累计拉取 ${activeProfile.accessCount} 次 | 最近访问: ${formatRelativeTime(activeProfile.lastAccessAt)}`
            : '即时验证节点清洗、策略折叠、链式克隆与各客户端编译产物'}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <Button size="xs" variant="outline" loading={loading} onClick={onRerun}>
          <RefreshCw className="h-3.5 w-3.5" />
          重新编译
        </Button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function StatPill({
  label,
  value,
  tone = 'slate',
}: {
  label: string;
  value: number | string;
  tone?: 'slate' | 'emerald' | 'indigo' | 'violet';
}) {
  const color = {
    slate: 'text-slate-900 dark:text-slate-100',
    emerald: 'text-emerald-600 dark:text-emerald-400',
    indigo: 'text-indigo-600 dark:text-indigo-400',
    violet: 'text-violet-600 dark:text-violet-400',
  }[tone];

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
      <p className="text-[11px] text-slate-500 dark:text-slate-400">{label}</p>
      <p className={`mt-0.5 text-base font-bold tabular-nums ${color}`}>{value}</p>
    </div>
  );
}

export function PreviewStatsBar({
  stats,
}: {
  stats: NonNullable<PreviewTemplateResponse['stats']>;
}) {
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
      <StatPill label="输入节点" value={stats.inputNodeCount} />
      <StatPill label="存活节点" value={stats.survivingNodeCount} tone="emerald" />
      <StatPill label="去重" value={stats.dedupedCount} />
      <StatPill label="过滤" value={stats.filteredOutCount} />
      <StatPill label="策略组" value={stats.emittedGroupCount} tone="indigo" />
      <StatPill label="链式虚拟" value={stats.chainedVirtualNodeCount} tone="violet" />
      <StatPill label="规则集 / 规则" value={`${stats.ruleSetCount} / ${stats.customRuleCount}`} />
    </div>
  );
}

export function PreviewCodePane({
  outputTab,
  previewResult,
}: {
  outputTab: 'code' | 'topology';
  previewResult: PreviewTemplateResponse;
}) {
  return outputTab === 'code' ? (
    <pre className="max-h-[520px] overflow-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
      {previewResult.content}
    </pre>
  ) : (
    <div className="p-4">
      <TopologyGraphView graph={previewResult.topology} />
    </div>
  );
}
