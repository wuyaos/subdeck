import type { TemplateIRv1 } from '@subdeck/shared';
import { TemplateIRv1Schema } from '@subdeck/shared';
import yaml from 'yaml';
import { LazyYamlEditor } from '@/components/ui/LazyYamlEditor';
import { Badge, Card } from '@/components/ui/Primitives';

/**
 * TemplateIR v1 YAML 源码编辑器卡片：自 TemplatesPage.tsx 原样搬移。
 * onChange 内的解析/Schema 校验逻辑逐字保持，仅 setter 闭合绑定改为显式入参。
 */
export function TemplateIrYamlEditor({
  irYamlDraft,
  setIrYamlDraft,
  irYamlError,
  setIrYamlError,
  isReadOnly,
  onDraftIrChange,
}: {
  irYamlDraft: string;
  setIrYamlDraft: (value: string) => void;
  irYamlError: string | null;
  setIrYamlError: (value: string | null) => void;
  isReadOnly: boolean;
  onDraftIrChange: (ir: TemplateIRv1) => void;
}) {
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center justify-between">
        <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
          TemplateIR v1 YAML 源码编辑器（实时 Schema 校验）
        </div>
        {irYamlError ? (
          <Badge tone="rose">校验未通过</Badge>
        ) : (
          <Badge tone="emerald">Schema 有效</Badge>
        )}
      </div>
      <LazyYamlEditor
        value={irYamlDraft}
        readOnly={isReadOnly}
        minHeight="480px"
        onChange={(val) => {
          setIrYamlDraft(val);
          try {
            const raw = yaml.parse(val);
            const parsed = TemplateIRv1Schema.safeParse(raw);
            if (!parsed.success) {
              setIrYamlError(
                parsed.error.issues
                  .slice(0, 3)
                  .map((i) => `${i.path.join('.') || 'ir'}: ${i.message}`)
                  .join('；'),
              );
            } else {
              setIrYamlError(null);
              onDraftIrChange(parsed.data);
            }
          } catch (err) {
            setIrYamlError(err instanceof Error ? err.message : 'YAML 解析错误');
          }
        }}
      />
      {irYamlError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
          {irYamlError}
        </div>
      )}
    </Card>
  );
}
