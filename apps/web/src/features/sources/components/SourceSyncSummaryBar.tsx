import type { SourceSummaryDto } from '@subdeck/shared';
import { Plus, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Primitives';
import type { useSourcesActions } from '../hooks/useSourcesActions';

type SourcesActions = ReturnType<typeof useSourcesActions>;

interface SourceSyncSummaryBarProps {
  sources: SourceSummaryDto[];
  syncAllMutation: SourcesActions['syncAllMutation'];
  onAdd: SourcesActions['openCreateSource'];
}

export function SourceSyncSummaryBar({
  sources,
  syncAllMutation,
  onAdd,
}: SourceSyncSummaryBarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span>总节点数: {sources.reduce((sum, s) => sum + s.nodeCount, 0)}</span>
        <span className="text-slate-300 dark:text-slate-600">/</span>
        <span>
          已启用: {sources.filter((s) => s.enabled).length}/{sources.length}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          loading={syncAllMutation.isPending}
          onClick={() => syncAllMutation.mutate()}
          disabled={sources.length === 0}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          全部同步
        </Button>
        <Button size="sm" onClick={onAdd}>
          <Plus className="h-3.5 w-3.5" />
          添加订阅源
        </Button>
      </div>
    </div>
  );
}
