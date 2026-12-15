import type { ClientViewGroup } from '@subdeck/shared';
import { Layers, Server, Shield } from 'lucide-react';

export function GraphCardMembersPreview({
  group,
  isExpanded,
}: {
  group: ClientViewGroup;
  isExpanded: boolean;
}) {
  return (
    <>
      {/* Expanded Members Preview */}
      {isExpanded && (
        <div className="mt-2.5 space-y-1 border-t border-slate-200/70 pt-2 dark:border-slate-700/70">
          <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
            客户端实际成员列表 ({group.members.length})
          </div>
          <div className="flex max-h-44 flex-wrap gap-1 overflow-y-auto pr-1">
            {group.members.map((m, idx) => (
              <span
                key={`${m.id}-${idx}`}
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] ${
                  m.kind === 'group'
                    ? 'bg-violet-100/80 text-violet-800 dark:bg-violet-950/50 dark:text-violet-300'
                    : m.kind === 'builtin'
                      ? 'bg-slate-200/80 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                      : m.isChainedClone
                        ? 'bg-amber-100/80 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200'
                        : 'bg-white text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700'
                }`}
              >
                {m.kind === 'group' && <Layers className="h-2.5 w-2.5" />}
                {m.kind === 'builtin' && <Shield className="h-2.5 w-2.5" />}
                {m.kind === 'node' && <Server className="h-2.5 w-2.5" />}
                <span className="max-w-[190px] truncate">{m.label}</span>
                {m.protocol && (
                  <span className="font-mono text-[9px] uppercase opacity-65">{m.protocol}</span>
                )}
              </span>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
