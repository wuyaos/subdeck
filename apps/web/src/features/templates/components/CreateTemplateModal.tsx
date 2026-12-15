import type { TemplateIRv1, TemplateSummaryDto } from '@subdeck/shared';
import { Button, FieldLabel, Input, Modal, Select, Textarea } from '@/components/ui/Primitives';
import type { TemplateEditorActions } from '../hooks/useTemplateEditorActions';

/**
 * 内置预设写时克隆（Fork-on-Edit）弹窗 + 导入模板弹窗：自 TemplatesPage.tsx 原样搬移。
 * 文案、按钮与回调体逐字保持，仅 setter 闭合绑定改为显式入参。
 */
export function CreateTemplateModal(props: {
  forkPromptOpen: boolean;
  onCloseForkPrompt: () => void;
  onCloneFinished: () => void;
  currentMeta: TemplateSummaryDto | null;
  pendingForkIr: TemplateIRv1 | null;
  forkCreateMutation: TemplateEditorActions['forkCreateMutation'];
  cloneMutation: TemplateEditorActions['cloneMutation'];
}) {
  const {
    forkPromptOpen,
    onCloseForkPrompt,
    onCloneFinished,
    currentMeta,
    pendingForkIr,
    forkCreateMutation,
    cloneMutation,
  } = props;
  return (
    <Modal
      open={forkPromptOpen}
      onClose={onCloseForkPrompt}
      title="内置预设写时克隆 (Fork-on-Edit)"
      maxWidth="max-w-md"
    >
      <div className="space-y-4">
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          内置预设 <span className="font-semibold">{currentMeta?.name}</span>{' '}
          不可直接覆盖，是否立即克隆为新模板并应用刚才的修改？
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onCloseForkPrompt}>
            取消
          </Button>
          <Button
            size="sm"
            loading={forkCreateMutation.isPending || cloneMutation.isPending}
            onClick={() => {
              if (!currentMeta) return;
              if (pendingForkIr) {
                forkCreateMutation.mutate({
                  name: `${currentMeta.name} (自定义)`,
                  description: currentMeta.description,
                  ir: pendingForkIr,
                });
              } else {
                cloneMutation.mutate(
                  { id: currentMeta.id, name: `${currentMeta.name} (自定义)` },
                  { onSuccess: () => onCloneFinished() },
                );
              }
            }}
          >
            立即克隆并应用修改
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** 导入模板（JSON / YAML）弹窗：自 TemplatesPage.tsx 原样搬移。 */
export function ImportTemplateModal({
  importOpen,
  onCloseImport,
  importName,
  setImportName,
  importFormat,
  setImportFormat,
  importContent,
  setImportContent,
  importMutation,
}: {
  importOpen: boolean;
  onCloseImport: () => void;
  importName: string;
  setImportName: (value: string) => void;
  importFormat: 'auto' | 'json' | 'yaml';
  setImportFormat: (value: 'auto' | 'json' | 'yaml') => void;
  importContent: string;
  setImportContent: (value: string) => void;
  importMutation: TemplateEditorActions['importMutation'];
}) {
  return (
    <Modal
      open={importOpen}
      onClose={onCloseImport}
      title="导入模板 (JSON / YAML)"
      subtitle="支持 SubDeck 导出的脱敏 TemplateIRv1 文件，自动校验并剥离敏感字段"
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label="模板名称覆盖 (可选)">
            <Input
              value={importName}
              onChange={(e) => setImportName(e.target.value)}
              placeholder="留空则使用模板内名称"
            />
          </FieldLabel>
          <FieldLabel label="格式">
            <Select
              value={importFormat}
              onChange={(e) => setImportFormat(e.target.value as 'auto' | 'json' | 'yaml')}
            >
              <option value="auto">自动识别 (JSON / YAML)</option>
              <option value="yaml">YAML</option>
              <option value="json">JSON</option>
            </Select>
          </FieldLabel>
        </div>

        <FieldLabel label="上传文件或粘贴模板文本">
          <input
            type="file"
            accept=".json,.yaml,.yml"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) {
                setImportContent(await file.text());
              }
            }}
            className="mb-2 block text-xs text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-200 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100 dark:text-slate-400 dark:file:border-slate-700 dark:file:bg-slate-800 dark:file:text-slate-200 dark:hover:file:bg-slate-700"
          />
          <Textarea
            rows={10}
            value={importContent}
            onChange={(e) => setImportContent(e.target.value)}
            placeholder="在此粘贴 TemplateIRv1 JSON 或 YAML 内容..."
            className="font-mono text-xs"
          />
        </FieldLabel>

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <Button variant="outline" onClick={onCloseImport}>
            取消
          </Button>
          <Button
            loading={importMutation.isPending}
            disabled={!importContent.trim()}
            onClick={() => importMutation.mutate()}
          >
            导入模板
          </Button>
        </div>
      </div>
    </Modal>
  );
}
