import type {
  Diagnostic,
  SourceSummaryDto,
  TemplateIRv1,
  TemplateSummaryDto,
} from '@subdeck/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Dispatch, SetStateAction } from 'react';
import { ApiError, api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { useToast } from '@/components/ui/Toast';
import { downloadTextFile } from '@/lib/format';
import { resolveEffectiveSourceIds } from '../lib/resolve-preview-sources';

/**
 * TemplatesPage 的 8 个 mutation 与导出辅助函数：自 TemplatesPage.tsx 原样搬移。
 * mutationFn / onSuccess / onError 函数体逐字保持，仅闭合绑定改为显式入参。
 */
export function useTemplateEditorActions(params: {
  selectedId: string | null;
  draftIr: TemplateIRv1 | null;
  draftName: string;
  draftDesc: string;
  revision: number;
  currentMeta: TemplateSummaryDto | null;
  importContent: string;
  importFormat: 'auto' | 'json' | 'yaml';
  importName: string;
  setSelectedId: Dispatch<SetStateAction<string | null>>;
  setRevision: Dispatch<SetStateAction<number>>;
  setDirty: Dispatch<SetStateAction<boolean>>;
  setValidateResult: Dispatch<SetStateAction<{ valid: boolean; diagnostics: Diagnostic[] } | null>>;
  setPendingForkIr: Dispatch<SetStateAction<TemplateIRv1 | null>>;
  setForkPromptOpen: Dispatch<SetStateAction<boolean>>;
  setImportOpen: Dispatch<SetStateAction<boolean>>;
  setImportContent: Dispatch<SetStateAction<string>>;
  setImportName: Dispatch<SetStateAction<string>>;
}) {
  const {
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
  } = params;
  const qc = useQueryClient();
  const toast = useToast();

  const cloneMutation = useMutation({
    mutationFn: ({ id, name }: { id: string; name?: string }) => api.cloneTemplate(id, name),
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: queryKeys.templates.all() });
      setSelectedId(created.id);
      toast.success('已克隆为可编辑模板', created.name);
    },
    onError: (err) => toast.error('克隆失败', err instanceof Error ? err.message : undefined),
  });

  const forkCreateMutation = useMutation({
    mutationFn: ({
      name,
      description,
      ir,
    }: {
      name: string;
      description: string;
      ir: TemplateIRv1;
    }) => api.createTemplate({ name, description, ir }),
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: queryKeys.templates.all() });
      qc.setQueryData(['template', created.id], created);
      setPendingForkIr(null);
      setForkPromptOpen(false);
      setSelectedId(created.id);
      toast.success('已克隆为新模板并应用修改', created.name);
    },
    onError: (err) =>
      toast.error('克隆并应用修改失败', err instanceof Error ? err.message : undefined),
  });

  const exportJsMutation = useMutation({
    mutationFn: async () => {
      if (!selectedId || !draftIr) throw new Error('No template selected');
      const sources =
        qc.getQueryData<SourceSummaryDto[]>(queryKeys.sources.all()) ?? (await api.listSources());
      const sourceIds = resolveEffectiveSourceIds(sources, 'all');
      return api.previewTemplate(selectedId, {
        target: 'mihomo-js',
        sourceIds,
        includeAllManualNodes: true,
        manualNodeIds: [],
        queryOverrides: {},
        ir: draftIr,
      });
    },
    onSuccess: (res) => {
      const safeName = (draftName || currentMeta?.name || 'subdeck-override')
        .replace(/[\\/:*?"<>|\s]+/g, '-')
        .replace(/-+/g, '-');
      downloadTextFile(
        `${safeName}-override.js`,
        res.content,
        'application/javascript;charset=utf-8',
      );
      toast.success('已导出 Mihomo JS 覆写脚本');
    },
    onError: (err) => {
      toast.error('导出 JS 覆写失败', err instanceof ApiError ? err.message : String(err));
    },
  });

  const validateMutation = useMutation({
    mutationFn: (ir: TemplateIRv1) => api.validateTemplate({ ir }),
    onSuccess: (res) => {
      setValidateResult(res);
      if (res.valid) {
        toast.success('校验通过', `发现 ${res.diagnostics.length} 条提示/告警`);
      } else {
        toast.error('校验发现错误', '请查看下方诊断信息');
      }
    },
    onError: (err) => toast.error('校验请求失败', err instanceof Error ? err.message : undefined),
  });

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!selectedId || !draftIr) throw new Error('No draft');
      const nextIr: TemplateIRv1 = {
        ...draftIr,
        meta: {
          ...draftIr.meta,
          name: draftName.trim() || draftIr.meta.name,
          description: draftDesc,
        },
      };
      return api.updateTemplate(selectedId, {
        name: draftName.trim() || draftIr.meta.name,
        description: draftDesc,
        revision,
        ir: nextIr,
      });
    },
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: queryKeys.templates.all() });
      qc.setQueryData(['template', updated.id], updated);
      setRevision(updated.revision);
      setDirty(false);
      toast.success('模板已保存', `版本 v${updated.revision}`);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 409) {
        toast.error('保存冲突 (Revision Mismatch)', '模板已被其他会话修改，请刷新后重试');
      } else {
        toast.error('保存失败', err instanceof Error ? err.message : undefined);
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: api.deleteTemplate,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.templates.all() });
      setSelectedId(null);
      toast.success('模板已删除');
    },
    onError: (err) => {
      toast.error(
        '无法删除模板',
        err instanceof ApiError ? err.message : '可能仍有分发 Profile 正在引用此模板',
      );
    },
  });

  const importMutation = useMutation({
    mutationFn: () =>
      api.importTemplate({
        content: importContent,
        format: importFormat,
        nameOverride: importName.trim() || undefined,
      }),
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: queryKeys.templates.all() });
      setImportOpen(false);
      setImportContent('');
      setImportName('');
      setSelectedId(created.id);
      toast.success('模板导入成功', created.name);
    },
    onError: (err) => toast.error('导入模板失败', err instanceof Error ? err.message : undefined),
  });

  const handleExport = async (format: 'json' | 'yaml') => {
    if (!selectedId) return;
    try {
      const content = await api.exportTemplateText(selectedId, format);
      const safeName = (draftName || 'template').replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]/g, '_');
      downloadTextFile(`${safeName}.subdeck-template.${format}`, content);
      toast.success(`已导出脱敏 ${format.toUpperCase()} 模板`);
    } catch (err) {
      toast.error('导出失败', err instanceof Error ? err.message : undefined);
    }
  };

  return {
    cloneMutation,
    forkCreateMutation,
    exportJsMutation,
    validateMutation,
    saveMutation,
    deleteMutation,
    importMutation,
    handleExport,
  };
}

export type TemplateEditorActions = ReturnType<typeof useTemplateEditorActions>;
