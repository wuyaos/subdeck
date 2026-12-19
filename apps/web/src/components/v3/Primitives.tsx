import * as Dialog from '@radix-ui/react-dialog';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { ChevronDown, X } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/format';

// ---------------------------------------------------------------------------
// Panel Card + 40px Standard Panel Header
// ---------------------------------------------------------------------------

export function PanelCard({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn('panel-card', className)}>{children}</section>;
}

export function PanelHead({
  title,
  count,
  badge,
  leftExtra,
  right,
  actions,
  className,
}: {
  title: string;
  count?: number | string;
  badge?: ReactNode;
  leftExtra?: ReactNode;
  right?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  const rightSlot = right ?? actions;
  return (
    <div className={cn('panel-head', className)}>
      <div className="flex min-w-0 items-center gap-2">
        <h2 className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
          {title}
        </h2>
        {count !== undefined && (
          <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {count}
          </span>
        )}
        {badge}
        {leftExtra}
      </div>
      {rightSlot && <div className="flex shrink-0 items-center gap-1.5">{rightSlot}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Button (max 1 Indigo primary CTA per focus zone)
// ---------------------------------------------------------------------------

export interface V3ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'xs' | 'sm' | 'md';
}

const BTN_VARIANTS = {
  primary:
    'bg-indigo-600 text-white hover:bg-indigo-700 border border-indigo-600 dark:bg-indigo-500 dark:border-indigo-500 dark:hover:bg-indigo-600',
  secondary:
    'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:border-slate-700 dark:hover:bg-slate-800',
  ghost:
    'bg-transparent text-slate-600 border border-transparent hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100',
  danger:
    'bg-rose-500/10 text-rose-700 border border-rose-500/30 hover:bg-rose-500/20 dark:text-rose-300',
};

const BTN_SIZES = {
  xs: 'h-6 px-2 text-[11px] rounded-md gap-1',
  sm: 'h-7 px-2.5 text-xs rounded-lg gap-1',
  md: 'h-8 px-3 text-xs rounded-lg gap-1.5',
};

export function V3Button({
  variant = 'secondary',
  size = 'sm',
  className,
  type = 'button',
  ...rest
}: V3ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        BTN_VARIANTS[variant],
        BTN_SIZES[size],
        className,
      )}
      {...rest}
    />
  );
}

// ---------------------------------------------------------------------------
// Semantic Badge (strict Section 1.2 color semantics)
// ---------------------------------------------------------------------------

export type SemanticTone = 'emerald' | 'amber' | 'rose' | 'indigo' | 'violet' | 'sky' | 'neutral';

const TONE_CLASSES: Record<SemanticTone, string> = {
  emerald:
    'bg-emerald-500/12 text-emerald-700 border-emerald-500/30 dark:text-emerald-300 dark:bg-emerald-500/15',
  amber:
    'bg-amber-500/12 text-amber-700 border-amber-500/35 dark:text-amber-300 dark:bg-amber-500/15',
  rose: 'bg-rose-500/12 text-rose-700 border-rose-500/30 dark:text-rose-300 dark:bg-rose-500/15',
  indigo:
    'bg-indigo-500/10 text-indigo-700 border-indigo-500/30 dark:text-indigo-300 dark:bg-indigo-500/15',
  violet:
    'bg-violet-500/12 text-violet-700 border-violet-500/30 dark:text-violet-300 dark:bg-violet-500/15',
  sky: 'bg-sky-500/12 text-sky-700 border-sky-500/30 dark:text-sky-300 dark:bg-sky-500/15',
  neutral:
    'bg-slate-500/10 text-slate-600 border-slate-500/20 dark:text-slate-300 dark:bg-slate-500/15',
};

const DOT_CLASSES: Record<SemanticTone, string> = {
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  indigo: 'bg-indigo-500',
  violet: 'bg-violet-500',
  sky: 'bg-sky-500',
  neutral: 'bg-slate-400',
};

export function SemanticBadge({
  tone = 'neutral',
  dot = false,
  title,
  className,
  children,
}: {
  tone?: SemanticTone;
  dot?: boolean;
  title?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] font-medium leading-tight',
        TONE_CLASSES[tone],
        className,
      )}
    >
      {dot && <span className={cn('h-1.5 w-1.5 rounded-full', DOT_CLASSES[tone])} />}
      {children}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Hardware-style Switch (Radix Switch: Emerald ON / Zinc OFF)
// ---------------------------------------------------------------------------

export function V3Switch({
  checked,
  onCheckedChange,
  disabled,
  label,
  ariaLabel,
  id,
}: {
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  disabled?: boolean;
  label?: string;
  ariaLabel?: string;
  id?: string;
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        'inline-flex items-center gap-1.5 select-none',
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
      )}
    >
      <SwitchPrimitive.Root
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        aria-label={ariaLabel ?? label}
        className={cn(
          'relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500',
          checked ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700',
        )}
      >
        <SwitchPrimitive.Thumb
          className={cn(
            'block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform',
            checked ? 'translate-x-[15px]' : 'translate-x-[2px]',
          )}
        />
      </SwitchPrimitive.Root>
      {label && <span className="text-xs text-slate-700 dark:text-slate-200">{label}</span>}
    </label>
  );
}

