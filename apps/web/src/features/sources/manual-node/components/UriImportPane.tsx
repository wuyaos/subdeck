import type { SourceSummaryDto } from '@subdeck/shared';
import type { UseMutationResult } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import type { api } from '@/api/client';
import { Button, FieldLabel, Input, Modal, Select, Textarea } from '@/components/ui/Primitives';

interface UriImportPaneProps {
  open: boolean;
  onClose: () => void;
  sources: SourceSummaryDto[];
  importInput: string;
  setImportInput: Dispatch<SetStateAction<string>>;
  importTags: string;
  setImportTags: Dispatch<SetStateAction<string>>;
  importSourceId: string;
  setImportSourceId: Dispatch<SetStateAction<string>>;
  importUriMutation: UseMutationResult<
    Awaited<ReturnType<typeof api.importManualNodesUri>>,
    Error,
    void
  >;
}

export function UriImportPane({
  open,
  onClose,
  sources,
  importInput,
  setImportInput,
  importTags,
  setImportTags,
  importSourceId,
  setImportSourceId,
  importUriMutation,
}: UriImportPaneProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="批量导入自建节点"
      subtitle="直接粘贴 vless:// / vmess:// / trojan:// / ss:// / hy2:// / tuic:// / wg://、Base64 或 Clash YAML proxies 片段"
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        <FieldLabel label="节点内容">
          <Textarea
            rows={9}
            value={importInput}
            onChange={(e) => setImportInput(e.target.value)}
            placeholder={`vless://uuid@example.com:443?security=reality&pbk=...#🇯🇵 日本节点\nhy2://password@example.com:443?sni=example.com#🇺🇸 美国节点`}
            className="font-mono text-xs"
          />
        </FieldLabel>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label="归属合集 (可选)">
            <Select value={importSourceId} onChange={(e) => setImportSourceId(e.target.value)}>
              <option value="">默认自建池</option>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </FieldLabel>
          <FieldLabel label="统一添加标签 (逗号分隔)">
            <Input
              value={importTags}
              onChange={(e) => setImportTags(e.target.value)}
              placeholder="自建, 落地"
            />
          </FieldLabel>
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <Button variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button
            loading={importUriMutation.isPending}
            disabled={!importInput.trim()}
            onClick={() => importUriMutation.mutate()}
          >
            <Upload className="h-3.5 w-3.5" /> 立即解析并导入
          </Button>
        </div>
      </div>
    </Modal>
  );
}
