import type { RuleSetCategory } from '@subdeck/shared';
import { FileText, Globe, Plus } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { Button, FieldLabel, Input, Select, Switch } from '@/components/ui/Primitives';
import { CATEGORY_LABELS } from '../../strategy-utils';
import { InlineImportFields, UrlImportFields } from './CustomImportFields';

/** 手动导入规则集面板：模式切换 / 公共字段 / URL 或内联表单 / 底部操作条，JSX 自 RuleCatalogModal 原样抽离。 */
export function CustomRulesetForm({
  importMode,
  setImportMode,
  customName,
  setCustomName,
  customCategory,
  setCustomCategory,
  customTargetVal,
  setCustomTargetVal,
  customNoResolve,
  setCustomNoResolve,
  mihomoUrl,
  setMihomoUrl,
  mihomoBehavior,
  setMihomoBehavior,
  mihomoFormat,
  setMihomoFormat,
  singboxUrl,
  setSingboxUrl,
  singboxFormat,
  setSingboxFormat,
  inlineText,
  setInlineText,
  parsedInlineRules,
  targetOptions,
  readOnly,
  onClose,
  onImport,
}: {
  importMode: 'url' | 'inline';
  setImportMode: Dispatch<SetStateAction<'url' | 'inline'>>;
  customName: string;
  setCustomName: Dispatch<SetStateAction<string>>;
  customCategory: RuleSetCategory;
  setCustomCategory: Dispatch<SetStateAction<RuleSetCategory>>;
  customTargetVal: string;
  setCustomTargetVal: Dispatch<SetStateAction<string>>;
  customNoResolve: boolean;
  setCustomNoResolve: Dispatch<SetStateAction<boolean>>;
  mihomoUrl: string;
  setMihomoUrl: Dispatch<SetStateAction<string>>;
  mihomoBehavior: 'classical' | 'domain' | 'ipcidr';
  setMihomoBehavior: Dispatch<SetStateAction<'classical' | 'domain' | 'ipcidr'>>;
  mihomoFormat: 'yaml' | 'text' | 'mrs';
  setMihomoFormat: Dispatch<SetStateAction<'yaml' | 'text' | 'mrs'>>;
  singboxUrl: string;
  setSingboxUrl: Dispatch<SetStateAction<string>>;
  singboxFormat: 'binary' | 'source';
  setSingboxFormat: Dispatch<SetStateAction<'binary' | 'source'>>;
  inlineText: string;
  setInlineText: Dispatch<SetStateAction<string>>;
  parsedInlineRules: string[];
  targetOptions: Array<{ value: string; label: string }>;
  readOnly: boolean;
  onClose: () => void;
  onImport: () => void;
}) {
  return (
    <div className="space-y-4">
      {/* Import Mode Switch */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setImportMode('url')}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
            importMode === 'url'
              ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-950/50 dark:text-indigo-300'
              : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <Globe className="h-3.5 w-3.5" /> 远程 URL 规则集 (Mihomo / Sing-box)
        </button>
        <button
          type="button"
          onClick={() => setImportMode('inline')}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
            importMode === 'inline'
              ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-950/50 dark:text-indigo-300'
              : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <FileText className="h-3.5 w-3.5" /> 上传或粘贴规则文本 (全客户端通用)
        </button>
      </div>

      {/* Common Fields */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <FieldLabel label="规则集名称">
          <Input
            disabled={readOnly}
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder="例如：公司内网 / 自定义游戏加速"
          />
        </FieldLabel>
        <FieldLabel label="分类标签">
          <Select
            disabled={readOnly}
            value={customCategory}
            onChange={(e) => setCustomCategory(e.target.value as RuleSetCategory)}
          >
            {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </FieldLabel>
        <FieldLabel label="命中后指向策略">
          <Select
            disabled={readOnly}
            value={customTargetVal}
            onChange={(e) => setCustomTargetVal(e.target.value)}
          >
            {targetOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        </FieldLabel>
      </div>

      {importMode === 'url' ? (
        <UrlImportFields
          readOnly={readOnly}
          mihomoUrl={mihomoUrl}
          setMihomoUrl={setMihomoUrl}
          mihomoBehavior={mihomoBehavior}
          setMihomoBehavior={setMihomoBehavior}
          mihomoFormat={mihomoFormat}
          setMihomoFormat={setMihomoFormat}
          singboxUrl={singboxUrl}
          setSingboxUrl={setSingboxUrl}
          singboxFormat={singboxFormat}
          setSingboxFormat={setSingboxFormat}
        />
      ) : (
        <InlineImportFields
          readOnly={readOnly}
          inlineText={inlineText}
          setInlineText={setInlineText}
          parsedInlineRules={parsedInlineRules}
          customName={customName}
          setCustomName={setCustomName}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
        <Switch
          disabled={readOnly}
          checked={customNoResolve}
          onChange={setCustomNoResolve}
          label="附加 no-resolve 参数 (避免 IP 规则触发本地 DNS 解析)"
        />
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button disabled={readOnly} onClick={onImport}>
            <Plus className="h-3.5 w-3.5" /> 导入规则集并置顶
          </Button>
        </div>
      </div>
    </div>
  );
}
