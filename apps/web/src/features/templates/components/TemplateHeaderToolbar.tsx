import { Download, Upload } from 'lucide-react';
import { Button } from '@/components/ui/Primitives';
import type { TemplateEditorActions } from '../hooks/useTemplateEditorActions';

/**
 * 页面标题行：自 TemplatesPage.tsx 原样搬移，按钮文案与回调体逐字未改。
 */
export function TemplateHeaderToolbar({
  selectedId,
  onImportClick,
  handleExport,
}: {
  selectedId: string | null;
  onImportClick: () => void;
  handleExport: TemplateEditorActions['handleExport'];
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          策略模板工坊
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          零正则可视化编排节点清洗、策略组、链式代理、分流规则与防泄漏 DNS
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={onImportClick}>
          <Upload className="h-3.5 w-3.5" /> 导入模板 (JSON/YAML)
        </Button>
        {selectedId && (
          <>
            <Button variant="outline" size="sm" onClick={() => handleExport('yaml')}>
              <Download className="h-3.5 w-3.5" /> 导出 YAML
            </Button>
            <Button variant="outline" size="sm" onClick={() => handleExport('json')}>
              <Download className="h-3.5 w-3.5" /> 导出 JSON
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
