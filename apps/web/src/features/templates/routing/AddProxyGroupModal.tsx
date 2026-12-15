import type { ProxyGroupSpec, TemplateIRv1 } from '@subdeck/shared';
import { QURE_ICON_RULES, qureIconUrl } from '@subdeck/shared/presets';
import { ChevronDown, ChevronRight, Image as ImageIcon, Settings2 } from 'lucide-react';
import { FieldLabel, Input, Select, Switch } from '@/components/ui/Primitives';
import { wouldDialerCreateCycle } from '../strategy-utils';

export function ProxyGroupAdvancedEditor({
  ir,
  group,
  readOnly,
  showAdvanced,
  onToggleAdvanced,
  onUpdateGroup,
}: {
  ir: TemplateIRv1;
  group: ProxyGroupSpec;
  readOnly: boolean;
  showAdvanced: boolean;
  onToggleAdvanced: (groupId: string) => void;
  onUpdateGroup: (groupId: string, updater: (g: ProxyGroupSpec) => ProxyGroupSpec) => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200/80 dark:border-slate-800">
      <button
        type="button"
        onClick={() => onToggleAdvanced(group.id)}
        className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-[11px] font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
      >
        <span className="inline-flex items-center gap-1.5">
          <Settings2 className="h-3.5 w-3.5" />
          高级参数 (图标 / 测速参数 / 弱区域折叠 / ID)
        </span>
        {showAdvanced ? (
          <ChevronDown className="h-3.5 w-3.5" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5" />
        )}
      </button>

      {showAdvanced && (
        <div className="space-y-3 border-t border-slate-100 p-3 dark:border-slate-800">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldLabel label="内部 ID (规则绑定标识)">
              <Input disabled value={group.id} className="font-mono text-xs opacity-70" />
            </FieldLabel>
            <FieldLabel label="客户端图标 URL">
              <div className="flex items-center gap-1.5">
                <Input
                  disabled={readOnly}
                  value={group.icon ?? ''}
                  onChange={(e) =>
                    onUpdateGroup(group.id, (g) => ({
                      ...g,
                      icon: e.target.value || undefined,
                    }))
                  }
                  placeholder="https://.../icon.png"
                  className="font-mono text-xs"
                />
                {!readOnly && (
                  <Select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) {
                        onUpdateGroup(group.id, (g) => ({
                          ...g,
                          icon: qureIconUrl(e.target.value),
                        }));
                      }
                    }}
                    className="w-28 text-xs"
                  >
                    <option value="">Qure...</option>
                    {QURE_ICON_RULES.map((qRule) => (
                      <option key={`${qRule.keyword}-${qRule.file}`} value={qRule.file}>
                        {qRule.keyword} ({qRule.file})
                      </option>
                    ))}
                  </Select>
                )}
                {group.icon ? (
                  <img
                    src={group.icon}
                    alt=""
                    className="h-6 w-6 rounded border border-slate-200 object-contain dark:border-slate-700"
                  />
                ) : (
                  <ImageIcon className="h-4 w-4 shrink-0 text-slate-400" />
                )}
              </div>
            </FieldLabel>
          </div>

          {group.type !== 'select' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <FieldLabel label="测速 URL (留空继承全局)">
                <Input
                  disabled={readOnly}
                  value={group.healthCheck?.url ?? ''}
                  onChange={(e) =>
                    onUpdateGroup(group.id, (g) => ({
                      ...g,
                      healthCheck: {
                        ...g.healthCheck,
                        url: e.target.value || undefined,
                      },
                    }))
                  }
                  placeholder={ir.groupDefaults.testUrl}
                  className="text-xs"
                />
              </FieldLabel>
              <FieldLabel label="测速间隔 (秒)">
                <Input
                  type="number"
                  disabled={readOnly}
                  value={group.healthCheck?.intervalSec ?? ''}
                  onChange={(e) =>
                    onUpdateGroup(group.id, (g) => ({
                      ...g,
                      healthCheck: {
                        ...g.healthCheck,
                        intervalSec: e.target.value ? Number(e.target.value) : undefined,
                      },
                    }))
                  }
                  placeholder={String(ir.groupDefaults.intervalSec)}
                  className="text-xs"
                />
              </FieldLabel>
              <FieldLabel label="容差 (ms)">
                <Input
                  type="number"
                  disabled={readOnly}
                  value={group.healthCheck?.toleranceMs ?? ''}
                  onChange={(e) =>
                    onUpdateGroup(group.id, (g) => ({
                      ...g,
                      healthCheck: {
                        ...g.healthCheck,
                        toleranceMs: e.target.value ? Number(e.target.value) : undefined,
                      },
                    }))
                  }
                  placeholder={String(ir.groupDefaults.toleranceMs)}
                  className="text-xs"
                />
              </FieldLabel>
            </div>
          )}

          <FieldLabel label="旧版前置拨号 (dialer-proxy，建议使用上方“中转代理组”)">
            <Select
              disabled={readOnly}
              value={group.dialer?.kind === 'group' ? group.dialer.groupId : ''}
              onChange={(e) => {
                const val = e.target.value;
                if (!val) {
                  onUpdateGroup(group.id, (g) => ({
                    ...g,
                    dialer: null,
                  }));
                  return;
                }
                if (wouldDialerCreateCycle(ir.groups, group.id, val)) {
                  return;
                }
                onUpdateGroup(group.id, (g) => ({
                  ...g,
                  dialer: { kind: 'group', groupId: val },
                }));
              }}
            >
              <option value="">不使用旧版拨号</option>
              {ir.groups
                .filter((g) => g.id !== group.id)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    经由：{g.name}
                  </option>
                ))}
            </Select>
          </FieldLabel>

          <div className="flex flex-wrap gap-4">
            <Switch
              disabled={readOnly}
              checked={group.hidden}
              onChange={(v) => onUpdateGroup(group.id, (g) => ({ ...g, hidden: v }))}
              label="客户端隐藏此组"
            />
            <Switch
              disabled={readOnly}
              checked={group.foldWhenWeak}
              onChange={(v) =>
                onUpdateGroup(group.id, (g) => ({
                  ...g,
                  foldWhenWeak: v,
                }))
              }
              label="节点稀少时并入「其他」"
            />
            <Switch
              disabled={readOnly}
              checked={group.isFallbackOtherGroup}
              onChange={(v) =>
                onUpdateGroup(group.id, (g) => ({
                  ...g,
                  isFallbackOtherGroup: v,
                }))
              }
              label="作为兜底汇总桶"
            />
          </div>
        </div>
      )}
    </div>
  );
}
