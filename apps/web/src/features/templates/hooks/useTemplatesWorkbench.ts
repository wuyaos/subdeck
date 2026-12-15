import type { Diagnostic, TemplateIRv1 } from '@subdeck/shared';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import yaml from 'yaml';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import type { WorkbenchTab } from '../components';
import { useTemplateEditorActions } from './useTemplateEditorActions';
import { useTemplateUndoHistory } from './useTemplateUndoHistory';

const INSPECTOR_OPEN_KEY = 'subdeck:inspector-open';

function readInitialInspectorOpen(): boolean {
  try {
    const raw =
      typeof window !== 'undefined' ? window.localStorage.getItem(INSPECTOR_OPEN_KEY) : null;
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function useTemplatesWorkbench(initialTemplateId?: string | null) {
  const [selectedId, setSelectedId] = useState<string | null>(initialTemplateId ?? null);
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('strategy');
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(readInitialInspectorOpen);

  useEffect(() => {
    if (initialTemplateId) setSelectedId(initialTemplateId);
  }, [initialTemplateId]);

  const toggleInspector = () => {
    setInspectorOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(INSPECTOR_OPEN_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const [draftName, setDraftName] = useState('');
  const [draftDesc, setDraftDesc] = useState('');
  const [revision, setRevision] = useState<number>(1);
  const [irYamlDraft, setIrYamlDraft] = useState('');
  const [irYamlError, setIrYamlError] = useState<string | null>(null);
  const lastYamlDrivenIrRef = useRef<TemplateIRv1 | null>(null);
  const [validateResult, setValidateResult] = useState<{
    valid: boolean;
    diagnostics: Diagnostic[];
  } | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [forkPromptOpen, setForkPromptOpen] = useState(false);
  const [pendingForkIr, setPendingForkIr] = useState<TemplateIRv1 | null>(null);
  const [importContent, setImportContent] = useState('');
  const [importFormat, setImportFormat] = useState<'auto' | 'json' | 'yaml'>('auto');
  const [importName, setImportName] = useState('');

  const listQuery = useQuery({ queryKey: queryKeys.templates.all(), queryFn: api.listTemplates });
  const templates = listQuery.data ?? [];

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
      lastYamlDrivenIrRef.current = detailQuery.data.ir;
      setDraftName(detailQuery.data.name);
      setDraftDesc(detailQuery.data.description);
      resetDraftIr(detailQuery.data.ir);
      setIrYamlDraft(yaml.stringify(detailQuery.data.ir, { lineWidth: 0 }));
      setRevision(detailQuery.data.revision);
      setValidateResult(null);
      setIrYamlError(null);
      setSelectedGroupId(detailQuery.data.ir.groups[0]?.id ?? null);
    }
  }, [detailQuery.data, resetDraftIr]);

  const setDraftIrFromYaml = useCallback(
    (nextIr: TemplateIRv1) => {
      lastYamlDrivenIrRef.current = nextIr;
      setDraftIr(nextIr);
    },
    [setDraftIr],
  );

  useEffect(() => {
    if (activeTab === 'yaml' && draftIr && draftIr !== lastYamlDrivenIrRef.current) {
      lastYamlDrivenIrRef.current = draftIr;
      setIrYamlDraft(yaml.stringify(draftIr, { lineWidth: 0 }));
      setIrYamlError(null);
    }
  }, [activeTab, draftIr]);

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

  const handleSelectWorkbenchTab = (tab: WorkbenchTab) => {
    if (tab === 'yaml' && activeTab !== 'yaml' && draftIr) {
      setIrYamlDraft(yaml.stringify(draftIr, { lineWidth: 0 }));
      setIrYamlError(null);
    }
    setActiveTab(tab);
  };

  return {
    selectedId,
    setSelectedId,
    activeTab,
    setActiveTab,
    selectedGroupId,
    setSelectedGroupId,
    libraryOpen,
    setLibraryOpen,
    inspectorOpen,
    toggleInspector,
    draftName,
    setDraftName,
    draftDesc,
    setDraftDesc,
    revision,
    irYamlDraft,
    setIrYamlDraft,
    irYamlError,
    setIrYamlError,
    validateResult,
    importOpen,
    setImportOpen,
    forkPromptOpen,
    setForkPromptOpen,
    pendingForkIr,
    setPendingForkIr,
    importContent,
    setImportContent,
    importFormat,
    setImportFormat,
    importName,
    setImportName,
    currentMeta,
    isReadOnly,
    draftIr,
    dirty,
    setDirty,
    canUndo,
    canRedo,
    setDraftIr,
    setDraftIrFromYaml,
    undo,
    redo,
    actions,
    builtinTemplates,
    userTemplates,
    handleSelectWorkbenchTab,
  };
}
