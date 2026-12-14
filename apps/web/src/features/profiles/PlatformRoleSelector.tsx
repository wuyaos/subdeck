import { getPlatformRoleEntry, PLATFORM_ROLES, type PlatformRole } from '@subdeck/shared';

interface PlatformRoleSelectorProps {
  value: PlatformRole;
  onChange: (next: PlatformRole) => void;
  disabled?: boolean;
}

/** 默认下发平台选择器：5 个平台角色，'auto' 为默认；副文本展示 description。 */
export function PlatformRoleSelector({ value, onChange, disabled }: PlatformRoleSelectorProps) {
  const active = getPlatformRoleEntry(value) ?? PLATFORM_ROLES[0];
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        {PLATFORM_ROLES.map((role) => {
          const selected = role.id === value;
          return (
            <button
              key={role.id}
              type="button"
              disabled={disabled}
              title={role.description}
              onClick={() => onChange(role.id)}
              className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                selected
                  ? 'border-indigo-500 bg-indigo-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600'
              } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
            >
              {role.label}
            </button>
          );
        })}
      </div>
      <p
        className="text-[11px] leading-4 text-slate-500 dark:text-slate-400"
        title={active.description}
      >
        {active.description}
      </p>
    </div>
  );
}
