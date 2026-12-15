import { ArrowLeft, ArrowRight } from 'lucide-react';

export type RenameBlockKey =
  'flag' | 'source' | 'region' | 'index' | 'multiplier' | 'line_tags' | 'badges';

export const DEFAULT_CUSTOM_BLOCKS: RenameBlockKey[] = [
  'flag',
  'source',
  'region',
  'index',
  'multiplier',
  'line_tags',
  'badges',
];

const BLOCK_LABELS: Record<RenameBlockKey, string> = {
  flag: '国旗',
  source: '来源',
  region: '地区',
  index: '序号',
  multiplier: '倍率',
  line_tags: '线路标签',
  badges: '体检徽章',
};

/** 自定义积木顺序与开关编辑器（仅 preset === 'custom' 时展示）。 */
export function CustomBlocksPicker({
  blocks,
  disabled,
  onChange,
}: {
  blocks: readonly RenameBlockKey[];
  disabled: boolean;
  onChange: (next: RenameBlockKey[]) => void;
}) {
  const active = blocks.length > 0 ? [...blocks] : [...DEFAULT_CUSTOM_BLOCKS];
  const inactive = DEFAULT_CUSTOM_BLOCKS.filter((k) => !active.includes(k));

  const toggle = (key: RenameBlockKey) => {
    if (disabled) return;
    if (active.includes(key)) {
      if (active.length <= 1) return;
      onChange(active.filter((k) => k !== key));
    } else {
      onChange([...active, key]);
    }
  };

  const move = (idx: number, delta: -1 | 1) => {
    if (disabled) return;
    const target = idx + delta;
    if (target < 0 || target >= active.length) return;
    const next = [...active];
    const [moved] = next.splice(idx, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    onChange(next);
  };

  return (
    <div className="mb-4 space-y-2 rounded-xl border border-indigo-200/70 bg-white/80 p-3 dark:border-indigo-800/50 dark:bg-slate-900/60">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-slate-700 dark:text-slate-200">
          自定义积木顺序（点击开关，左右箭头调整顺序）
        </span>
        <span className="text-[11px] text-slate-400">以 · 连接</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {active.map((key, idx) => (
          <div
            key={key}
            className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-indigo-50 px-2 py-1 text-xs font-medium text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
          >
            <button
              type="button"
              disabled={disabled || idx === 0}
              onClick={() => move(idx, -1)}
              className="cursor-pointer disabled:opacity-30"
              title="左移"
            >
              <ArrowLeft className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={disabled || active.length <= 1}
              onClick={() => toggle(key)}
              className="cursor-pointer"
              title="点击隐藏该积木"
            >
              {BLOCK_LABELS[key]}
            </button>
            <button
              type="button"
              disabled={disabled || idx === active.length - 1}
              onClick={() => move(idx, 1)}
              className="cursor-pointer disabled:opacity-30"
              title="右移"
            >
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        ))}
        {inactive.map((key) => (
          <button
            key={key}
            type="button"
            disabled={disabled}
            onClick={() => toggle(key)}
            className="cursor-pointer rounded-md border border-dashed border-slate-300 px-2 py-1 text-xs text-slate-400 hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:text-slate-500"
            title="点击启用该积木"
          >
            + {BLOCK_LABELS[key]}
          </button>
        ))}
      </div>
    </div>
  );
}
