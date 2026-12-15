import type { TemplateSummaryDto } from '@subdeck/shared';
import { Copy, Lock } from 'lucide-react';
import { Button } from '@/components/ui/Primitives';
import type { TemplateEditorActions } from '../hooks/useTemplateEditorActions';

/**
 * 内置预设只读提示横幅（Read-only banner for Built-in Presets）：
 * 自 TemplatesPage.tsx 原样搬移，文案与克隆按钮回调体逐字保持。
 */
export function ForkNoticeBar({
  isReadOnly,
  currentMeta,
  cloneMutation,
}: {
  isReadOnly: boolean;
  currentMeta: TemplateSummaryDto | null;
  cloneMutation: TemplateEditorActions['cloneMutation'];
}) {
  if (!isReadOnly || !currentMeta) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
      <div className="flex items-center gap-2">
        <Lock className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>
          您当前正在浏览内置预设 <strong>{currentMeta.name}</strong>
          （只读保护）。点击右侧按钮可一键克隆为您的个人可编辑模板。
        </span>
      </div>
      <Button
        size="xs"
        onClick={() =>
          cloneMutation.mutate({
            id: currentMeta.id,
            name: `${currentMeta.name} (副本)`,
          })
        }
      >
        <Copy className="h-3 w-3" /> 克隆并编辑
      </Button>
    </div>
  );
}
