import type { TemplateSummaryDto } from '@subdeck/shared';
import { Copy, Sparkles } from 'lucide-react';
import { Badge, Button } from '@/components/ui/Primitives';
import type { TemplateEditorActions } from '../hooks/useTemplateEditorActions';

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

/** 内置精品预设卡片带（Quick-Start Builtin Presets Strip）：自 TemplatesPage.tsx 原样搬移。 */
export function TemplateSidebarList({
  builtinTemplates,
  selectedId,
  setSelectedId,
  cloneMutation,
}: {
  builtinTemplates: TemplateSummaryDto[];
  selectedId: string | null;
  setSelectedId: (id: string) => void;
  cloneMutation: TemplateEditorActions['cloneMutation'];
}) {
  return (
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
  );
}
