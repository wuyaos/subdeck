import { Search, Upload } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

/** 规则集弹窗顶部的模式切换条（内置规则库 / 手动导入），JSX 自 RuleCatalogModal 原样抽离。 */
export function CatalogCategoryTabs({
  modalTab,
  setModalTab,
  catalogCount,
}: {
  modalTab: 'catalog' | 'import';
  setModalTab: Dispatch<SetStateAction<'catalog' | 'import'>>;
  catalogCount: number;
}) {
  return (
    <>
      {/* Top Modal Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setModalTab('catalog')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              modalTab === 'catalog'
                ? 'bg-white text-indigo-600 shadow-2xs dark:bg-slate-900 dark:text-indigo-400'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            }`}
          >
            <Search className="h-3.5 w-3.5" /> 内置规则库 ({catalogCount})
          </button>
          <button
            type="button"
            onClick={() => setModalTab('import')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              modalTab === 'import'
                ? 'bg-white text-indigo-600 shadow-2xs dark:bg-slate-900 dark:text-indigo-400'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            }`}
          >
            <Upload className="h-3.5 w-3.5" /> 手动导入规则集 (URL / 文件)
          </button>
        </div>
      </div>
    </>
  );
}
