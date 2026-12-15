import type { ProfileSummaryDto } from '@subdeck/shared';
import { Eye, Share2 } from 'lucide-react';
import type { NavTab } from '@/components/layout/AppShell';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import { TARGET_FORMAT_META } from '@/lib/format';

interface QuickProfileLinksPanelProps {
  profiles: ProfileSummaryDto[];
  templateNameMap: Map<string, string>;
  onOpenPreview: (profileId: string) => void;
  onNavigate: (tab: NavTab) => void;
}

export function QuickProfileLinksPanel({
  profiles,
  templateNameMap,
  onOpenPreview,
  onNavigate,
}: QuickProfileLinksPanelProps) {
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <Share2 className="h-4 w-4 text-violet-600 dark:text-violet-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">活跃分发配置</h2>
        </div>
        <Button size="xs" variant="outline" onClick={() => onNavigate('profiles')}>
          管理全部
        </Button>
      </div>

      {profiles.length === 0 ? (
        <div className="py-8 text-center">
          <p className="text-xs text-slate-400 dark:text-slate-500">尚未创建分发 Profile</p>
          <Button size="xs" className="mt-3" onClick={() => onNavigate('profiles')}>
            创建分发链接
          </Button>
        </div>
      ) : (
        <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
          {profiles.slice(0, 6).map((p) => (
            <div
              key={p.id}
              className="flex items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-1"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                    {p.name}
                  </span>
                  <Badge tone={p.enabled ? 'emerald' : 'neutral'}>
                    {p.enabled ? '启用' : '停用'}
                  </Badge>
                </div>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="max-w-[140px] truncate">
                    {p.templateName || templateNameMap.get(p.templateId) || p.templateId}
                  </span>
                  <span className="opacity-40">|</span>
                  <span>
                    {p.defaultTarget === 'auto'
                      ? '自动识别'
                      : TARGET_FORMAT_META[p.defaultTarget].shortLabel}
                  </span>
                  <span className="opacity-40">|</span>
                  <span>拉取 {p.accessCount} 次</span>
                </p>
              </div>
              <Button
                size="xs"
                variant="outline"
                onClick={() => onOpenPreview(p.id)}
                className="shrink-0"
              >
                <Eye className="h-3 w-3" />
                预览输出
              </Button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
