import { ChevronDown, ChevronRight, Link2, Plus, Shield, Trash2 } from 'lucide-react';
import type {
  GroupMemberRef,
  ManualNodeDto,
  ProxyGroupSpec,
  RelayGroupSpec,
  SourceSummaryDto,
} from '@subdeck/shared';
import { Badge, Button, FieldLabel, Input, Select, Switch } from '@/components/ui/Primitives';
import { GroupMemberBuilder } from './GroupMemberBuilder';
import { getRelayExitGroupId, GROUP_TYPE_META } from './strategy-utils';

function asSyntheticGroup(
  id: string,
  name: string,
  members: GroupMemberRef[],
): ProxyGroupSpec {
  return {
    id,
    name,
    type: 'select',
    hidden: false,
    members,
    dialer: null,
    foldWhenWeak: false,
    isFoldableRegionGroup: false,
    isFallbackOtherGroup: false,
  };
}

function summarizeMembers(members: readonly GroupMemberRef[], groups: readonly ProxyGroupSpec[]): string {
  if (members.length === 0) return '未选';
  const groupNames = new Map(groups.map((g) => [g.id, g.name]));
  const parts = members.slice(0, 2).map((m) => {
    if (m.kind === 'builtin') return m.target;
    if (m.kind === 'group') return groupNames.get(m.groupId) ?? m.groupId;
    if (m.kind === 'node') return '指定节点';
    if (m.matcher.regions.length > 0) return m.matcher.regions.join('/');
    if (m.matcher.keywords.length > 0) return m.matcher.keywords.join('/');
    return m.matcher.includeAll ? '全部节点' : '动态筛选';
  });
  return members.length > 2 ? `${parts.join(', ')} +${members.length - 2}` : parts.join(', ');
}

