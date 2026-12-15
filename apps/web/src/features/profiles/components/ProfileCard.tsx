import type { ProfileSummaryDto } from '@subdeck/shared';
import { CopyPlus, Eye, Layers, Link, Pencil, Trash2, Zap } from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import { formatRelativeTime, TARGET_FORMAT_META } from '@/lib/format';
import { PlatformBadge } from '../PlatformBadge';

/** 分发配置列表卡片（含统计块与两排操作按钮），JSX 自 ProfilesPage 原样抽离。 */
export function ProfileCard({
  p,
  tplName,
  onJumpToPreview,
  onEditTemplate,
  openLinksModal,
  openLaunchProfile,
  openClone,
  openEdit,
  onDelete,
}: {
  p: ProfileSummaryDto;
  tplName: string;
  onJumpToPreview?: (profileId: string) => void;
  onEditTemplate?: (templateId: string) => void;
  openLinksModal: (id: string) => void;
  openLaunchProfile: (id: string) => void;
  openClone: (p: ProfileSummaryDto) => void;
  openEdit: (p: ProfileSummaryDto) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <Card className={`flex flex-col justify-between p-5 ${!p.enabled ? 'opacity-65' : ''}`}>
      <div className="space-y-3">
        <div className="space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <h3
              className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900 dark:text-slate-100"
              title={p.name}
            >
              {p.name}
            </h3>
            <Badge tone={p.enabled ? 'emerald' : 'neutral'} className="shrink-0 whitespace-nowrap">
              {p.enabled ? '启用中' : '已停用'}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="indigo" className="shrink-0 whitespace-nowrap">
              {p.defaultTarget === 'auto'
                ? 'UA 自动识别'
                : (TARGET_FORMAT_META[p.defaultTarget]?.shortLabel ?? p.defaultTarget)}
            </Badge>
            <PlatformBadge platform={p.defaultPlatform} />
            {p.description && (
              <p
                className="min-w-0 flex-1 truncate text-xs text-slate-500 dark:text-slate-400"
                title={p.description}
              >
                {p.description}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-1.5 rounded-xl border border-slate-100/80 bg-slate-50/80 p-3.5 text-xs text-slate-600 dark:border-slate-800/60 dark:bg-slate-950/40 dark:text-slate-300">
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 text-slate-400 dark:text-slate-400">绑定模板</span>
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                className="truncate font-medium text-slate-800 dark:text-slate-200"
                title={tplName}
              >
                {tplName}
              </span>
              {onEditTemplate && (
                <button
                  type="button"
                  onClick={() => onEditTemplate(p.templateId)}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-indigo-600 transition-colors hover:bg-indigo-100/70 dark:text-indigo-400 dark:hover:bg-indigo-950/60"
                  title="前往模板工坊编辑此模板"
                >
                  <Layers className="h-3 w-3" />
                  编辑
                </button>
              )}
            </div>
          </div>
          <div className="flex justify-between gap-2">
            <span className="shrink-0 text-slate-400 dark:text-slate-400">节点来源</span>
            <span className="truncate font-medium text-slate-800 dark:text-slate-200">
              {p.sourceIds.length} 订阅源
              {p.includeAllManualNodes
                ? ' + 全部自建'
                : p.manualNodeIds.length > 0
                  ? ` + ${p.manualNodeIds.length} 自建`
                  : ''}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="shrink-0 text-slate-400 dark:text-slate-400">拉取统计</span>
            <span className="truncate tabular-nums">
              {p.accessCount} 次 / 最近 {formatRelativeTime(p.lastAccessAt)}
            </span>
          </div>
        </div>
      </div>

      <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
        {/* Row 1: 3 Client Actions - Equal Width, All Outline, All Icon + Text */}
        <div className="grid grid-cols-3 gap-1.5">
          <Button
            size="xs"
            variant="outline"
            className="w-full truncate px-1 text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/50"
            onClick={() => openLinksModal(p.id)}
            title="查看订阅链接与客户端二维码"
          >
            <Link className="h-3 w-3 shrink-0" /> 订阅二维码
          </Button>
          <Button
            size="xs"
            variant="outline"
            className="w-full truncate px-1 text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/50"
            onClick={() => openLaunchProfile(p.id)}
            title="一键调起本地 Clash、小火箭、Sing-box 等客户端"
          >
            <Zap className="h-3 w-3 shrink-0 fill-amber-500 text-amber-500" /> 调起客户端
          </Button>
          <Button
            size="xs"
            variant="outline"
            className="w-full truncate px-1"
            onClick={() => onJumpToPreview?.(p.id)}
            title="实时预览各客户端配置输出"
          >
            <Eye className="h-3 w-3 shrink-0" /> 预览输出
          </Button>
        </div>

        {/* Row 2: 3 Management Actions - Equal Width, All Outline, All Icon + Text */}
        <div className="grid grid-cols-3 gap-1.5">
          <Button
            size="xs"
            variant="outline"
            className="w-full truncate px-1"
            onClick={() => openClone(p)}
            title="基于此配置克隆新副本"
          >
            <CopyPlus className="h-3 w-3 shrink-0" /> 克隆副本
          </Button>
          <Button
            size="xs"
            variant="outline"
            className="w-full truncate px-1"
            onClick={() => openEdit(p)}
            title="编辑配置"
            aria-label="编辑配置"
          >
            <Pencil className="h-3 w-3 shrink-0" /> 编辑配置
          </Button>
          <Button
            size="xs"
            variant="outline"
            className="w-full truncate px-1 text-rose-600 hover:border-rose-300 hover:text-rose-700 dark:text-rose-400"
            title="删除配置"
            aria-label="删除配置"
            onClick={() => {
              if (confirm(`确认删除分发配置「${p.name}」？旧链接将立即失效。`)) {
                onDelete(p.id);
              }
            }}
          >
            <Trash2 className="h-3 w-3 shrink-0 text-rose-500" /> 删除配置
          </Button>
        </div>
      </div>
    </Card>
  );
}
