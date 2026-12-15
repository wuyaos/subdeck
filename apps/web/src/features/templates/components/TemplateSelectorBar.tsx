import type { TemplateIRv1, TemplateSummaryDto } from '@subdeck/shared';
import {
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Eye,
  LayoutGrid,
  Redo2,
  Save,
  Trash2,
  Undo2,
} from 'lucide-react';
import { Badge, Button, Card, Select } from '@/components/ui/Primitives';
import type { TemplateEditorActions } from '../hooks/useTemplateEditorActions';

/**
 * 当前编辑模板选择 / 操作工具栏（User Templates Selector Bar）：
 * 自 TemplatesPage.tsx 原样搬移，按钮文案、title、快捷键语义与回调体逐字未改。
 */
export function TemplateSelectorBar({
  userTemplates,
  builtinTemplates,
  selectedId,
  revision,
  currentMeta,
  dirty,
  isReadOnly,
  canUndo,
  canRedo,
  draftIr,
  draftName,
  irEditorMode,
  setSelectedId,
  onOpenPreview,
  undo,
  redo,
  onToggleIrEditor,
  actions,
}: {
  userTemplates: TemplateSummaryDto[];
  builtinTemplates: TemplateSummaryDto[];
  selectedId: string | null;
  revision: number;
  currentMeta: TemplateSummaryDto | null;
  dirty: boolean;
  isReadOnly: boolean;
  canUndo: boolean;
  canRedo: boolean;
  draftIr: TemplateIRv1 | null;
  draftName: string;
  irEditorMode: 'visual' | 'yaml';
  setSelectedId: (id: string) => void;
  onOpenPreview?: (payload: { templateId: string; ir?: TemplateIRv1; title?: string }) => void;
  undo: () => void;
  redo: () => void;
  onToggleIrEditor: () => void;
  actions: TemplateEditorActions;
}) {
  const { cloneMutation, exportJsMutation, validateMutation, saveMutation, deleteMutation } =
    actions;

  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
          当前编辑模板:
        </span>
        <Select
          value={selectedId ?? ''}
          onChange={(e) => setSelectedId(e.target.value)}
          className="w-64 sm:w-72"
        >
          {userTemplates.length > 0 && (
            <optgroup label="我的自定义模板">
              {userTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} (v{t.revision} / {t.groupCount} 组)
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="内置预设 (只读)">
            {builtinTemplates.map((t) => (
              <option key={t.id} value={t.id}>
                [只读] {t.name}
              </option>
            ))}
          </optgroup>
        </Select>

        {currentMeta && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Badge tone="neutral">v{revision}</Badge>
            {currentMeta.referencingProfileCount > 0 && (
              <Badge tone="sky">被 {currentMeta.referencingProfileCount} 个分发绑定</Badge>
            )}
            {dirty && <Badge tone="amber">未保存修改</Badge>}
          </div>
        )}
      </div>

      {currentMeta && (
        <div className="flex flex-wrap items-center gap-2">
          {isReadOnly ? (
            <>
              {selectedId && draftIr && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    onOpenPreview?.({
                      templateId: selectedId,
                      ir: draftIr,
                      title: draftName || currentMeta.name,
                    })
                  }
                >
                  <Eye className="h-3.5 w-3.5" /> 实时预览与诊断
                </Button>
              )}
              {selectedId && draftIr && (
                <Button
                  size="sm"
                  variant="outline"
                  loading={exportJsMutation.isPending}
                  onClick={() => exportJsMutation.mutate()}
                >
                  <Download className="h-3.5 w-3.5" /> 导出 JS 覆写
                </Button>
              )}
              <Button
                size="sm"
                loading={cloneMutation.isPending}
                onClick={() =>
                  cloneMutation.mutate({
                    id: currentMeta.id,
                    name: `${currentMeta.name} (副本)`,
                  })
                }
              >
                <Copy className="h-3.5 w-3.5" /> 克隆并编辑此预设
              </Button>
            </>
          ) : (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={!canUndo}
                onClick={undo}
                title="撤销 (Ctrl+Z)"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!canRedo}
                onClick={redo}
                title="重做 (Ctrl+Y)"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </Button>
              <Button size="sm" variant="outline" onClick={onToggleIrEditor}>
                {irEditorMode === 'visual' ? (
                  <>
                    <Code2 className="h-3.5 w-3.5" /> YAML 源码
                  </>
                ) : (
                  <>
                    <LayoutGrid className="h-3.5 w-3.5" /> 返回可视化
                  </>
                )}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => cloneMutation.mutate({ id: currentMeta.id })}
              >
                <Copy className="h-3.5 w-3.5" /> 另存副本
              </Button>
              <Button
                size="sm"
                variant="outline"
                loading={validateMutation.isPending}
                onClick={() => draftIr && validateMutation.mutate(draftIr)}
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> 实时校验
              </Button>
              {selectedId && draftIr && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    onOpenPreview?.({
                      templateId: selectedId,
                      ir: draftIr,
                      title: draftName || currentMeta.name,
                    })
                  }
                >
                  <Eye className="h-3.5 w-3.5" /> 实时预览与诊断
                </Button>
              )}
              {selectedId && draftIr && (
                <Button
                  size="sm"
                  variant="outline"
                  loading={exportJsMutation.isPending}
                  onClick={() => exportJsMutation.mutate()}
                >
                  <Download className="h-3.5 w-3.5" /> 导出 JS 覆写
                </Button>
              )}
              <Button
                size="sm"
                loading={saveMutation.isPending}
                disabled={!dirty}
                onClick={() => saveMutation.mutate()}
              >
                <Save className="h-3.5 w-3.5" /> 保存修改
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="text-rose-600 hover:border-rose-300 hover:text-rose-700 dark:text-rose-400"
                onClick={() => {
                  if (confirm(`确认删除模板「${currentMeta.name}」？`)) {
                    deleteMutation.mutate(currentMeta.id);
                  }
                }}
              >
                <Trash2 className="h-3.5 w-3.5 text-rose-500" /> 删除模板
              </Button>
            </>
          )}
        </div>
      )}
    </Card>
  );
}
