import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { ApiError, api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { Button, FieldLabel, Input, Modal, Select, Switch } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import type { SourceFormState } from '../hooks/useSourcesActions';

const UA_PRESETS = [
  { label: 'Clash Verge (默认)', value: 'clash-verge/v2.2.3' },
  { label: 'Mihomo / Clash Meta', value: 'mihomo/1.19.0' },
  { label: 'Sing-box 1.12', value: 'sing-box/1.12.0' },
  { label: 'Shadowrocket', value: 'Shadowrocket/2100 CFNetwork/1494' },
];

interface SourceFormModalProps {
  open: boolean;
  onClose: () => void;
  editingSourceId: string | null;
  sourceForm: SourceFormState;
  setSourceForm: Dispatch<SetStateAction<SourceFormState>>;
  setSourceModalOpen: Dispatch<SetStateAction<boolean>>;
}

export function SourceFormModal({
  open,
  onClose,
  editingSourceId,
  sourceForm,
  setSourceForm,
  setSourceModalOpen,
}: SourceFormModalProps) {
  const qc = useQueryClient();
  const toast = useToast();

  const saveSourceMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: sourceForm.name.trim(),
        kind: sourceForm.kind,
        ...(sourceForm.kind === 'subscription' && sourceForm.url.trim()
          ? { url: sourceForm.url.trim() }
          : {}),
        customUserAgent: sourceForm.customUserAgent.trim() || null,
        useUpstreamProxy: sourceForm.useUpstreamProxy,
        prefixTag: sourceForm.prefixTag.trim() || null,
        syncIntervalMin: Number(sourceForm.syncIntervalMin) || 360,
        sortOrder: 0,
        enabled: sourceForm.enabled,
      };
      if (editingSourceId) {
        return api.updateSource(editingSourceId, {
          ...payload,
          name: payload.name || undefined,
        });
      }
      return api.createSource(payload);
    },
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: queryKeys.sources.all() });
      setSourceModalOpen(false);
      toast.success(
        editingSourceId ? '订阅源已更新' : `订阅源「${saved.name}」已创建`,
        !editingSourceId && saved.nodeCount > 0
          ? `已自动同步 ${saved.nodeCount} 个节点`
          : undefined,
      );
    },
    onError: (err) =>
      toast.error('保存订阅源失败', err instanceof ApiError ? err.message : undefined),
  });

  const probeSourceMutation = useMutation({
    mutationFn: () =>
      api.probeSource({
        url: sourceForm.url.trim(),
        customUserAgent: sourceForm.customUserAgent.trim() || null,
        useUpstreamProxy: sourceForm.useUpstreamProxy,
      }),
    onSuccess: (res) => {
      setSourceForm((p) => ({
        ...p,
        name: res.name || p.name,
        syncIntervalMin: res.updateIntervalHours
          ? Math.min(43200, Math.max(5, res.updateIntervalHours * 60))
          : p.syncIntervalMin,
      }));
      const sourceLabelMap: Record<string, string> = {
        'profile-title': 'Profile-Title 响应头',
        'content-disposition': 'Content-Disposition 响应头',
        'url-fragment': 'URL 锚点',
        'url-param': 'URL 参数',
        hostname: '域名兜底',
      };
      toast.success(
        `已解析订阅名：${res.name}`,
        `来源: ${sourceLabelMap[res.nameSource] ?? res.nameSource}，格式 ${res.format}，共 ${res.nodeCount} 个节点`,
      );
    },
    onError: (err) =>
      toast.error('自动解析订阅名失败', err instanceof Error ? err.message : undefined),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingSourceId ? '编辑订阅源' : '添加订阅源'}
      subtitle="订阅 URL 使用 AES-256-GCM 加密存储"
    >
      <form
        id="source-form"
        onSubmit={(e) => {
          e.preventDefault();
          saveSourceMutation.mutate();
        }}
        className="space-y-4"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel
            label="名称"
            hint={
              sourceForm.kind === 'subscription' && !editingSourceId
                ? '留空保存也会自动解析'
                : undefined
            }
          >
            <div className="flex gap-1.5">
              <Input
                value={sourceForm.name}
                onChange={(e) => setSourceForm((p) => ({ ...p, name: e.target.value }))}
                placeholder={
                  sourceForm.kind === 'subscription'
                    ? '留空自动从订阅解析名称'
                    : '例如: 自建落地合集'
                }
                className="min-w-0 flex-1"
                required={sourceForm.kind === 'manual_collection' || Boolean(editingSourceId)}
              />
              {sourceForm.kind === 'subscription' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="shrink-0 whitespace-nowrap"
                  disabled={!sourceForm.url.trim()}
                  loading={probeSourceMutation.isPending}
                  onClick={() => probeSourceMutation.mutate()}
                  title="从订阅响应头或链接自动解析名称"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  自动解析
                </Button>
              )}
            </div>
          </FieldLabel>
          <FieldLabel label="类型">
            <Select
              value={sourceForm.kind}
              onChange={(e) =>
                setSourceForm((p) => ({
                  ...p,
                  kind: e.target.value as 'subscription' | 'manual_collection',
                }))
              }
            >
              <option value="subscription">远程机场订阅</option>
              <option value="manual_collection">自建节点合集</option>
            </Select>
          </FieldLabel>
        </div>

        {sourceForm.kind === 'subscription' && (
          <>
            <FieldLabel label="订阅地址 (URL)">
              <Input
                type="url"
                value={sourceForm.url}
                onChange={(e) => setSourceForm((p) => ({ ...p, url: e.target.value }))}
                onBlur={() => {
                  if (
                    !editingSourceId &&
                    !sourceForm.name.trim() &&
                    /^https?:\/\/\S+/i.test(sourceForm.url.trim()) &&
                    !probeSourceMutation.isPending
                  ) {
                    probeSourceMutation.mutate();
                  }
                }}
                placeholder="https://example.com/api/v1/client/subscribe?token=..."
                required={!editingSourceId}
              />
            </FieldLabel>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FieldLabel label="自定义 User-Agent" hint="留空使用系统默认">
                <Input
                  value={sourceForm.customUserAgent}
                  onChange={(e) =>
                    setSourceForm((p) => ({ ...p, customUserAgent: e.target.value }))
                  }
                  placeholder="clash-verge/v2.2.3"
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {UA_PRESETS.map((ua) => (
                    <button
                      key={ua.value}
                      type="button"
                      onClick={() => setSourceForm((p) => ({ ...p, customUserAgent: ua.value }))}
                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                    >
                      {ua.label}
                    </button>
                  ))}
                </div>
              </FieldLabel>

              <FieldLabel label="自动同步间隔 (分钟)">
                <Input
                  type="number"
                  min={5}
                  max={43200}
                  value={sourceForm.syncIntervalMin}
                  onChange={(e) =>
                    setSourceForm((p) => ({ ...p, syncIntervalMin: Number(e.target.value) }))
                  }
                />
              </FieldLabel>
            </div>
          </>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label="节点来源前缀标签 (可选)" hint="开启来源前缀时显示为 [标签]">
            <Input
              value={sourceForm.prefixTag}
              onChange={(e) => setSourceForm((p) => ({ ...p, prefixTag: e.target.value }))}
              placeholder="例如: HKPool / 主力"
            />
          </FieldLabel>
          <div className="flex flex-col justify-end gap-2 pb-1">
            {sourceForm.kind === 'subscription' && (
              <Switch
                checked={sourceForm.useUpstreamProxy}
                onChange={(v) => setSourceForm((p) => ({ ...p, useUpstreamProxy: v }))}
                label="通过系统上游代理拉取"
              />
            )}
            <Switch
              checked={sourceForm.enabled}
              onChange={(v) => setSourceForm((p) => ({ ...p, enabled: v }))}
              label="启用此来源"
            />
          </div>
        </div>
      </form>
      <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
        <Button variant="outline" onClick={onClose}>
          取消
        </Button>
        <Button type="submit" form="source-form" loading={saveSourceMutation.isPending}>
          保存
        </Button>
      </div>
    </Modal>
  );
}
