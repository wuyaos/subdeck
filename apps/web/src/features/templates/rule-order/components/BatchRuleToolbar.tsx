import { Search } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { Input, Select } from '@/components/ui/Primitives';

/** 规则顺序面板的搜索 + 目标策略筛选工具栏，JSX 自 RuleOrderPanel 原样抽离。 */
export function BatchRuleToolbar({
  searchText,
  setSearchText,
  targetFilter,
  setTargetFilter,
  targetOptions,
}: {
  searchText: string;
  setSearchText: Dispatch<SetStateAction<string>>;
  targetFilter: string;
  setTargetFilter: Dispatch<SetStateAction<string>>;
  targetOptions: Array<{ value: string; label: string }>;
}) {
  return (
    <>
      {/* Search & Target Filter */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <Input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="搜索规则集名称、域名或 IP..."
            className="pl-9"
          />
        </div>
        <Select
          value={targetFilter}
          onChange={(e) => setTargetFilter(e.target.value)}
          className="w-56"
        >
          <option value="all">全部目标策略</option>
          {targetOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </Select>
      </div>
    </>
  );
}
