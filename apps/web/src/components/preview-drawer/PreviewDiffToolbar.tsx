import type {
  PreviewTemplateResponse,
  ProfileSummaryDto,
  SourceSummaryDto,
  TargetFormat,
  TemplateIRv1,
} from '@subdeck/shared';
import { Code, Copy, Download, GitBranch, Loader2 } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { copyToClipboard, downloadTextFile, TARGET_FORMAT_META } from '@/lib/format';
import { Badge, Button, Input, Select } from '../ui/Primitives';
import { useToast } from '../ui/Toast';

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

export function PreviewControlsBar({
  state,
  target,
  setTarget,
  sources,
  selectedSourceIds,
  setSelectedSourceIds,
  includeAllManualNodes,
  setIncludeAllManualNodes,
  ipv6Override,
  setIpv6Override,
  thresholdOverride,
  setThresholdOverride,
  groupEmojiOverride,
  setGroupEmojiOverride,
  activeProfile,
}: {
  state:
    | { open: true; mode: 'profile'; profileId: string }
    | { open: true; mode: 'template'; templateId: string; ir?: TemplateIRv1; title?: string };
  target: TargetFormat;
  setTarget: (fmt: TargetFormat) => void;
  sources: SourceSummaryDto[];
  selectedSourceIds: string[];
  setSelectedSourceIds: Dispatch<SetStateAction<string[]>>;
  includeAllManualNodes: boolean;
  setIncludeAllManualNodes: (next: boolean) => void;
  ipv6Override: '' | 'true' | 'false';
  setIpv6Override: (next: '' | 'true' | 'false') => void;
  thresholdOverride: string;
  setThresholdOverride: (next: string) => void;
  groupEmojiOverride: '' | 'true' | 'false';
  setGroupEmojiOverride: (next: '' | 'true' | 'false') => void;
  activeProfile: ProfileSummaryDto | null;
}) {
  return (
    <div className="space-y-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/50">
      {/* 7 Target format pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs font-medium text-slate-500 dark:text-slate-400">
          目标客户端:
        </span>
        {TARGETS.map((fmt) => {
          const active = target === fmt;
          return (
            <button
              key={fmt}
              type="button"
              onClick={() => setTarget(fmt)}
              className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                active
                  ? 'border-indigo-600 bg-indigo-600 text-white shadow-2xs dark:border-indigo-500 dark:bg-indigo-500'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:text-slate-100'
              }`}
            >
              {TARGET_FORMAT_META[fmt].shortLabel}
            </button>
          );
        })}
      </div>

      {/* Template mode: source picker & query overrides */}
      {state.mode === 'template' && (
        <div className="space-y-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-slate-600 dark:text-slate-300">测试订阅源:</span>
            {sources.length === 0 ? (
              <span className="text-slate-400 dark:text-slate-500">暂无订阅源</span>
            ) : (
              sources.map((s) => {
                const checked = selectedSourceIds.includes(s.id);
                return (
                  <label
                    key={s.id}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors ${
                      checked
                        ? 'border-indigo-200 bg-indigo-50/70 text-indigo-700 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedSourceIds((prev) =>
                          e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id),
                        )
                      }
                      className="rounded border-slate-300 text-indigo-600 dark:border-slate-600"
                    />
                    <span>{s.name}</span>
                  </label>
                );
              })
            )}
            <label className="inline-flex cursor-pointer items-center gap-1.5 border-l border-slate-200 pl-2.5 text-slate-700 dark:border-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={includeAllManualNodes}
                onChange={(e) => setIncludeAllManualNodes(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 dark:border-slate-600"
              />
              <span>包含自建节点</span>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Select
              value={ipv6Override}
              onChange={(e) => setIpv6Override(e.target.value as '' | 'true' | 'false')}
              className="h-8 text-xs"
            >
              <option value="">IPv6 覆写: 跟随模板</option>
              <option value="true">IPv6 覆写: 强制开启</option>
              <option value="false">IPv6 覆写: 强制关闭</option>
            </Select>
            <Select
              value={groupEmojiOverride}
              onChange={(e) => setGroupEmojiOverride(e.target.value as '' | 'true' | 'false')}
              className="h-8 text-xs"
            >
              <option value="">组名 Emoji: 跟随模板</option>
              <option value="true">组名 Emoji: 开启</option>
              <option value="false">组名 Emoji: 关闭</option>
            </Select>
            <Input
              type="number"
              min={0}
              value={thresholdOverride}
              onChange={(e) => setThresholdOverride(e.target.value)}
              placeholder="弱地区折叠阈值 (留空跟随模板)"
              className="h-8 text-xs"
            />
          </div>
        </div>
      )}

      {/* Profile mode metadata strip */}
      {state.mode === 'profile' && activeProfile && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <Badge tone={activeProfile.enabled ? 'emerald' : 'neutral'}>
            {activeProfile.enabled ? '已启用' : '已停用'}
          </Badge>
          <span>
            默认目标:{' '}
            <strong className="font-mono">
              {activeProfile.defaultTarget === 'auto'
                ? '自动 UA 识别'
                : TARGET_FORMAT_META[activeProfile.defaultTarget].shortLabel}
            </strong>
          </span>
          {activeProfile.queryOverrides.ipv6 !== undefined && (
            <Badge tone="sky">IPv6: {activeProfile.queryOverrides.ipv6 ? '开' : '关'}</Badge>
          )}
          {activeProfile.queryOverrides.threshold !== undefined && (
            <Badge tone="sky">折叠阈值: {activeProfile.queryOverrides.threshold}</Badge>
          )}
          {activeProfile.queryOverrides.groupEmoji !== undefined && (
            <Badge tone="sky">
              组名 Emoji: {activeProfile.queryOverrides.groupEmoji ? '开' : '关'}
            </Badge>
          )}
        </div>
      )}
    </div>
  );
}

export function PreviewDiffToolbar({
  outputTab,
  setOutputTab,
  previewResult,
  loading,
}: {
  outputTab: 'code' | 'topology';
  setOutputTab: (tab: 'code' | 'topology') => void;
  previewResult: PreviewTemplateResponse;
  loading: boolean;
}) {
  const toast = useToast();

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setOutputTab('code')}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
            outputTab === 'code'
              ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <Code className="h-3.5 w-3.5" />
          配置源码 ({TARGET_FORMAT_META[previewResult.target].shortLabel})
        </button>
        <button
          type="button"
          onClick={() => setOutputTab('topology')}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
            outputTab === 'topology'
              ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <GitBranch className="h-3.5 w-3.5" />
          策略拓扑图
        </button>
        <Badge tone="neutral">{previewResult.contentType}</Badge>
        {loading && (
          <span className="inline-flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400">
            <Loader2 className="h-3 w-3 animate-spin" /> 更新中
          </span>
        )}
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
            <Copy className="h-3 w-3" /> 复制
          </Button>
          <Button
            size="xs"
            variant="outline"
            onClick={() => {
              const ext = TARGET_FORMAT_META[previewResult.target].ext;
              downloadTextFile(`subdeck-${previewResult.target}.${ext}`, previewResult.content);
            }}
          >
            <Download className="h-3 w-3" /> 下载
          </Button>
        </div>
      )}
    </div>
  );
}
