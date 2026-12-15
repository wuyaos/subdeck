import type { GroupMemberRef } from '@subdeck/shared';

interface QualityRequirementFieldsProps {
  member: Extract<GroupMemberRef, { kind: 'dynamic' }>;
  readOnly: boolean;
  onChange: (next: GroupMemberRef) => void;
}

export function QualityRequirementFields({
  member,
  readOnly,
  onChange,
}: QualityRequirementFieldsProps) {
  return (
    <>
      {/* Quality-driven filter pills (with automatic graceful degradation) */}
      <div className="space-y-1.5 border-t border-slate-200/70 pt-2.5 dark:border-slate-700/70">
        <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
          体检质量过滤（自动防空组软降级）
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              {
                label: '仅存活',
                active: Boolean(member.matcher.onlyAlive),
                toggle: () =>
                  onChange({
                    kind: 'dynamic',
                    matcher: { ...member.matcher, onlyAlive: !member.matcher.onlyAlive },
                  }),
              },
              {
                label: '防送中',
                active: Boolean(member.matcher.excludeCnRedirect),
                toggle: () =>
                  onChange({
                    kind: 'dynamic',
                    matcher: {
                      ...member.matcher,
                      excludeCnRedirect: !member.matcher.excludeCnRedirect,
                    },
                  }),
              },
              {
                label: '排除CF拉黑',
                active: Boolean(member.matcher.excludeCfBlocked),
                toggle: () =>
                  onChange({
                    kind: 'dynamic',
                    matcher: {
                      ...member.matcher,
                      excludeCfBlocked: !member.matcher.excludeCfBlocked,
                    },
                  }),
              },
              {
                label: '仅家宽',
                active: Boolean(member.matcher.ispTypes?.includes('residential')),
                toggle: () =>
                  onChange({
                    kind: 'dynamic',
                    matcher: {
                      ...member.matcher,
                      ispTypes: member.matcher.ispTypes?.includes('residential')
                        ? undefined
                        : ['residential'],
                    },
                  }),
              },
              {
                label: '解锁 AI',
                active: Boolean(member.matcher.requireAnyCheck?.includes('openai')),
                toggle: () =>
                  onChange({
                    kind: 'dynamic',
                    matcher: {
                      ...member.matcher,
                      requireAnyCheck: member.matcher.requireAnyCheck?.includes('openai')
                        ? undefined
                        : ['openai', 'claude', 'gemini'],
                    },
                  }),
              },
              {
                label: '解锁流媒体',
                active: Boolean(member.matcher.requireAnyCheck?.includes('netflix')),
                toggle: () =>
                  onChange({
                    kind: 'dynamic',
                    matcher: {
                      ...member.matcher,
                      requireAnyCheck: member.matcher.requireAnyCheck?.includes('netflix')
                        ? undefined
                        : ['netflix', 'disney', 'youtube'],
                    },
                  }),
              },
              {
                label: '按真实落地国',
                active: Boolean(member.matcher.preferActualRegion),
                toggle: () =>
                  onChange({
                    kind: 'dynamic',
                    matcher: {
                      ...member.matcher,
                      preferActualRegion: !member.matcher.preferActualRegion,
                    },
                  }),
              },
            ] as const
          ).map((pill) => (
            <button
              key={pill.label}
              type="button"
              disabled={readOnly}
              onClick={pill.toggle}
              className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
                pill.active
                  ? 'border-emerald-500 bg-emerald-600 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
