import type { TemplateIRv1, TemplateSummaryDto } from '@subdeck/shared';
import type { TemplateEditorActions } from '../hooks/useTemplateEditorActions';
import { CreateTemplateModal, ImportTemplateModal } from './CreateTemplateModal';

export function TemplatePageModals({
  forkPromptOpen,
  onCloseForkPrompt,
  onCloneFinished,
  currentMeta,
  pendingForkIr,
  importOpen,
  onCloseImport,
  importName,
  setImportName,
  importFormat,
  setImportFormat,
  importContent,
  setImportContent,
  actions,
}: {
  forkPromptOpen: boolean;
  onCloseForkPrompt: () => void;
  onCloneFinished: () => void;
  currentMeta: TemplateSummaryDto | null;
  pendingForkIr: TemplateIRv1 | null;
  importOpen: boolean;
  onCloseImport: () => void;
  importName: string;
  setImportName: (v: string) => void;
  importFormat: 'auto' | 'json' | 'yaml';
  setImportFormat: (v: 'auto' | 'json' | 'yaml') => void;
  importContent: string;
  setImportContent: (v: string) => void;
  actions: TemplateEditorActions;
}) {
  return (
    <>
      <CreateTemplateModal
        forkPromptOpen={forkPromptOpen}
        onCloseForkPrompt={onCloseForkPrompt}
        onCloneFinished={onCloneFinished}
        currentMeta={currentMeta}
        pendingForkIr={pendingForkIr}
        forkCreateMutation={actions.forkCreateMutation}
        cloneMutation={actions.cloneMutation}
      />
      <ImportTemplateModal
        importOpen={importOpen}
        onCloseImport={onCloseImport}
        importName={importName}
        setImportName={setImportName}
        importFormat={importFormat}
        setImportFormat={setImportFormat}
        importContent={importContent}
        setImportContent={setImportContent}
        importMutation={actions.importMutation}
      />
    </>
  );
}