// ---------------------------------------------------------------------------
// Accessible Modal Dialog (Radix Dialog)
// ---------------------------------------------------------------------------

export function V3Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  maxWidthClass = 'max-w-lg',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  maxWidthClass?: string;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px]" />
        <Dialog.Content
          className={cn(
            'fixed top-1/2 left-1/2 z-50 max-h-[88dvh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900',
            maxWidthClass,
          )}
        >
          <div className="panel-head">
            <Dialog.Title className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {title}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="关闭弹窗"
                className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </Dialog.Close>
          </div>
          {description && (
            <Dialog.Description className="px-4 pt-3 text-xs text-slate-500 dark:text-slate-400">
              {description}
            </Dialog.Description>
          )}
          <div className="p-4">{children}</div>
          {footer && (
            <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-4 py-2.5 dark:border-slate-800">
              {footer}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

// ---------------------------------------------------------------------------
// Accessible Action Dropdown Menu (Radix DropdownMenu)
// ---------------------------------------------------------------------------

export interface V3DropdownItem {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

export function V3Dropdown({
  label,
  trigger,
  items,
  variant = 'secondary',
  size = 'sm',
  align = 'end',
}: {
  label?: string;
  trigger?: ReactNode;
  items: readonly V3DropdownItem[];
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'xs' | 'sm';
  align?: 'start' | 'end';
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        {trigger ?? (
          <V3Button variant={variant} size={size}>
            <span>{label ?? '操作'}</span>
            <ChevronDown className="h-3 w-3 opacity-70" />
          </V3Button>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          sideOffset={4}
          className="z-50 min-w-[156px] rounded-lg border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          {items.map((item) => (
            <DropdownMenu.Item
              key={item.label}
              disabled={item.disabled}
              onSelect={item.onSelect}
              className={cn(
                'flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-xs outline-none select-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40',
                item.danger
                  ? 'text-rose-600 data-[highlighted]:bg-rose-500/10 dark:text-rose-400'
                  : 'text-slate-700 data-[highlighted]:bg-slate-100 dark:text-slate-200 dark:data-[highlighted]:bg-slate-800',
              )}
            >
              {item.icon}
              <span>{item.label}</span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

// ---------------------------------------------------------------------------
// Accessible Tabs (Radix Tabs)
// ---------------------------------------------------------------------------

export const V3Tabs = TabsPrimitive.Root;

export function V3TabsList({ className, ...props }: TabsPrimitive.TabsListProps) {
  return (
    <TabsPrimitive.List
      className={cn('inline-flex flex-wrap items-center gap-1', className)}
      {...props}
    />
  );
}

export function V3TabsTrigger({ className, ...props }: TabsPrimitive.TabsTriggerProps) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 data-[state=active]:bg-indigo-600 data-[state=active]:text-white dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 dark:data-[state=active]:bg-indigo-500',
        className,
      )}
      {...props}
    />
  );
}

export const V3TabsContent = TabsPrimitive.Content;

// ---------------------------------------------------------------------------
// 4-Bar Latency Signal Indicator
// ---------------------------------------------------------------------------

export function SignalBars({ alive, latencyMs }: { alive?: boolean; latencyMs?: number | null }) {
  if (alive === false) {
    return (
      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-rose-600 dark:text-rose-400">
        <span>✕ 离线</span>
      </span>
    );
  }
  if (latencyMs === undefined || latencyMs === null) {
    return (
      <SemanticBadge tone={alive ? 'emerald' : 'neutral'}>
        {alive ? '在线 · 无延迟数据' : '未测活'}
      </SemanticBadge>
    );
  }

  const level = latencyMs < 80 ? 4 : latencyMs < 150 ? 3 : latencyMs < 300 ? 2 : 1;
  const toneClass =
    latencyMs < 80
      ? 'text-emerald-600 dark:text-emerald-400'
      : latencyMs <= 150
        ? 'text-sky-600 dark:text-sky-400'
        : 'text-amber-600 dark:text-amber-400';

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-mono text-[11px] font-medium tabular-nums',
        latencyMs < 80
          ? 'bg-emerald-500/10'
          : latencyMs <= 150
            ? 'bg-sky-500/10'
            : 'bg-amber-500/10',
        toneClass,
      )}
    >
      <svg width="14" height="12" viewBox="0 0 14 12" aria-hidden="true" className="shrink-0">
        {[0, 1, 2, 3].map((i) => (
          <rect
            key={i}
            x={i * 3.5}
            y={9 - i * 2.5}
            width="2.5"
            height={3 + i * 2.5}
            rx="0.6"
            fill="currentColor"
            opacity={i < level ? 1 : 0.22}
          />
        ))}
      </svg>
      <span>{latencyMs}ms</span>
    </span>
  );
}
