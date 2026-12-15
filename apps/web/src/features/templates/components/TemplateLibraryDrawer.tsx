import type { TemplateSummaryDto } from '@subdeck/shared';
import { createDefaultTemplateIR } from '@subdeck/shared';
import { Download, Plus, Upload, X } from 'lucide-react';
import { Button, Card } from '@/components/ui/Primitives';
import type { TemplateEditorActions } from '../hooks/useTemplateEditorActions';
import { TemplateSidebarList } from './TemplateSidebarList';

/** 按需展开的模板库面板：复用自定义 + 内置预设卡片网格，集成新建/导入/导出。 */
export function TemplateLibraryDrawer({
  open,
  onClose,
  userTemplates,
  builtinTemplates,
  selectedId,
  onSelectTemplate,
  onImportClick,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  userTemplates: TemplateSummaryDto[];
  builtinTemplates: TemplateSummaryDto[];
  selectedId: string | null;
  onSelectTemplate: (id: string) => void;
  onImportClick: () => void;
  actions: TemplateEditorActions;
}) {
  if (!open) return null;

  const handleCreateBlank = () => {
    const ir = createDefaultTemplateIR({
      meta: { name: '新建空白模板', description: '', tags: [], presetOrigin: 'custom' },
    });
    actions.forkCreateMutation.mutate(
      { name: '新建空白模板', description: '', ir },
      { onSuccess: () => onClose() },
    );
  };

  return (
    <Card className="space-y-3 border-indigo-200/80 p-3.5 shadow-md dark:border-indigo-800/60">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            模板库（自定义 {userTemplates.length} · 内置 {builtinTemplates.length}）
          </span>
          <span className="text-[11px] text-slate-400">点击卡片切换当前编辑模板</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="xs"
            variant="primary"
            loading={actions.forkCreateMutation.isPending}
            onClick={handleCreateBlank}
          >
            <Plus className="h-3 w-3" /> 新建空白
          </Button>
          <Button size="xs" variant="outline" onClick={onImportClick}>
            <Upload className="h-3 w-3" /> 导入 JSON/YAML
          </Button>
          {selectedId && (
            <>
              <Button size="xs" variant="outline" onClick={() => actions.handleExport('yaml')}>
                <Download className="h-3 w-3" /> 导出 YAML
              </Button>
              <Button size="xs" variant="outline" onClick={() => actions.handleExport('json')}>
                <Download className="h-3 w-3" /> 导出 JSON
              </Button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
            title="收起模板库"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <TemplateSidebarList
        userTemplates={userTemplates}
        builtinTemplates={builtinTemplates}
        selectedId={selectedId}
        setSelectedId={(id) => {
          onSelectTemplate(id);
          onClose();
        }}
        cloneMutation={actions.cloneMutation}
      />
    </Card>
  );
}
