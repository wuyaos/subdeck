import type { TemplateIRv1 } from '@subdeck/shared';
import { type Dispatch, type SetStateAction, useState } from 'react';
import { DnsTab } from '../DnsTab';
import { OverridesTab } from '../OverridesTab';
import { NodePipelineTab } from '../pipeline-sandbox';
import { StrategyRoutingTab } from '../strategy-routing';
import type { VisualInspectorIntent } from '../strategy-routing/StrategyRoutingTab';
import { ClientVisualGraph } from '../visual-graph';
import { TemplateIrYamlEditor } from './TemplateIrYamlEditor';
import type { WorkbenchTab } from './TemplateWorkbenchBar';

/**
 * 跨 Tab 统一双栏工作台：
 * - 左栏始终处于同一固定 Grid 子节点位置，避免开关 inspectorOpen 导致输入框失焦重挂载；
 * - 右栏全局唯一 ClientVisualGraph 常驻，杜绝重复 /preview 请求。
 */
export function TemplateEditorTabs({
  activeTab,
  setActiveTab,
  draftIr,
  selectedId,
  selectedGroupId,
  setSelectedGroupId,
  onIrChange,
  onYamlIrChange,
  inspectorOpen,
  irYamlDraft,
  setIrYamlDraft,
  irYamlError,
  setIrYamlError,
  isReadOnly = false,
  onRequestClone,
}: {
  activeTab: WorkbenchTab;
  setActiveTab: Dispatch<SetStateAction<WorkbenchTab>>;
  draftIr: TemplateIRv1;
  selectedId: string | null;
  selectedGroupId: string | null;
  setSelectedGroupId: Dispatch<SetStateAction<string | null>>;
  onIrChange: (ir: TemplateIRv1) => void;
  onYamlIrChange?: (ir: TemplateIRv1) => void;
  inspectorOpen: boolean;
  irYamlDraft: string;
  setIrYamlDraft: (v: string) => void;
  irYamlError: string | null;
  setIrYamlError: (v: string | null) => void;
  isReadOnly?: boolean;
  onRequestClone?: () => void;
}) {
  const [strategyEditorKey, setStrategyEditorKey] = useState<string | null>(null);
  const [hoveredRuleTargetGroupId, setHoveredRuleTargetGroupId] = useState<string | null>(null);
  const [visualIntent, setVisualIntent] = useState<VisualInspectorIntent | null>(null);

  const handleReorderGroups = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    const fromIdx = draftIr.groups.findIndex((g) => g.id === fromId);
    const toIdx = draftIr.groups.findIndex((g) => g.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;
    const arr = [...draftIr.groups];
    const [moved] = arr.splice(fromIdx, 1);
    if (!moved) return;
    arr.splice(toIdx, 0, moved);
    onIrChange({ ...draftIr, groups: arr });
  };

  return (
    <div className="space-y-3">
      {isReadOnly && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-3 py-1.5 text-[11px] text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          <span>内置只读预设 · 修改任意配置将自动引导另存为个人副本</span>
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

      <div
        className={`grid items-start gap-3 ${
          inspectorOpen ? 'grid-cols-1 xl:grid-cols-[minmax(0,1fr)_440px]' : 'grid-cols-1'
        }`}
      >
        <div className="min-w-0">
          {activeTab === 'yaml' && (
            <TemplateIrYamlEditor
              irYamlDraft={irYamlDraft}
              setIrYamlDraft={setIrYamlDraft}
              irYamlError={irYamlError}
              setIrYamlError={setIrYamlError}
              isReadOnly={isReadOnly}
              onDraftIrChange={onYamlIrChange ?? onIrChange}
            />
          )}
          {activeTab === 'pipeline' && (
            <NodePipelineTab
              ir={draftIr}
              readOnly={false}
              inspectorOpen={inspectorOpen}
              onChange={onIrChange}
            />
          )}
          {activeTab === 'strategy' && (
            <StrategyRoutingTab
              templateId={selectedId}
              ir={draftIr}
              readOnly={false}
              selectedGroupId={selectedGroupId}
              onSelectGroupId={setSelectedGroupId}
              onChange={onIrChange}
              visualIntent={visualIntent}
              onSyncEditorKey={setStrategyEditorKey}
              onHoverRuleTargetGroupId={setHoveredRuleTargetGroupId}
            />
          )}
          {activeTab === 'dns' && <DnsTab ir={draftIr} readOnly={false} onChange={onIrChange} />}
          {activeTab === 'overrides' && (
            <OverridesTab ir={draftIr} readOnly={false} onChange={onIrChange} />
          )}
        </div>

        {inspectorOpen && (
          <div className="min-w-0 xl:sticky xl:top-14">
            <ClientVisualGraph
              templateId={selectedId}
              ir={draftIr}
              readOnly={false}
              selectedEditorKey={
                activeTab === 'strategy'
                  ? strategyEditorKey
                  : selectedGroupId
                    ? `group:${selectedGroupId}`
                    : null
              }
              highlightedGroupId={activeTab === 'strategy' ? hoveredRuleTargetGroupId : null}
              onSelectEditorItem={(kind, id) => {
                if (kind === 'group') setSelectedGroupId(id);
                setStrategyEditorKey(`${kind}:${id}`);
                setVisualIntent((prev) => ({
                  seq: (prev?.seq ?? 0) + 1,
                  action: { type: 'select', kind, id },
                }));
                if (activeTab !== 'strategy') setActiveTab('strategy');
              }}
              onReorderNormalGroups={handleReorderGroups}
              onOpenRuleCatalogForTarget={(target) => {
                setVisualIntent((prev) => ({
                  seq: (prev?.seq ?? 0) + 1,
                  action: { type: 'open-catalog', target },
                }));
                if (activeTab !== 'strategy') setActiveTab('strategy');
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
