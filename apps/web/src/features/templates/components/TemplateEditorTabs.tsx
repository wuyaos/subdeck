import type { TemplateIRv1 } from '@subdeck/shared';
import { Filter, Layers, Shield, Sliders } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { DnsTab } from '../DnsTab';
import { OverridesTab } from '../OverridesTab';
import { NodePipelineTab } from '../pipeline-sandbox';
import { StrategyRoutingTab } from '../strategy-routing';

type EditorTab = 'pipeline' | 'strategy' | 'dns' | 'overrides';

/**
 * 可视化编辑器 Tab 栏与四个 tab 内容区：自 TemplatesPage.tsx 原样搬移。
 * tab 文案、图标、激活样式与各 tab 的 props 接线逐字保持。
 */
export function TemplateEditorTabs({
  activeTab,
  setActiveTab,
  draftIr,
  selectedId,
  selectedGroupId,
  setSelectedGroupId,
  onIrChange,
  isReadOnly = false,
  onRequestClone,
}: {
  activeTab: EditorTab;
  setActiveTab: Dispatch<SetStateAction<EditorTab>>;
  draftIr: TemplateIRv1;
  selectedId: string | null;
  selectedGroupId: string | null;
  setSelectedGroupId: Dispatch<SetStateAction<string | null>>;
  onIrChange: (ir: TemplateIRv1) => void;
  isReadOnly?: boolean;
  onRequestClone?: () => void;
}) {
  const editorTabs: Array<{
    id: EditorTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'pipeline', label: '1. 节点清洗', icon: Filter },
    { id: 'strategy', label: '2. 策略与分流', icon: Layers },
    { id: 'dns', label: '3. DNS 与防泄漏', icon: Shield },
    { id: 'overrides', label: '4. 客户端与高级覆写', icon: Sliders },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap gap-1.5">
          {editorTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
        {isReadOnly && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-2.5 py-1 text-[11px] text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
            <span>内置只读预设 · 修改自动另存副本</span>
            {onRequestClone && (
              <button
                type="button"
                onClick={onRequestClone}
                className="cursor-pointer rounded-md bg-amber-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-amber-700 dark:bg-amber-500 dark:hover:bg-amber-600"
              >
                立即克隆
              </button>
            )}
          </div>
        )}
      </div>

      {activeTab === 'pipeline' && (
        <NodePipelineTab ir={draftIr} readOnly={false} onChange={onIrChange} />
      )}
      {activeTab === 'strategy' && (
        <StrategyRoutingTab
          templateId={selectedId}
          ir={draftIr}
          readOnly={false}
          selectedGroupId={selectedGroupId}
          onSelectGroupId={setSelectedGroupId}
          onChange={onIrChange}
        />
      )}
      {activeTab === 'dns' && <DnsTab ir={draftIr} readOnly={false} onChange={onIrChange} />}
      {activeTab === 'overrides' && (
        <OverridesTab ir={draftIr} readOnly={false} onChange={onIrChange} />
      )}
    </div>
  );
}
