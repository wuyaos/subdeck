import type { TemplateIRv1, TemplateSummaryDto } from '@subdeck/shared';
import { FolderKanban, Pencil } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Select } from '@/components/ui/Primitives';
import type { TemplateEditorActions } from '../hooks/useTemplateEditorActions';
import { TemplateMetaPopover } from './TemplateMetaPopover';
import { WorkbenchActionsGroup } from './WorkbenchActionsGroup';

export type WorkbenchTab = 'pipeline' | 'strategy' | 'dns' | 'overrides' | 'yaml';

const WORKBENCH_TABS: Array<{ id: WorkbenchTab; label: string }> = [
  { id: 'pipeline', label: '1.清洗' },
  { id: 'strategy', label: '2.分流' },
  { id: 'dns', label: '3.DNS' },
  { id: 'overrides', label: '4.覆写' },
  { id: 'yaml', label: 'YAML IR' },
];

export interface TemplateWorkbenchBarProps {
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
  draftDesc: string;
  setDraftName: (v: string) => void;
  setDraftDesc: (v: string) => void;
  setDirty: (v: boolean) => void;
  activeWorkbenchTab: WorkbenchTab;
  onSelectWorkbenchTab: (tab: WorkbenchTab) => void;
  libraryOpen: boolean;
  onToggleLibrary: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  setSelectedId: (id: string) => void;
  onOpenPreview?: (payload: { templateId: string; ir?: TemplateIRv1; title?: string }) => void;
  undo: () => void;
  redo: () => void;
  actions: TemplateEditorActions;
}

/** 单行吸顶模板工作台栏（模板选择/库抽屉/内联改名、Tab 分段、撤销重做与实时视图开关）。 */
export function TemplateWorkbenchBar(props: TemplateWorkbenchBarProps) {
  const {
    userTemplates,
    builtinTemplates,
    selectedId,
    revision,
    currentMeta,
    dirty,
    isReadOnly,
    draftName,
    draftDesc,
    setDraftName,
    setDraftDesc,
    setDirty,
    activeWorkbenchTab,
    onSelectWorkbenchTab,
    libraryOpen,
    onToggleLibrary,
    setSelectedId,
    actions,
  } = props;
  const [metaOpen, setMetaOpen] = useState(false);

  return (
    <div className="sticky top-0 z-20 rounded-xl border border-slate-200/90 bg-white/95 px-2.5 py-1.5 shadow-xs backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative flex flex-wrap items-center gap-1.5">
          <Select
            value={selectedId ?? ''}
            onChange={(e) => setSelectedId(e.target.value)}
            className="w-44 sm:w-52"
          >
            {userTemplates.length > 0 && (
              <optgroup label="我的自定义模板">
                {userTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} (v{t.revision})
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="内置预设 (只读)">
              {builtinTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  [内置] {t.name}
                </option>
              ))}
            </optgroup>
          </Select>

          <Button size="sm" variant={libraryOpen ? 'primary' : 'outline'} onClick={onToggleLibrary}>
            <FolderKanban className="h-3.5 w-3.5" /> 模板库 (
            {userTemplates.length + builtinTemplates.length})
          </Button>

          {currentMeta && !isReadOnly && (
            <button
              type="button"
              onClick={() => setMetaOpen((v) => !v)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              title="点击编辑模板名称与说明"
            >
              <Pencil className="h-3 w-3 text-slate-400" />
              <span className="max-w-[110px] truncate">{draftName || currentMeta.name}</span>
            </button>
          )}

          {currentMeta && (
            <div className="flex items-center gap-1">
              <Badge tone="neutral">v{revision}</Badge>
              {isReadOnly && (
                <Badge tone="amber">
                  内置只读 ·
                  <button
                    type="button"
                    onClick={() =>
                      actions.cloneMutation.mutate({
                        id: currentMeta.id,
                        name: `${currentMeta.name} (副本)`,
                      })
                    }
                    className="ml-0.5 cursor-pointer underline"
                  >
                    克隆
                  </button>
                </Badge>
              )}
              {dirty && (
                <Badge tone="amber">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> 未保存
                </Badge>
              )}
            </div>
          )}

          {metaOpen && !isReadOnly && (
            <TemplateMetaPopover
              draftName={draftName}
              draftDesc={draftDesc}
              setDraftName={setDraftName}
              setDraftDesc={setDraftDesc}
              setDirty={setDirty}
              onClose={() => setMetaOpen(false)}
            />
          )}
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
          {WORKBENCH_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectWorkbenchTab(tab.id)}
              className={`cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                activeWorkbenchTab === tab.id
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <WorkbenchActionsGroup {...props} />
      </div>
    </div>
  );
}
