import type { Diagnostic, TemplateIRv1 } from '@subdeck/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import yaml from 'yaml';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { DiagnosticPanel } from '@/components/DiagnosticPanel';
import { Card, FieldLabel, Input } from '@/components/ui/Primitives';
import {
  CreateTemplateModal,
  ForkNoticeBar,
  ImportTemplateModal,
  TemplateEditorTabs,
  TemplateHeaderToolbar,
  TemplateIrYamlEditor,
  TemplateSelectorBar,
  TemplateSidebarList,
} from './components';
import { useTemplateEditorActions } from './hooks/useTemplateEditorActions';
import { useTemplateUndoHistory } from './hooks/useTemplateUndoHistory';

type EditorTab = 'pipeline' | 'strategy' | 'dns' | 'overrides';

export function TemplatesPage({
  initialTemplateId,
  onOpenPreview,
}: {
  initialTemplateId?: string | null;
  onOpenPreview?: (payload: { templateId: string; ir?: TemplateIRv1; title?: string }) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(initialTemplateId ?? null);
  const [activeTab, setActiveTab] = useState<EditorTab>('strategy');
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);

  useEffect(() => {
    if (initialTemplateId) {
      setSelectedId(initialTemplateId);
    }
  }, [initialTemplateId]);

  const [draftName, setDraftName] = useState('');
  const [draftDesc, setDraftDesc] = useState('');
  const [revision, setRevision] = useState<number>(1);
  const [irEditorMode, setIrEditorMode] = useState<'visual' | 'yaml'>('visual');
  const [irYamlDraft, setIrYamlDraft] = useState('');
  const [irYamlError, setIrYamlError] = useState<string | null>(null);

  const [validateResult, setValidateResult] = useState<{
    valid: boolean;
    diagnostics: Diagnostic[];
  } | null>(null);

  // Import modal & Fork-on-Edit state
  const [importOpen, setImportOpen] = useState(false);
  const [forkPromptOpen, setForkPromptOpen] = useState(false);
  const [pendingForkIr, setPendingForkIr] = useState<TemplateIRv1 | null>(null);
  const [importContent, setImportContent] = useState('');
  const [importFormat, setImportFormat] = useState<'auto' | 'json' | 'yaml'>('auto');
  const [importName, setImportName] = useState('');

  const listQuery = useQuery({
    queryKey: queryKeys.templates.all(),
    queryFn: api.listTemplates,
  });

  const templates = listQuery.data ?? [];

  // Auto-select first template
  useEffect(() => {
    if (!selectedId && templates.length > 0) {
      const firstUser = templates.find((t) => !t.isBuiltin);
      setSelectedId((firstUser ?? templates[0]!).id);
    }
  }, [selectedId, templates]);

  const detailQuery = useQuery({
    queryKey: queryKeys.templates.detail(selectedId),
    queryFn: () => api.getTemplate(selectedId!),
    enabled: Boolean(selectedId),
  });

  const currentMeta = useMemo(
    () => templates.find((t) => t.id === selectedId) ?? null,
    [templates, selectedId],
  );
  const isReadOnly = Boolean(currentMeta?.isBuiltin);

  const {
    ir: draftIr,
    dirty,
    setDirty,
    canUndo,
    canRedo,
    reset: resetDraftIr,
    pushChange: setDraftIr,
    undo,
    redo,
  } = useTemplateUndoHistory({
    readOnly: isReadOnly,
    onAttemptEditReadOnly: (attemptedIr) => {
      setPendingForkIr(attemptedIr);
      setForkPromptOpen(true);
    },
    onSaveShortcut: () => {
      if (dirty && !actions.saveMutation.isPending) actions.saveMutation.mutate();
    },
  });

  useEffect(() => {
    if (detailQuery.data) {
      setDraftName(detailQuery.data.name);
      setDraftDesc(detailQuery.data.description);
      resetDraftIr(detailQuery.data.ir);
      setRevision(detailQuery.data.revision);
      setValidateResult(null);
      setIrEditorMode('visual');
      setIrYamlError(null);
      setSelectedGroupId(detailQuery.data.ir.groups[0]?.id ?? null);
    }
  }, [detailQuery.data, resetDraftIr]);

  const actions = useTemplateEditorActions({
    selectedId,
    draftIr,
    draftName,
    draftDesc,
    revision,
    currentMeta,
    importContent,
    importFormat,
    importName,
    setSelectedId,
    setRevision,
    setDirty,
    setValidateResult,
    setPendingForkIr,
    setForkPromptOpen,
    setImportOpen,
    setImportContent,
    setImportName,
  });

  const builtinTemplates = useMemo(() => templates.filter((t) => t.isBuiltin), [templates]);
  const userTemplates = useMemo(() => templates.filter((t) => !t.isBuiltin), [templates]);

  const handleIrChange = (next: TemplateIRv1) => {
    setDraftIr(next);
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <TemplateHeaderToolbar
        selectedId={selectedId}
        onImportClick={() => setImportOpen(true)}
        handleExport={actions.handleExport}
      />

      {/* Custom & Builtin Templates Strip */}
      <TemplateSidebarList
        userTemplates={userTemplates}
        builtinTemplates={builtinTemplates}
        selectedId={selectedId}
        setSelectedId={setSelectedId}
        cloneMutation={actions.cloneMutation}
      />

      {/* User Templates Selector Bar */}
      <TemplateSelectorBar
        userTemplates={userTemplates}
        builtinTemplates={builtinTemplates}
        selectedId={selectedId}
        revision={revision}
        currentMeta={currentMeta}
        dirty={dirty}
        isReadOnly={isReadOnly}
        canUndo={canUndo}
        canRedo={canRedo}
        draftIr={draftIr}
        draftName={draftName}
        irEditorMode={irEditorMode}
        setSelectedId={setSelectedId}
        onOpenPreview={onOpenPreview}
        undo={undo}
        redo={redo}
        onToggleIrEditor={() => {
          if (irEditorMode === 'visual' && draftIr) {
            setIrYamlDraft(yaml.stringify(draftIr, { lineWidth: 0 }));
            setIrYamlError(null);
            setIrEditorMode('yaml');
          } else {
            setIrEditorMode('visual');
          }
        }}
        actions={actions}
      />

      {/* Read-only banner for Built-in Presets */}
      <ForkNoticeBar
        isReadOnly={isReadOnly}
        currentMeta={currentMeta}
        cloneMutation={actions.cloneMutation}
      />

      {/* Template Name & Description (Editable for user templates) */}
      {!isReadOnly && draftIr && (
        <Card className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2">
          <FieldLabel label="模板名称">
            <Input
              value={draftName}
              onChange={(e) => {
                setDraftName(e.target.value);
                setDirty(true);
              }}
            />
          </FieldLabel>
          <FieldLabel label="模板说明">
            <Input
              value={draftDesc}
              onChange={(e) => {
                setDraftDesc(e.target.value);
                setDirty(true);
              }}
              placeholder="简短描述此模板的适用场景"
            />
          </FieldLabel>
        </Card>
      )}

      {/* Inline Diagnostic Banner */}
      {validateResult && (
        <DiagnosticPanel
          diagnostics={validateResult.diagnostics}
          emptyLabel="模板结构、DAG 拓扑与策略组引用校验全部通过！"
        />
      )}

      {/* Full TemplateIR YAML Editor */}
      {draftIr && irEditorMode === 'yaml' && (
        <TemplateIrYamlEditor
          irYamlDraft={irYamlDraft}
          setIrYamlDraft={setIrYamlDraft}
          irYamlError={irYamlError}
          setIrYamlError={setIrYamlError}
          isReadOnly={isReadOnly}
          onDraftIrChange={handleIrChange}
        />
      )}

      {/* 6-Tab Visual Editor */}
      {draftIr && irEditorMode === 'visual' && (
        <TemplateEditorTabs
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          draftIr={draftIr}
          selectedId={selectedId}
          selectedGroupId={selectedGroupId}
          setSelectedGroupId={setSelectedGroupId}
          onIrChange={handleIrChange}
          isReadOnly={isReadOnly}
          onRequestClone={() => {
            if (!currentMeta) return;
            actions.cloneMutation.mutate({
              id: currentMeta.id,
              name: `${currentMeta.name} (我的副本)`,
            });
          }}
        />
      )}

      {/* Fork-on-Edit Modal for Read-Only Builtin Presets */}
      <CreateTemplateModal
        forkPromptOpen={forkPromptOpen}
        onCloseForkPrompt={() => {
          setForkPromptOpen(false);
          setPendingForkIr(null);
        }}
        onCloneFinished={() => setForkPromptOpen(false)}
        currentMeta={currentMeta}
        pendingForkIr={pendingForkIr}
        forkCreateMutation={actions.forkCreateMutation}
        cloneMutation={actions.cloneMutation}
      />

      {/* Import Template Modal */}
      <ImportTemplateModal
        importOpen={importOpen}
        onCloseImport={() => setImportOpen(false)}
        importName={importName}
        setImportName={setImportName}
        importFormat={importFormat}
        setImportFormat={setImportFormat}
        importContent={importContent}
        setImportContent={setImportContent}
        importMutation={actions.importMutation}
      />
    </div>
  );
}
