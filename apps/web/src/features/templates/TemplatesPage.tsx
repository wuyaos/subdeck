import {
  type Diagnostic,
  type TemplateIRv1,
  TemplateIRv1Schema,
  type TemplateSummaryDto,
} from '@subdeck/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Eye,
  Filter,
  Layers,
  LayoutGrid,
  Lock,
  Redo2,
  Save,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import yaml from 'yaml';
import { ApiError, api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { DiagnosticPanel } from '@/components/DiagnosticPanel';
import { LazyYamlEditor } from '@/components/ui/LazyYamlEditor';
import {
  Badge,
  Button,
  Card,
  FieldLabel,
  Input,
  Modal,
  Select,
  Textarea,
} from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { downloadTextFile } from '@/lib/format';
import { DnsTab } from './DnsTab';
import { OverridesTab } from './OverridesTab';
import { NodePipelineTab } from './pipeline-sandbox';
import { useUndoableTemplate } from './routing/useUndoableTemplate';
import { StrategyRoutingTab } from './StrategyRoutingTab';

type EditorTab = 'pipeline' | 'strategy' | 'dns' | 'overrides';

const PRESET_BADGE_MAP: Record<string, { label: string; desc: string }> = {
  'openclash-general': { label: 'OpenClash 通用版', desc: '28 策略组 / 42 规则集 / 全场景' },
  'openclash-router': { label: 'OpenClash 路由器版', desc: '27 策略组 / 适合旁路由/软路由' },
  'openclash-app-proxy': { label: 'OpenClash 应用代理版', desc: '27 策略组 / 侧重应用级精准分流' },
  'openclash-multiport': {
    label: 'OpenClash 通用三端口版',
    desc: '7890 通用主规则 / 17890 独立分流 / 27890 纯代理',
  },
  'openclash-router-multiport': {
    label: 'OpenClash 路由器三端口版',
    desc: '7890 路由器去广告 / 17890 独立分流 / 27890 纯代理',
  },
  'youko-standard': { label: 'Youko 清爽分流版', desc: '10 策略组 / Emby/AI/TG 精简高效' },
  blank: { label: '空白起步', desc: '1 个主策略组 / 从零自由编排' },
};

export function TemplatesPage({
  initialTemplateId,
  onOpenPreview,
}: {
  initialTemplateId?: string | null;
  onOpenPreview?: (payload: { templateId: string; ir?: TemplateIRv1; title?: string }) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();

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
  } = useUndoableTemplate({
    readOnly: isReadOnly,
    onAttemptEditReadOnly: (attemptedIr) => {
      setPendingForkIr(attemptedIr);
      setForkPromptOpen(true);
    },
    onSaveShortcut: () => {
      if (dirty && !saveMutation.isPending) saveMutation.mutate();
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
      return api.previewTemplate(selectedId, {
        target: 'mihomo-js',
        sourceIds: [],
        includeAllManualNodes: false,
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

  const builtinTemplates = useMemo(() => templates.filter((t) => t.isBuiltin), [templates]);
  const userTemplates = useMemo(() => templates.filter((t) => !t.isBuiltin), [templates]);

  const editorTabs: Array<{
    id: EditorTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'pipeline', label: '1. 节点清洗', icon: Filter },
    { id: 'strategy', label: '2. 策略与分流', icon: Layers },
    { id: 'dns', label: '3. DNS 与防泄漏', icon: Shield },
    { id: 'overrides', label: '4. 客户端与高级覆写', icon: Sliders },
  ];

  const handleIrChange = (next: TemplateIRv1) => {
    setDraftIr(next);
  };

  return (
    <div className="space-y-6">
      {/* Page Header & Quick-Start Preset Cards */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            策略模板工坊
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            零正则可视化编排节点清洗、策略组、链式代理、分流规则与防泄漏 DNS
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
            <Upload className="h-3.5 w-3.5" /> 导入模板 (JSON/YAML)
          </Button>
          {selectedId && (
            <>
              <Button variant="outline" size="sm" onClick={() => handleExport('yaml')}>
                <Download className="h-3.5 w-3.5" /> 导出 YAML
              </Button>
              <Button variant="outline" size="sm" onClick={() => handleExport('json')}>
                <Download className="h-3.5 w-3.5" /> 导出 JSON
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Quick-Start Builtin Presets Strip */}
      <div className="space-y-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
          <span>内置精品预设 (点击查看，或一键克隆为自己的模板)</span>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {builtinTemplates.map((tpl: TemplateSummaryDto) => {
            const presetInfo = tpl.presetKey ? PRESET_BADGE_MAP[tpl.presetKey] : undefined;
            const selected = selectedId === tpl.id;
            return (
              <div
                key={tpl.id}
                onClick={() => setSelectedId(tpl.id)}
                className={`flex h-full cursor-pointer flex-col justify-between rounded-2xl border p-3.5 transition-all ${
                  selected
                    ? 'border-indigo-500 bg-indigo-50/60 ring-2 ring-indigo-500/20 shadow-xs dark:border-indigo-500 dark:bg-indigo-950/40 dark:ring-indigo-500/30'
                    : 'border-slate-200/90 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className="truncate text-xs font-bold text-slate-900 dark:text-slate-100"
                      title={presetInfo?.label ?? tpl.name}
                    >
                      {presetInfo?.label ?? tpl.name}
                    </span>
                    <Badge tone="neutral">内置</Badge>
                  </div>
                  <p className="mt-1.5 min-h-[2.25rem] text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                    {presetInfo?.desc ?? `${tpl.groupCount} 策略组 / ${tpl.ruleSetCount} 规则集`}
                  </p>
                </div>
                <div className="mt-3 flex justify-end">
                  <Button
                    size="xs"
                    variant="outline"
                    loading={cloneMutation.isPending && cloneMutation.variables?.id === tpl.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      cloneMutation.mutate({
                        id: tpl.id,
                        name: `${presetInfo?.label ?? tpl.name} (我的副本)`,
                      });
                    }}
                  >
                    <Copy className="h-3 w-3" /> 克隆并编辑
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* User Templates Selector Bar */}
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
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (irEditorMode === 'visual' && draftIr) {
                      setIrYamlDraft(yaml.stringify(draftIr, { lineWidth: 0 }));
                      setIrYamlError(null);
                      setIrEditorMode('yaml');
                    } else {
                      setIrEditorMode('visual');
                    }
                  }}
                >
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

      {/* Read-only banner for Built-in Presets */}
      {isReadOnly && currentMeta && (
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
      )}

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

      {/* 6-Tab Visual Editor or Full TemplateIR YAML Editor */}
      {draftIr && irEditorMode === 'yaml' && (
        <Card className="space-y-3 p-4">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              TemplateIR v1 YAML 源码编辑器（实时 Schema 校验）
            </div>
            {irYamlError ? (
              <Badge tone="rose">校验未通过</Badge>
            ) : (
              <Badge tone="emerald">Schema 有效</Badge>
            )}
          </div>
          <LazyYamlEditor
            value={irYamlDraft}
            readOnly={isReadOnly}
            minHeight="480px"
            onChange={(val) => {
              setIrYamlDraft(val);
              try {
                const raw = yaml.parse(val);
                const parsed = TemplateIRv1Schema.safeParse(raw);
                if (!parsed.success) {
                  setIrYamlError(
                    parsed.error.issues
                      .slice(0, 3)
                      .map((i) => `${i.path.join('.') || 'ir'}: ${i.message}`)
                      .join('；'),
                  );
                } else {
                  setIrYamlError(null);
                  setDraftIr(parsed.data);
                }
              } catch (err) {
                setIrYamlError(err instanceof Error ? err.message : 'YAML 解析错误');
              }
            }}
          />
          {irYamlError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
              {irYamlError}
            </div>
          )}
        </Card>
      )}

      {draftIr && irEditorMode === 'visual' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5 dark:border-slate-800 dark:bg-slate-900">
            {editorTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {activeTab === 'pipeline' && (
            <NodePipelineTab ir={draftIr} readOnly={false} onChange={handleIrChange} />
          )}
          {activeTab === 'strategy' && (
            <StrategyRoutingTab
              templateId={selectedId}
              ir={draftIr}
              readOnly={false}
              selectedGroupId={selectedGroupId}
              onSelectGroupId={setSelectedGroupId}
              onChange={handleIrChange}
            />
          )}
          {activeTab === 'dns' && (
            <DnsTab ir={draftIr} readOnly={false} onChange={handleIrChange} />
          )}
          {activeTab === 'overrides' && (
            <OverridesTab ir={draftIr} readOnly={false} onChange={handleIrChange} />
          )}
        </div>
      )}

      {/* Fork-on-Edit Modal for Read-Only Builtin Presets */}
      <Modal
        open={forkPromptOpen}
        onClose={() => {
          setForkPromptOpen(false);
          setPendingForkIr(null);
        }}
        title="内置预设写时克隆 (Fork-on-Edit)"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            内置预设 <span className="font-semibold">{currentMeta?.name}</span>{' '}
            不可直接覆盖，是否立即克隆为新模板并应用刚才的修改？
          </p>
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setForkPromptOpen(false);
                setPendingForkIr(null);
              }}
            >
              取消
            </Button>
            <Button
              size="sm"
              loading={forkCreateMutation.isPending || cloneMutation.isPending}
              onClick={() => {
                if (!currentMeta) return;
                if (pendingForkIr) {
                  forkCreateMutation.mutate({
                    name: `${currentMeta.name} (自定义)`,
                    description: currentMeta.description,
                    ir: pendingForkIr,
                  });
                } else {
                  cloneMutation.mutate(
                    { id: currentMeta.id, name: `${currentMeta.name} (自定义)` },
                    { onSuccess: () => setForkPromptOpen(false) },
                  );
                }
              }}
            >
              立即克隆并应用修改
            </Button>
          </div>
        </div>
      </Modal>
      {/* Import Template Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="导入模板 (JSON / YAML)"
        subtitle="支持 SubDeck 导出的脱敏 TemplateIRv1 文件，自动校验并剥离敏感字段"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldLabel label="模板名称覆盖 (可选)">
              <Input
                value={importName}
                onChange={(e) => setImportName(e.target.value)}
                placeholder="留空则使用模板内名称"
              />
            </FieldLabel>
            <FieldLabel label="格式">
              <Select
                value={importFormat}
                onChange={(e) => setImportFormat(e.target.value as 'auto' | 'json' | 'yaml')}
              >
                <option value="auto">自动识别 (JSON / YAML)</option>
                <option value="yaml">YAML</option>
                <option value="json">JSON</option>
              </Select>
            </FieldLabel>
          </div>

          <FieldLabel label="上传文件或粘贴模板文本">
            <input
              type="file"
              accept=".json,.yaml,.yml"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) {
                  setImportContent(await file.text());
                }
              }}
              className="mb-2 block text-xs text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-200 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100 dark:text-slate-400 dark:file:border-slate-700 dark:file:bg-slate-800 dark:file:text-slate-200 dark:hover:file:bg-slate-700"
            />
            <Textarea
              rows={10}
              value={importContent}
              onChange={(e) => setImportContent(e.target.value)}
              placeholder="在此粘贴 TemplateIRv1 JSON 或 YAML 内容..."
              className="font-mono text-xs"
            />
          </FieldLabel>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <Button variant="outline" onClick={() => setImportOpen(false)}>
              取消
            </Button>
            <Button
              loading={importMutation.isPending}
              disabled={!importContent.trim()}
              onClick={() => importMutation.mutate()}
            >
              导入模板
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