export function RelayGroupsSection({
  relayGroups,
  normalGroups,
  sources,
  manualNodes,
  searchQuery,
  readOnly,
  expanded,
  selectedRelayId,
  onToggleSection,
  onSelectRelay,
  onCreateRelay,
  onUpdateRelay,
  onDeleteRelay,
}: {
  relayGroups: readonly RelayGroupSpec[];
  normalGroups: readonly ProxyGroupSpec[];
  sources: readonly SourceSummaryDto[];
  manualNodes: readonly ManualNodeDto[];
  searchQuery: string;
  readOnly: boolean;
  expanded: boolean;
  selectedRelayId: string | null;
  onToggleSection: () => void;
  onSelectRelay: (relayId: string | null) => void;
  onCreateRelay: () => void;
  onUpdateRelay: (relayId: string, updater: (r: RelayGroupSpec) => RelayGroupSpec) => void;
  onDeleteRelay: (relayId: string) => void;
}) {
  const q = searchQuery.trim().toLowerCase();
  const filtered = relayGroups.filter(
    (r) => !q || r.name.toLowerCase().includes(q) || r.id.toLowerCase().includes(q),
  );

  return (
    <section className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
        <button
          type="button"
          onClick={onToggleSection}
          className="flex min-w-0 cursor-pointer items-center gap-2 text-left"
        >
          {expanded ? (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronRight className="h-4 w-4 text-slate-400" />
          )}
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
            <Link2 className="h-3.5 w-3.5" />
          </span>
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            中转代理组 (链式代理 dialer-proxy / detour)
          </span>
          <Badge tone="amber">{relayGroups.length}</Badge>
        </button>

        {!readOnly && (
          <Button size="xs" variant="outline" onClick={onCreateRelay}>
            <Plus className="h-3 w-3" /> 新建中转组
          </Button>
        )}
      </div>

      {expanded && (
        <div className="space-y-2 border-t border-slate-100 p-3 dark:border-slate-800">
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 px-4 py-4 text-center text-[11px] text-slate-500 dark:border-slate-700 dark:text-slate-400">
              {relayGroups.length === 0
                ? '暂无中转代理组。适合“机场节点中转 + 家宽/静态住宅落地”，自动生成 dialer-proxy / detour 链路。'
                : '没有匹配搜索条件的中转组。'}
            </div>
          ) : (
            filtered.map((relay) => {
              const isOpen = selectedRelayId === relay.id;
              const typeMeta = GROUP_TYPE_META[relay.type];
              return (
                <div
                  key={relay.id}
                  id={`editor-relay-${relay.id}`}
                  className={`rounded-xl border transition-colors ${
                    isOpen
                      ? 'border-amber-400 bg-amber-50/30 dark:border-amber-700 dark:bg-amber-950/20'
                      : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-800/35'
                  }`}
                >
                  <div
                    onClick={() => onSelectRelay(isOpen ? null : relay.id)}
                    className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {isOpen ? (
                        <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                      )}
                      <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {relay.name}
                      </span>
                      <Badge tone={typeMeta.tone}>{typeMeta.shortLabel}</Badge>
                      {!relay.enabled && <Badge tone="neutral">已停用</Badge>}
                      {relay.isolateLandingNodes && (
                        <Badge tone="emerald">防直连泄露</Badge>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="hidden sm:inline">
                        {summarizeMembers(relay.relayMembers, normalGroups)} →{' '}
                        {summarizeMembers(relay.landingMembers, normalGroups)}
                      </span>
                      {!readOnly && (
                        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                          <Switch
                            checked={relay.enabled}
                            onChange={(v) =>
                              onUpdateRelay(relay.id, (r) => ({ ...r, enabled: v }))
                            }
                          />
                          <button
                            type="button"
                            title="删除中转组"
                            onClick={() => onDeleteRelay(relay.id)}
                            className="rounded p-1 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-950/60"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {isOpen && (
                    <div className="space-y-3 border-t border-amber-200/60 bg-white/80 p-3 dark:border-amber-900/40 dark:bg-slate-900/80">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <FieldLabel label="中转组名称">
                          <Input
                            disabled={readOnly}
                            value={relay.name}
                            onChange={(e) =>
                              onUpdateRelay(relay.id, (r) => ({ ...r, name: e.target.value }))
                            }
                          />
                        </FieldLabel>
                        <FieldLabel label="中转入口调度方式">
                          <Select
                            disabled={readOnly}
                            value={relay.type}
                            onChange={(e) =>
                              onUpdateRelay(relay.id, (r) => ({
                                ...r,
                                type: e.target.value as RelayGroupSpec['type'],
                              }))
                            }
                          >
                            <option value="select">手动选择 (select)</option>
                            <option value="url-test">自动测速 (url-test)</option>
                            <option value="fallback">故障转移 (fallback)</option>
                            <option value="load-balance">负载均衡 (load-balance)</option>
                          </Select>
                        </FieldLabel>
                        <div className="flex flex-col justify-end pb-1">
                          <Switch
                            disabled={readOnly}
                            checked={relay.isolateLandingNodes}
                            onChange={(v) =>
                              onUpdateRelay(relay.id, (r) => ({ ...r, isolateLandingNodes: v }))
                            }
                            label="仅作中转落地 (不进普通自动组)"
                          />
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-800/30">
                        <GroupMemberBuilder
                          title="前置中转入口 (先经过哪条线路)"
                          subtitle="可选择已有策略组 (如 🇭🇰 香港自动)、特定机场节点或 DIRECT"
                          group={asSyntheticGroup(relay.id, relay.name, relay.relayMembers)}
                          allGroups={normalGroups}
                          sources={sources}
                          manualNodes={manualNodes}
                          readOnly={readOnly}
                          allowedBuiltins={['DIRECT']}
                          onChangeMembers={(next) =>
                            onUpdateRelay(relay.id, (r) => ({ ...r, relayMembers: next }))
                          }
                        />
                      </div>

                      <div className="rounded-xl border border-violet-200/80 bg-violet-50/25 p-3 dark:border-violet-900/50 dark:bg-violet-950/15">
                        <GroupMemberBuilder
                          title="落地目标节点 (自动挂载 dialer-proxy / detour)"
                          subtitle={`分流规则或策略组选择「${relay.name} 落地」时，流量将从这里出去`}
                          group={asSyntheticGroup(
                            getRelayExitGroupId(relay.id),
                            `${relay.name} 落地`,
                            relay.landingMembers,
                          )}
                          allGroups={[]}
                          sources={sources}
                          manualNodes={manualNodes}
                          readOnly={readOnly}
                          allowSubGroups={false}
                          allowedBuiltins={[]}
                          onChangeMembers={(next) =>
                            onUpdateRelay(relay.id, (r) => ({ ...r, landingMembers: next }))
                          }
                        />
                      </div>

                      <div className="flex items-center gap-2 rounded-lg bg-slate-100/80 px-2.5 py-1.5 text-[11px] text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                        <Shield className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>
                          编译产物引用名：中转入口 <code>{relay.name}</code> / 落地出口{' '}
                          <code>{relay.name} 落地</code>
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </section>
  );
}
