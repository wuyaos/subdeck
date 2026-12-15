import { Code, Copy, Download, GitBranch } from 'lucide-react';
import { useState } from 'react';
import { DiagnosticPanel } from '@/components/DiagnosticPanel';
import { TopologyGraphView } from '@/components/topology';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { copyToClipboard, downloadTextFile, TARGET_FORMAT_META } from '@/lib/format';
import { PreviewControlsBar } from './PreviewControlsBar';
import { usePreviewQuery } from './usePreviewQuery';

export function PreviewPage({ initialProfileId }: { initialProfileId?: string | null }) {
  const toast = useToast();
  const [outputTab, setOutputTab] = useState<'code' | 'topology'>('code');

  const {
    mode,
    setMode,
    selectedProfileId,
    setSelectedProfileId,
    selectedTemplateId,
    setSelectedTemplateId,
    selectedSourceIds,
    setSelectedSourceIds,
    includeAllManualNodes,
    setIncludeAllManualNodes,
    target,
    setTarget,
    ipv6Override,
    setIpv6Override,
    thresholdOverride,
    setThresholdOverride,
    groupEmojiOverride,
    setGroupEmojiOverride,
    profiles,
    templates,
    sources,
    previewMutation,
    previewResult,
  } = usePreviewQuery({ initialProfileId });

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
      <PreviewControlsBar
        mode={mode}
        selectedProfileId={selectedProfileId}
        setSelectedProfileId={setSelectedProfileId}
        selectedTemplateId={selectedTemplateId}
        setSelectedTemplateId={setSelectedTemplateId}
        selectedSourceIds={selectedSourceIds}
        setSelectedSourceIds={setSelectedSourceIds}
        includeAllManualNodes={includeAllManualNodes}
        setIncludeAllManualNodes={setIncludeAllManualNodes}
        target={target}
        setTarget={setTarget}
        ipv6Override={ipv6Override}
        setIpv6Override={setIpv6Override}
        thresholdOverride={thresholdOverride}
        setThresholdOverride={setThresholdOverride}
        groupEmojiOverride={groupEmojiOverride}
        setGroupEmojiOverride={setGroupEmojiOverride}
        profiles={profiles}
        templates={templates}
        sources={sources}
        isPending={previewMutation.isPending}
        onPreview={() => previewMutation.mutate()}
      />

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
