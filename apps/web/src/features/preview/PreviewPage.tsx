import type { PreviewTemplateResponse, TargetFormat } from '@subdeck/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Code, Copy, Download, GitBranch, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { DiagnosticPanel } from '@/components/DiagnosticPanel';
import { TopologyGraphView } from '@/components/TopologyGraph';
import { Badge, Button, Card, FieldLabel, Input, Select } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { copyToClipboard, downloadTextFile, TARGET_FORMAT_META } from '@/lib/format';

const TARGETS: TargetFormat[] = [
  'mihomo',
  'mihomo-js',
  'singbox',
  'base64',
  'surge',
  'loon',
  'shadowrocket',
  'quanx',
];

export function PreviewPage({ initialProfileId }: { initialProfileId?: string | null }) {
  const toast = useToast();

  const [mode, setMode] = useState<'profile' | 'custom'>(initialProfileId ? 'profile' : 'custom');
  const [selectedProfileId, setSelectedProfileId] = useState<string>(initialProfileId ?? '');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [includeAllManualNodes, setIncludeAllManualNodes] = useState(true);
  const [target, setTarget] = useState<TargetFormat>('mihomo');
  const [ipv6Override, setIpv6Override] = useState<'' | 'true' | 'false'>('');
  const [thresholdOverride, setThresholdOverride] = useState('');
  const [groupEmojiOverride, setGroupEmojiOverride] = useState<'' | 'true' | 'false'>('');

  const [outputTab, setOutputTab] = useState<'code' | 'topology'>('code');
  const [previewResult, setPreviewResult] = useState<PreviewTemplateResponse | null>(null);

  const profilesQuery = useQuery({ queryKey: queryKeys.profiles.all(), queryFn: api.listProfiles });
  const templatesQuery = useQuery({
    queryKey: queryKeys.templates.all(),
    queryFn: api.listTemplates,
  });
  const sourcesQuery = useQuery({ queryKey: queryKeys.sources.all(), queryFn: api.listSources });

  const profiles = profilesQuery.data ?? [];
  const templates = templatesQuery.data ?? [];
  const sources = sourcesQuery.data ?? [];

  useEffect(() => {
    if (initialProfileId) {
      setMode('profile');
      setSelectedProfileId(initialProfileId);
    }
  }, [initialProfileId]);

  useEffect(() => {
    if (!selectedTemplateId && templates.length > 0) {
      const firstUser = templates.find((t) => !t.isBuiltin);
      setSelectedTemplateId((firstUser ?? templates[0]!).id);
    }
  }, [selectedTemplateId, templates]);

  useEffect(() => {
    if (selectedSourceIds.length === 0 && sources.length > 0) {
      setSelectedSourceIds(sources.filter((s) => s.enabled).map((s) => s.id));
    }
  }, [sources, selectedSourceIds.length]);

  useEffect(() => {
    if (!selectedProfileId && profiles.length > 0) {
      setSelectedProfileId(profiles[0]!.id);
    }
  }, [selectedProfileId, profiles]);

  const previewMutation = useMutation({
    mutationFn: async () => {
      let tplId = selectedTemplateId;
      let sourceIds = selectedSourceIds;
      let includeManual = includeAllManualNodes;
      let manualNodeIds: string[] = [];
      const queryOverrides: Record<string, unknown> = {};

      if (mode === 'profile') {
        const prof = profiles.find((p) => p.id === selectedProfileId);
        if (!prof) throw new Error('请选择一个分发配置');
        tplId = prof.templateId;
        sourceIds = prof.sourceIds;
        includeManual = prof.includeAllManualNodes;
        manualNodeIds = prof.manualNodeIds;
        Object.assign(queryOverrides, prof.queryOverrides);
      }

      if (!tplId) throw new Error('请选择一个策略模板');
      if (ipv6Override !== '') queryOverrides.ipv6 = ipv6Override === 'true';
      if (thresholdOverride !== '')
        queryOverrides.threshold = Math.max(0, Number(thresholdOverride) || 0);
      if (groupEmojiOverride !== '') queryOverrides.groupEmoji = groupEmojiOverride === 'true';

      return api.previewTemplate(tplId, {
        sourceIds,
        includeAllManualNodes: includeManual,
        manualNodeIds,
        target,
        queryOverrides,
      });
    },
    onSuccess: (res) => {
      setPreviewResult(res);
      toast.success('编译预览完成', `生成 ${res.stats.survivingNodeCount} 个存活节点`);
    },
    onError: (err) => toast.error('编译预览失败', err instanceof Error ? err.message : undefined),
  });

  const stats = previewResult?.stats;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">实时编译预览与诊断</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            在桌面与移动端上即时验证节点清洗、策略折叠、链式克隆及目标客户端输出
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs">
          <button
            type="button"
            onClick={() => setMode('custom')}
            className={`cursor-pointer rounded-lg px-3 py-1.5 font-medium ${
              mode === 'custom' ? 'bg-indigo-600 text-white' : 'text-slate-600'
            }`}
          >
            自由选择模板与源
          </button>
          <button
            type="button"
            onClick={() => setMode('profile')}
            className={`cursor-pointer rounded-lg px-3 py-1.5 font-medium ${
              mode === 'profile' ? 'bg-indigo-600 text-white' : 'text-slate-600'
            }`}
          >
            按分发配置预览
          </button>
        </div>
      </div>

      {/* Controls Card */}
      <Card className="space-y-4 p-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          {mode === 'profile' ? (
            <FieldLabel label="分发配置 (Profile)">
              <Select
                value={selectedProfileId}
                onChange={(e) => setSelectedProfileId(e.target.value)}
              >
                {profiles.length === 0 ? (
                  <option value="">暂无分发配置</option>
                ) : (
                  profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))
                )}
              </Select>
            </FieldLabel>
          ) : (
            <FieldLabel label="策略模板">
              <Select
                value={selectedTemplateId}
                onChange={(e) => setSelectedTemplateId(e.target.value)}
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.isBuiltin ? `[内置] ${t.name}` : t.name}
                  </option>
                ))}
              </Select>
            </FieldLabel>
          )}

          <FieldLabel label="目标客户端">
            <Select value={target} onChange={(e) => setTarget(e.target.value as TargetFormat)}>
              {TARGETS.map((fmt) => (
                <option key={fmt} value={fmt}>
                  {TARGET_FORMAT_META[fmt].label}
                </option>
              ))}
            </Select>
          </FieldLabel>

          <FieldLabel label="参数覆盖 (可选)">
            <div className="flex gap-1.5">
              <Select
                value={ipv6Override}
                onChange={(e) => setIpv6Override(e.target.value as '' | 'true' | 'false')}
                className="text-xs"
              >
                <option value="">IPv6 默认</option>
                <option value="true">IPv6 开</option>
                <option value="false">IPv6 关</option>
              </Select>
              <Select
                value={groupEmojiOverride}
                onChange={(e) => setGroupEmojiOverride(e.target.value as '' | 'true' | 'false')}
                className="text-xs"
              >
                <option value="">Emoji 默认</option>
                <option value="true">Emoji 开</option>
                <option value="false">Emoji 关</option>
              </Select>
            </div>
          </FieldLabel>

          <FieldLabel label="弱地区阈值覆盖">
            <div className="flex gap-2">
              <Input
                type="number"
                min={0}
                value={thresholdOverride}
                onChange={(e) => setThresholdOverride(e.target.value)}
                placeholder="默认"
              />
              <Button
                loading={previewMutation.isPending}
                onClick={() => previewMutation.mutate()}
                className="shrink-0"
              >
                <Play className="h-3.5 w-3.5" /> 编译预览
              </Button>
            </div>
          </FieldLabel>
        </div>

        {mode === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-xs">
            <span className="font-medium text-slate-600">包含订阅源:</span>
            {sources.map((s) => {
              const checked = selectedSourceIds.includes(s.id);
              return (
                <label key={s.id} className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setSelectedSourceIds((prev) =>
                        e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id),
                      )
                    }
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  <span>{s.name}</span>
                </label>
              );
            })}
            <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 border-l border-slate-200 pl-3">
              <input
                type="checkbox"
                checked={includeAllManualNodes}
                onChange={(e) => setIncludeAllManualNodes(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              <span>包含自建节点</span>
            </label>
          </div>
        )}
      </Card>

      {/* Preview Output */}
      {previewResult && (
        <div className="space-y-4">
          {/* Stats Bar */}
          {stats && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
              <StatCard label="输入节点" value={stats.inputNodeCount} />
              <StatCard label="保留节点" value={stats.survivingNodeCount} tone="emerald" />
              <StatCard label="去重" value={stats.dedupedCount} />
              <StatCard label="过滤" value={stats.filteredOutCount} />
              <StatCard label="策略组" value={stats.emittedGroupCount} tone="indigo" />
              <StatCard label="链式虚拟节点" value={stats.chainedVirtualNodeCount} tone="violet" />
              <StatCard
                label="规则集 / 自定义"
                value={`${stats.ruleSetCount} / ${stats.customRuleCount}`}
              />
            </div>
          )}

          {/* Diagnostics */}
          <DiagnosticPanel
            diagnostics={previewResult.diagnostics}
            emptyLabel="本次编译完全干净，无任何告警、降级或报错。"
          />

          {/* Output Tabs */}
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOutputTab('code')}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                    outputTab === 'code'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Code className="h-3.5 w-3.5" /> 编译配置文件 (
                  {TARGET_FORMAT_META[previewResult.target].shortLabel})
                </button>
                <button
                  type="button"
                  onClick={() => setOutputTab('topology')}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                    outputTab === 'topology'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <GitBranch className="h-3.5 w-3.5" /> 编译后拓扑图
                </button>
                <Badge tone="neutral">{previewResult.contentType}</Badge>
              </div>

              {outputTab === 'code' && (
                <div className="flex items-center gap-2">
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={async () => {
                      if (await copyToClipboard(previewResult.content)) {
                        toast.success('已复制完整配置内容');
                      }
                    }}
                  >
                    <Copy className="h-3 w-3" /> 复制全文
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      const ext = TARGET_FORMAT_META[previewResult.target].ext;
                      downloadTextFile(
                        `subdeck-${previewResult.target}.${ext}`,
                        previewResult.content,
                      );
                    }}
                  >
                    <Download className="h-3 w-3" /> 下载文件
                  </Button>
                </div>
              )}
            </div>

            {outputTab === 'code' ? (
              <pre className="max-h-[620px] overflow-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
                {previewResult.content}
              </pre>
            ) : (
              <div className="p-4">
                <TopologyGraphView graph={previewResult.topology} />
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  tone = 'slate',
}: {
  label: string;
  value: number | string;
  tone?: 'slate' | 'emerald' | 'indigo' | 'violet';
}) {
  const color = {
    slate: 'text-slate-900',
    emerald: 'text-emerald-600',
    indigo: 'text-indigo-600',
    violet: 'text-violet-600',
  }[tone];

  return (
    <Card className="px-3.5 py-2.5">
      <p className="text-[11px] text-slate-500">{label}</p>
      <p className={`mt-0.5 text-lg font-bold tabular-nums ${color}`}>{value}</p>
    </Card>
  );
}
