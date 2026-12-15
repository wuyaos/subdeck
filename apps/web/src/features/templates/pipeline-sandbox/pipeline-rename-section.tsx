import type { NodePipeline } from '@subdeck/shared';
import { Card, FieldLabel, Select, Switch } from '@/components/ui/Primitives';
import { CustomBlocksPicker, DEFAULT_CUSTOM_BLOCKS } from './custom-blocks-picker';
import type { PipelineSectionProps } from './pipeline-filters-section';

type CleanBadgesCfg = NonNullable<NodePipeline['rename']['cleanBadges']>;

const DEFAULT_CLEAN_BADGES: CleanBadgesCfg = {
  sourceLayout: 'flag_first' as const,
  autoHideSingleSource: true,
  preserveManualName: true,
  showMultiplier: true,
  hideOneXMultiplier: true,
  extractLineTags: true,
  maxUnlockBadges: 4,
};

const PRESET_OPTIONS = [
  { id: 'clean_badges', label: '✨ 清爽标准风' },
  { id: 'classic', label: '🪄 原名精修风' },
  { id: 'custom', label: '🛠️ 自定义积木' },
] as const;

/** Section 2：节点去重与重命名美化（行为与原 NodePipelineTab 完全一致）。 */
export function RenameSection({ pipeline, readOnly, update }: PipelineSectionProps) {
  const renamePreset = pipeline.rename.preset ?? 'classic';
  const cleanBadges = pipeline.rename.cleanBadges ?? DEFAULT_CLEAN_BADGES;
  const patchCleanBadges = (patch: Partial<CleanBadgesCfg>) =>
    update((p) => ({
      ...p,
      rename: { ...p.rename, cleanBadges: { ...cleanBadges, ...patch } },
    }));

  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            节点去重与重命名美化
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            默认遵守名称稳定性契约（按来源+地区稳定槽位编号，浮动延迟不入名）
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
          {PRESET_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={readOnly}
              onClick={() =>
                update((p) => ({
                  ...p,
                  rename: {
                    ...p.rename,
                    preset: opt.id,
                    cleanBadges: {
                      ...(p.rename.cleanBadges ?? cleanBadges),
                      ...(opt.id === 'custom' && !p.rename.cleanBadges?.customBlocks?.length
                        ? { customBlocks: [...DEFAULT_CUSTOM_BLOCKS] }
                        : {}),
                    },
                  },
                }))
              }
              className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                renamePreset === opt.id
                  ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400'
                  : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {(renamePreset === 'clean_badges' || renamePreset === 'custom') && (
        <div className="mb-4 grid grid-cols-1 gap-3 rounded-xl border border-indigo-200/70 bg-indigo-50/40 p-3.5 md:grid-cols-3 dark:border-indigo-800/50 dark:bg-indigo-950/20">
          <FieldLabel label="多订阅来源排版">
            <Select
              disabled={readOnly}
              value={cleanBadges.sourceLayout}
              onChange={(e) =>
                patchCleanBadges({ sourceLayout: e.target.value as CleanBadgesCfg['sourceLayout'] })
              }
            >
              <option value="flag_first">国旗左对齐 · 🇯🇵 花云·日本 01 (推荐)</option>
              <option value="prefix_bracket">方括号前置 · [花云] 🇯🇵 日本 01</option>
              <option value="suffix">来源后缀 · 🇯🇵 日本 01 · 花云</option>
              <option value="hidden">不显示来源名</option>
            </Select>
          </FieldLabel>
          <div className="space-y-2 pt-1">
            <Switch
              checked={cleanBadges.autoHideSingleSource}
              disabled={readOnly}
              onChange={(v) => patchCleanBadges({ autoHideSingleSource: v })}
              label="单订阅自动隐藏来源名"
            />
            <Switch
              checked={cleanBadges.preserveManualName}
              disabled={readOnly}
              onChange={(v) => patchCleanBadges({ preserveManualName: v })}
              label="自建节点保留手写原名"
            />
          </div>
          <div className="space-y-2 pt-1">
            <Switch
              checked={cleanBadges.hideOneXMultiplier}
              disabled={readOnly}
              onChange={(v) => patchCleanBadges({ hideOneXMultiplier: v })}
              label="隐藏 1x 标准倍率"
            />
            <Switch
              checked={cleanBadges.extractLineTags}
              disabled={readOnly}
              onChange={(v) => patchCleanBadges({ extractLineTags: v })}
              label="提取 IEPL / 家宽 / 原生 标签"
            />
          </div>
        </div>
      )}

      {renamePreset === 'custom' && (
        <CustomBlocksPicker
          blocks={cleanBadges.customBlocks ?? DEFAULT_CUSTOM_BLOCKS}
          disabled={readOnly}
          onChange={(customBlocks) => patchCleanBadges({ customBlocks })}
        />
      )}

      <div
        className={`grid grid-cols-1 gap-4 ${renamePreset === 'classic' ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}
      >
        <div className="space-y-2.5 rounded-xl border border-slate-200 p-3.5 dark:border-slate-700">
          <Switch
            checked={pipeline.dedup.enabled}
            disabled={readOnly}
            onChange={(v) => update((p) => ({ ...p, dedup: { ...p.dedup, enabled: v } }))}
            label="启用节点自动去重"
          />
          {pipeline.dedup.enabled && (
            <>
              <FieldLabel label="去重判断维度">
                <Select
                  disabled={readOnly}
                  value={pipeline.dedup.strategy}
                  onChange={(e) =>
                    update((p) => ({
                      ...p,
                      dedup: {
                        ...p.dedup,
                        strategy: e.target.value as NodePipeline['dedup']['strategy'],
                      },
                    }))
                  }
                >
                  <option value="server_port_type_creds">地址+端口+协议+凭据 (推荐)</option>
                  <option value="server_port_type">地址+端口+协议</option>
                  <option value="name">仅按节点名称</option>
                </Select>
              </FieldLabel>
              <FieldLabel label="冲突保留">
                <Select
                  disabled={readOnly}
                  value={pipeline.dedup.keep}
                  onChange={(e) =>
                    update((p) => ({
                      ...p,
                      dedup: { ...p.dedup, keep: e.target.value as 'first' | 'last' },
                    }))
                  }
                >
                  <option value="first">保留最先出现</option>
                  <option value="last">保留最后出现</option>
                </Select>
              </FieldLabel>
            </>
          )}
        </div>

        {renamePreset === 'classic' && (
          <div className="space-y-3 rounded-xl border border-slate-200 p-3.5 dark:border-slate-700">
            <Switch
              checked={pipeline.rename.sourcePrefix.enabled}
              disabled={readOnly}
              onChange={(v) =>
                update((p) => ({
                  ...p,
                  rename: { ...p.rename, sourcePrefix: { ...p.rename.sourcePrefix, enabled: v } },
                }))
              }
              label="添加来源前缀标签"
            />
            <FieldLabel label="前缀格式">
              <Select
                disabled={readOnly || !pipeline.rename.sourcePrefix.enabled}
                value={pipeline.rename.sourcePrefix.format}
                onChange={(e) =>
                  update((p) => ({
                    ...p,
                    rename: {
                      ...p.rename,
                      sourcePrefix: {
                        ...p.rename.sourcePrefix,
                        format: e.target.value as 'bracket' | 'dash' | 'none',
                      },
                    },
                  }))
                }
              >
                <option value="bracket">[来源] 节点名</option>
                <option value="dash">来源 - 节点名</option>
                <option value="none">不加分隔符</option>
              </Select>
            </FieldLabel>
            <Switch
              checked={pipeline.rename.flagFronting}
              disabled={readOnly}
              onChange={(v) => update((p) => ({ ...p, rename: { ...p.rename, flagFronting: v } }))}
              label="国旗前置 (保留 [来源] 前缀)"
            />
          </div>
        )}

        <div className="space-y-3 rounded-xl border border-slate-200 p-3.5 dark:border-slate-700">
          <Switch
            checked={pipeline.rename.emojiTagging.enabled}
            disabled={readOnly}
            onChange={(v) =>
              update((p) => ({
                ...p,
                rename: { ...p.rename, emojiTagging: { ...p.rename.emojiTagging, enabled: v } },
              }))
            }
            label="自动识别并补全地区国旗"
          />
          <Switch
            checked={pipeline.rename.emojiTagging.useBuiltin364Rules}
            disabled={readOnly || !pipeline.rename.emojiTagging.enabled}
            onChange={(v) =>
              update((p) => ({
                ...p,
                rename: {
                  ...p.rename,
                  emojiTagging: { ...p.rename.emojiTagging, useBuiltin364Rules: v },
                },
              }))
            }
            label="内置 364 地区国旗自动识别"
          />
          {renamePreset === 'classic' && (
            <Switch
              checked={pipeline.rename.emojiTagging.removeOldEmoji}
              disabled={readOnly || !pipeline.rename.emojiTagging.enabled}
              onChange={(v) =>
                update((p) => ({
                  ...p,
                  rename: {
                    ...p.rename,
                    emojiTagging: { ...p.rename.emojiTagging, removeOldEmoji: v },
                  },
                }))
              }
              label="重新识别前清除旧 Emoji"
            />
          )}
          <Switch
            checked={pipeline.rename.dedupNodeNames}
            disabled={readOnly}
            onChange={(v) => update((p) => ({ ...p, rename: { ...p.rename, dedupNodeNames: v } }))}
            label="重名节点自动序号防冲突"
          />
        </div>
      </div>
    </Card>
  );
}
