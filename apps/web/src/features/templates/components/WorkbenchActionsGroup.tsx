import type { TemplateIRv1, TemplateSummaryDto } from '@subdeck/shared';
import { CheckCircle2, Download, Eye, PanelRight, Redo2, Save, Trash2, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/Primitives';
import type { TemplateEditorActions } from '../hooks/useTemplateEditorActions';

export function WorkbenchActionsGroup({
  selectedId,
  currentMeta,
  dirty,
  isReadOnly,
  canUndo,
  canRedo,
  draftIr,
  draftName,
  inspectorOpen,
  onToggleInspector,
  onOpenPreview,
  undo,
  redo,
  actions,
}: {
  selectedId: string | null;
  currentMeta: TemplateSummaryDto | null;
  dirty: boolean;
  isReadOnly: boolean;
  canUndo: boolean;
  canRedo: boolean;
  draftIr: TemplateIRv1 | null;
  draftName: string;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  onOpenPreview?: (payload: { templateId: string; ir?: TemplateIRv1; title?: string }) => void;
  undo: () => void;
  redo: () => void;
  actions: TemplateEditorActions;
}) {
  const { exportJsMutation, validateMutation, saveMutation, deleteMutation } = actions;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {!isReadOnly && (
        <>
          <Button
            size="xs"
            variant="outline"
            disabled={!canUndo}
            onClick={undo}
            title="撤销 (Ctrl+Z)"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="xs"
            variant="outline"
            disabled={!canRedo}
            onClick={redo}
            title="重做 (Ctrl+Shift+Z)"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="xs"
            variant="outline"
            loading={validateMutation.isPending}
            onClick={() => draftIr && validateMutation.mutate(draftIr)}
            title="校验模板"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
          </Button>
        </>
      )}
      <Button size="xs" variant={inspectorOpen ? 'primary' : 'outline'} onClick={onToggleInspector}>
        <PanelRight className="h-3.5 w-3.5" /> 实时视图
      </Button>
      {selectedId && draftIr && (
        <>
          <Button
            size="xs"
            variant="outline"
            loading={exportJsMutation.isPending}
            onClick={() => exportJsMutation.mutate()}
          >
            <Download className="h-3.5 w-3.5" /> 导出 JS
          </Button>
          <Button
            size="xs"
            variant="outline"
            onClick={() =>
              onOpenPreview?.({
                templateId: selectedId,
                ir: draftIr,
                title: draftName || currentMeta?.name,
              })
            }
          >
            <Eye className="h-3.5 w-3.5" /> 全屏对比
          </Button>
        </>
      )}
      {!isReadOnly && currentMeta && (
        <>
          <Button
            size="xs"
            loading={saveMutation.isPending}
            disabled={!dirty}
            onClick={() => saveMutation.mutate()}
          >
            <Save className="h-3.5 w-3.5" /> 保存
          </Button>
          <Button
            size="xs"
            variant="outline"
            className="text-rose-600 hover:border-rose-300 dark:text-rose-400"
            title="删除此自定义模板"
            onClick={() => {
              if (confirm(`确认删除模板「${currentMeta.name}」？`))
                deleteMutation.mutate(currentMeta.id);
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </>
      )}
    </div>
  );
}
