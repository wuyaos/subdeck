import type { ClientViewGroup, TargetRef } from '@subdeck/shared';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  EyeOff,
  Globe,
  Layers,
  Link2,
  Network,
  RefreshCcw,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/Primitives';
import { buildEditorKey, resolveGroupCardStyle } from '../graph-layout';
import { GraphCardMembersPreview } from './GraphCardMembersPreview';
import { GraphCardRulePills } from './GraphCardRulePills';

function renderTypeIcon(type: string, editorKind: ClientViewGroup['editorKind']) {
  if (editorKind === 'relay-entry' || editorKind === 'relay-exit') {
    return <Link2 className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />;
  }
  switch (type) {
    case 'select':
    case 'selector':
      return <Globe className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />;
    case 'url-test':
    case 'urltest':
      return <Zap className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />;
    case 'fallback':
      return <RefreshCcw className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />;
    case 'load-balance':
      return <Network className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />;
    default:
      return <Layers className="h-3.5 w-3.5 text-slate-500" />;
  }
}

function ClientGroupIcon({
  icon,
  type,
  editorKind,
}: {
  icon?: string;
  type: string;
  editorKind: ClientViewGroup['editorKind'];
}) {
  const [hasError, setHasError] = useState(false);

  if (icon && !hasError) {
    return (
      <img
        src={icon}
        alt=""
        className="h-4 w-4 shrink-0 rounded object-contain"
        loading="lazy"
        onError={() => setHasError(true)}
      />
    );
  }

  return renderTypeIcon(type, editorKind);
}

export function GraphNodeCard({
  group,
  readOnly,
  selectedEditorKey,
  highlightedGroupId,
  expandedCards,
  draggingGroupId,
  dragOverGroupId,
  setDraggingGroupId,
  setDragOverGroupId,
  onSelectEditorItem,
  onReorderNormalGroups,
  onOpenRuleCatalogForTarget,
  toggleExpandCard,
}: {
  group: ClientViewGroup;
  readOnly: boolean;
  selectedEditorKey: string | null;
  highlightedGroupId: string | null;
  expandedCards: ReadonlySet<string>;
  draggingGroupId: string | null;
  dragOverGroupId: string | null;
  setDraggingGroupId: (id: string | null) => void;
  setDragOverGroupId: (id: string | null) => void;
  onSelectEditorItem: (kind: 'group' | 'relay', id: string) => void;
  onReorderNormalGroups: (fromGroupId: string, toGroupId: string) => void;
  onOpenRuleCatalogForTarget: (target: TargetRef) => void;
  toggleExpandCard: (id: string) => void;
}) {
  const style = resolveGroupCardStyle(group.compiledType, group.type);
  const isExpanded = expandedCards.has(group.id);
  const editorKey = buildEditorKey(group.editorKind, group.editorId);
  const isSelected = selectedEditorKey === editorKey;
  const isHighlighted = highlightedGroupId === group.id;
  const canDrag = !readOnly && group.editorKind === 'group';
  const isRelayExit = group.editorKind === 'relay-exit';
  const isRelayEntry = group.editorKind === 'relay-entry';

  return (
    <div
      draggable={canDrag}
      onDragStart={(e) => {
        if (!canDrag) return;
        setDraggingGroupId(group.editorId);
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', group.editorId);
      }}
      onDragOver={(e) => {
        if (!canDrag || !draggingGroupId || draggingGroupId === group.editorId) return;
        e.preventDefault();
        setDragOverGroupId(group.editorId);
      }}
      onDragLeave={() => {
        if (dragOverGroupId === group.editorId) setDragOverGroupId(null);
      }}
      onDrop={(e) => {
        if (!canDrag || !draggingGroupId || draggingGroupId === group.editorId) return;
        e.preventDefault();
        onReorderNormalGroups(draggingGroupId, group.editorId);
        setDraggingGroupId(null);
        setDragOverGroupId(null);
      }}
      onDragEnd={() => {
        setDraggingGroupId(null);
        setDragOverGroupId(null);
      }}
      onClick={() =>
        onSelectEditorItem(group.editorKind === 'group' ? 'group' : 'relay', group.editorId)
      }
      className={`group cursor-pointer rounded-xl border border-l-4 p-2.5 transition-all ${
        isRelayExit || isRelayEntry
          ? 'border-l-amber-500 bg-amber-50/35 dark:bg-amber-950/20'
          : `${style.border} ${style.bg}`
      } ${
        isSelected
          ? 'border-indigo-500 ring-2 ring-indigo-500/20 dark:border-indigo-400'
          : isHighlighted
            ? 'border-amber-400 ring-2 ring-amber-400/25 dark:border-amber-400'
            : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
      } ${dragOverGroupId === group.editorId ? 'ring-2 ring-indigo-500' : ''}`}
    >
      {/* Card Top Row */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleExpandCard(group.id);
            }}
            className="rounded p-0.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
            title={isExpanded ? '收起成员' : '展开客户端实际成员'}
          >
            {isExpanded ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
          </button>

          <ClientGroupIcon
            icon={group.icon}
            type={group.compiledType}
            editorKind={group.editorKind}
          />

          <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
            {group.displayName}
          </span>

          <Badge tone={isRelayExit || isRelayEntry ? 'amber' : style.badgeTone}>
            {isRelayEntry
              ? `中转入口 (${style.label})`
              : isRelayExit
                ? '链式落地出口'
                : style.label}
          </Badge>

          {group.hidden && (
            <span title="在部分客户端隐藏">
              <EyeOff className="h-3 w-3 text-slate-400" />
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {group.defaultTarget && (
            <span className="hidden max-w-[140px] truncate rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200/80 dark:bg-slate-900/80 dark:text-slate-300 dark:ring-slate-700 sm:inline-block">
              默认 {group.defaultTarget}
            </span>
          )}
          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {group.totalHitCount} 节点
          </span>
        </div>
      </div>

      {/* Relay Chain Visual Arrow Banner */}
      {group.relayChain && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-amber-200/70 bg-white/75 px-2.5 py-1.5 text-[11px] dark:border-amber-800/40 dark:bg-slate-900/70">
          <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
            前置 {group.relayChain.entryName}
          </span>
          <ArrowRight className="h-3 w-3 text-amber-500" />
          <span className="rounded bg-violet-100 px-1.5 py-0.5 font-medium text-violet-800 dark:bg-violet-950/60 dark:text-violet-300">
            落地 {group.relayChain.landingCount} 个节点
          </span>
          {group.relayChain.relayTargetLabels.length > 0 && (
            <span className="truncate text-[10px] text-slate-500 dark:text-slate-400">
              (经 {group.relayChain.relayTargetLabels.slice(0, 2).join(' / ')}
              {group.relayChain.relayTargetLabels.length > 2 ? ' ...' : ''})
            </span>
          )}
        </div>
      )}

      <GraphCardRulePills
        group={group}
        readOnly={readOnly}
        onOpenRuleCatalogForTarget={onOpenRuleCatalogForTarget}
      />

      <GraphCardMembersPreview group={group} isExpanded={isExpanded} />
    </div>
  );
}
