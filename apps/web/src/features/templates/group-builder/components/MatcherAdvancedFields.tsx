import type { GroupMemberRef } from '@subdeck/shared';
import { FieldLabel, Input } from '@/components/ui/Primitives';

interface MatcherAdvancedFieldsProps {
  member: Extract<GroupMemberRef, { kind: 'dynamic' }>;
  readOnly: boolean;
  onChange: (next: GroupMemberRef) => void;
  showAdvanced: boolean;
}

export function MatcherAdvancedFields({
  member,
  readOnly,
  onChange,
  showAdvanced,
}: MatcherAdvancedFieldsProps) {
  return (
    <>
      {showAdvanced && (
        <div className="grid grid-cols-1 gap-3 border-t border-slate-200/70 pt-2.5 dark:border-slate-700/70 sm:grid-cols-3">
          <FieldLabel label="最大倍率上限">
            <Input
              type="number"
              step="0.5"
              min={0.1}
              disabled={readOnly}
              value={member.matcher.maxMultiplier ?? ''}
              onChange={(e) =>
                onChange({
                  kind: 'dynamic',
                  matcher: {
                    ...member.matcher,
                    maxMultiplier: e.target.value ? Number(e.target.value) : undefined,
                  },
                })
              }
              placeholder="不限"
            />
          </FieldLabel>
          <FieldLabel label="兼容正则 (可选)">
            <Input
              disabled={readOnly}
              value={member.matcher.rawRegex ?? ''}
              onChange={(e) =>
                onChange({
                  kind: 'dynamic',
                  matcher: { ...member.matcher, rawRegex: e.target.value || undefined },
                })
              }
              placeholder="通常无需填写"
              className="font-mono text-xs"
            />
          </FieldLabel>
          <FieldLabel label="排除正则 (可选)">
            <Input
              disabled={readOnly}
              value={member.matcher.rawExcludeRegex ?? ''}
              onChange={(e) =>
                onChange({
                  kind: 'dynamic',
                  matcher: { ...member.matcher, rawExcludeRegex: e.target.value || undefined },
                })
              }
              placeholder="通常无需填写"
              className="font-mono text-xs"
            />
          </FieldLabel>
        </div>
      )}
    </>
  );
}
