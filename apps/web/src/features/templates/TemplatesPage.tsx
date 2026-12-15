import type { TemplateIRv1 } from '@subdeck/shared';
import { DiagnosticPanel } from '@/components/DiagnosticPanel';
import { TemplateEditorTabs, TemplateLibraryDrawer, TemplateWorkbenchBar } from './components';
import { TemplatePageModals } from './components/TemplatePageModals';
import { useTemplatesWorkbench } from './hooks/useTemplatesWorkbench';

export function TemplatesPage({
  initialTemplateId,
  onOpenPreview,
}: {
  initialTemplateId?: string | null;
  onOpenPreview?: (payload: { templateId: string; ir?: TemplateIRv1; title?: string }) => void;
}) {
  const wb = useTemplatesWorkbench(initialTemplateId);

  return (
    <div className="space-y-3">
      <TemplateWorkbenchBar
        userTemplates={wb.userTemplates}
        builtinTemplates={wb.builtinTemplates}
        selectedId={wb.selectedId}
        revision={wb.revision}
        currentMeta={wb.currentMeta}
        dirty={wb.dirty}
        isReadOnly={wb.isReadOnly}
        canUndo={wb.canUndo}
        canRedo={wb.canRedo}
        draftIr={wb.draftIr}
        draftName={wb.draftName}
        draftDesc={wb.draftDesc}
        setDraftName={wb.setDraftName}
        setDraftDesc={wb.setDraftDesc}
        setDirty={wb.setDirty}
        activeWorkbenchTab={wb.activeTab}
        onSelectWorkbenchTab={wb.handleSelectWorkbenchTab}
        libraryOpen={wb.libraryOpen}
        onToggleLibrary={() => wb.setLibraryOpen((v) => !v)}
        inspectorOpen={wb.inspectorOpen}
        onToggleInspector={wb.toggleInspector}
        setSelectedId={wb.setSelectedId}
        onOpenPreview={onOpenPreview}
        undo={wb.undo}
        redo={wb.redo}
        actions={wb.actions}
      />

      <TemplateLibraryDrawer
        open={wb.libraryOpen}
        onClose={() => wb.setLibraryOpen(false)}
        userTemplates={wb.userTemplates}
        builtinTemplates={wb.builtinTemplates}
        selectedId={wb.selectedId}
        onSelectTemplate={wb.setSelectedId}
        onImportClick={() => wb.setImportOpen(true)}
        actions={wb.actions}
      />

      {wb.validateResult && (
        <DiagnosticPanel
          diagnostics={wb.validateResult.diagnostics}
          emptyLabel="模板结构、DAG 拓扑与策略组引用校验全部通过！"
        />
      )}

      {wb.draftIr && (
        <TemplateEditorTabs
          activeTab={wb.activeTab}
          setActiveTab={wb.setActiveTab}
          draftIr={wb.draftIr}
          selectedId={wb.selectedId}
          selectedGroupId={wb.selectedGroupId}
          setSelectedGroupId={wb.setSelectedGroupId}
          onIrChange={wb.setDraftIr}
          onYamlIrChange={wb.setDraftIrFromYaml}
          inspectorOpen={wb.inspectorOpen}
          irYamlDraft={wb.irYamlDraft}
          setIrYamlDraft={wb.setIrYamlDraft}
          irYamlError={wb.irYamlError}
          setIrYamlError={wb.setIrYamlError}
          isReadOnly={wb.isReadOnly}
          onRequestClone={() => {
            if (!wb.currentMeta) return;
            wb.actions.cloneMutation.mutate({
              id: wb.currentMeta.id,
              name: `${wb.currentMeta.name} (我的副本)`,
            });
          }}
        />
      )}

      <TemplatePageModals
        forkPromptOpen={wb.forkPromptOpen}
        onCloseForkPrompt={() => {
          wb.setForkPromptOpen(false);
          wb.setPendingForkIr(null);
        }}
        onCloneFinished={() => wb.setForkPromptOpen(false)}
        currentMeta={wb.currentMeta}
        pendingForkIr={wb.pendingForkIr}
        importOpen={wb.importOpen}
        onCloseImport={() => wb.setImportOpen(false)}
        importName={wb.importName}
        setImportName={wb.setImportName}
        importFormat={wb.importFormat}
        setImportFormat={wb.setImportFormat}
        importContent={wb.importContent}
        setImportContent={wb.setImportContent}
        actions={wb.actions}
      />
    </div>
  );
}
