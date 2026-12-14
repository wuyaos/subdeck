import { derivePluginOptionGroups, derivePluginOptions } from '../lib/catalog-options';

export interface PluginCatalogPickerProps {
  selectedIds: readonly string[];
  onToggle: (pluginId: string) => void;
  disabled?: boolean;
  /** `true` 按维度分组展示（定时抽屉）；缺省平铺（看板工具栏）。 */
  grouped?: boolean;
}

const chipCls = (active: boolean) =>
  `cursor-pointer rounded-lg border px-2.5 py-1 text-xs transition-colors ${
    active
      ? 'border-indigo-500 bg-indigo-600 text-white'
      : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
  }`;

/**
 * 插件多选器：选项完全由 `PROBE_PLUGIN_CATALOG` 目录派生（见 lib/catalog-options），
 * 不维护任何本地插件清单。看板「检测项」与定时抽屉「默认启用插件集」共用。
 */
export function PluginCatalogPicker({
  selectedIds,
  onToggle,
  disabled = false,
  grouped = false,
}: PluginCatalogPickerProps) {
  if (grouped) {
    return (
      <div className="space-y-2.5">
        {derivePluginOptionGroups().map((g) => (
          <div key={g.dimensionId}>
            <div className="mb-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
              {g.dimensionLabel}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {g.plugins.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => onToggle(p.id)}
                  className={chipCls(selectedIds.includes(p.id))}
                >
                  {p.name} ({p.badge})
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {derivePluginOptions().map((p) => (
        <button
          key={p.id}
          type="button"
          disabled={disabled}
          onClick={() => onToggle(p.id)}
          className={chipCls(selectedIds.includes(p.id))}
        >
          {p.name} ({p.badge})
        </button>
      ))}
    </div>
  );
}
