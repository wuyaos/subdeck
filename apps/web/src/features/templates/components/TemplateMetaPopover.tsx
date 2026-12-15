import { Button, Input } from '@/components/ui/Primitives';

export function TemplateMetaPopover({
  draftName,
  draftDesc,
  setDraftName,
  setDraftDesc,
  setDirty,
  onClose,
}: {
  draftName: string;
  draftDesc: string;
  setDraftName: (v: string) => void;
  setDraftDesc: (v: string) => void;
  setDirty: (v: boolean) => void;
  onClose: () => void;
}) {
  return (
    <div className="absolute top-10 left-0 z-30 w-72 space-y-2 rounded-xl border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900">
      <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
        编辑模板名称与说明
      </div>
      <Input
        value={draftName}
        onChange={(e) => {
          setDraftName(e.target.value);
          setDirty(true);
        }}
        placeholder="模板名称"
      />
      <Input
        value={draftDesc}
        onChange={(e) => {
          setDraftDesc(e.target.value);
          setDirty(true);
        }}
        placeholder="简短描述适用场景"
      />
      <div className="flex justify-end">
        <Button size="xs" onClick={onClose}>
          完成
        </Button>
      </div>
    </div>
  );
}
