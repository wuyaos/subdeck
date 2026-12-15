import type { NodePipeline, TemplateIRv1 } from '@subdeck/shared';
import { AdvancedSection } from './pipeline-advanced-section';
import { FiltersSection } from './pipeline-filters-section';
import { RenameSection } from './pipeline-rename-section';
import { SandboxPanel } from './sandbox-panel';
import { usePipelineSandbox } from './use-pipeline-sandbox';

/** 模板编辑页的节点流水线 Tab（组合层：左编辑区 + 右沙盒）。 */
export function NodePipelineTab({
  ir,
  readOnly,
  inspectorOpen = false,
  onChange,
}: {
  ir: TemplateIRv1;
  readOnly: boolean;
  inspectorOpen?: boolean;
  onChange: (next: TemplateIRv1) => void;
}) {
  const pipeline = ir.nodePipeline;
  const sandbox = usePipelineSandbox(pipeline);

  const update = (updater: (prev: NodePipeline) => NodePipeline) => {
    if (readOnly) return;
    onChange({ ...ir, nodePipeline: updater(ir.nodePipeline) });
  };

  return (
    <div
      className={`grid grid-cols-1 gap-4 ${inspectorOpen ? '2xl:grid-cols-12' : 'xl:grid-cols-12'}`}
    >
      <div className={`space-y-4 ${inspectorOpen ? '2xl:col-span-7' : 'xl:col-span-8'}`}>
        <FiltersSection pipeline={pipeline} readOnly={readOnly} update={update} />
        <RenameSection pipeline={pipeline} readOnly={readOnly} update={update} />
        <AdvancedSection pipeline={pipeline} readOnly={readOnly} update={update} />
      </div>

      {/* Right-side live browser sandbox */}
      <div className={inspectorOpen ? '2xl:col-span-5' : 'xl:col-span-4'}>
        <SandboxPanel sandbox={sandbox} />
      </div>
    </div>
  );
}
