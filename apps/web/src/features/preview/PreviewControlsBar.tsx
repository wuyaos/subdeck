import type {
  ProfileSummaryDto,
  SourceSummaryDto,
  TemplateSummaryDto,
  TargetFormat,
} from '@subdeck/shared';
import { Play } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { Button, Card, FieldLabel, Input, Select } from '@/components/ui/Primitives';
import { TARGET_FORMAT_META } from '@/lib/format';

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

/** 预览页控制栏 Card（模式切换由页头负责），JSX 与回调自 PreviewPage 原样抽离。 */
export function PreviewControlsBar({
  mode,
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
  isPending,
  onPreview,
}: {
  mode: 'profile' | 'custom';
  selectedProfileId: string;
  setSelectedProfileId: Dispatch<SetStateAction<string>>;
  selectedTemplateId: string;
  setSelectedTemplateId: Dispatch<SetStateAction<string>>;
  selectedSourceIds: string[];
  setSelectedSourceIds: Dispatch<SetStateAction<string[]>>;
  includeAllManualNodes: boolean;
  setIncludeAllManualNodes: Dispatch<SetStateAction<boolean>>;
  target: TargetFormat;
  setTarget: Dispatch<SetStateAction<TargetFormat>>;
  ipv6Override: '' | 'true' | 'false';
  setIpv6Override: Dispatch<SetStateAction<'' | 'true' | 'false'>>;
  thresholdOverride: string;
  setThresholdOverride: Dispatch<SetStateAction<string>>;
  groupEmojiOverride: '' | 'true' | 'false';
  setGroupEmojiOverride: Dispatch<SetStateAction<'' | 'true' | 'false'>>;
  profiles: ProfileSummaryDto[];
  templates: TemplateSummaryDto[];
  sources: SourceSummaryDto[];
  isPending: boolean;
  onPreview: () => void;
}) {
  return (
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
            <Button loading={isPending} onClick={onPreview} className="shrink-0">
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
  );
}
