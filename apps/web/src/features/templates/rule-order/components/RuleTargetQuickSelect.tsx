import { Select } from '@/components/ui/Primitives';

/** 规则目标策略下拉：统一渲染 targetOptions；各调用点只传 value / onValueChange / className。 */
export function RuleTargetQuickSelect({
  value,
  onValueChange,
  className,
  disabled,
  options,
}: {
  value: string;
  onValueChange: (val: string) => void;
  className?: string;
  disabled?: boolean;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <Select
      disabled={disabled}
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
      className={className}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </Select>
  );
}
