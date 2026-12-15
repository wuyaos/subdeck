import type { BackupInspectResponse } from '@subdeck/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Download, Upload } from 'lucide-react';
import { useState } from 'react';
import { ApiError, api } from '@/api/client';
import { Badge, Button, Card, FieldLabel, Input, Switch } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { downloadTextFile, formatDateTime } from '@/lib/format';

export function BackupRestoreSection() {
  const qc = useQueryClient();
  const toast = useToast();

  // Backup Export state
  const [exportPassphrase, setExportPassphrase] = useState('');
  const [includeSnapshots, setIncludeSnapshots] = useState(true);

  // Backup Restore Wizard state
  const [restoreRawText, setRestoreRawText] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [inspectResult, setInspectResult] = useState<BackupInspectResponse | null>(null);

  const exportBackupMutation = useMutation({
    mutationFn: () =>
      api.exportBackup({
        passphrase: exportPassphrase.trim() || undefined,
        includeSnapshots,
      }),
    onSuccess: (text) => {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      downloadTextFile(
        `subdeck-backup-${stamp}.subdeck-backup.json`,
        text,
        'application/json;charset=utf-8',
      );
      toast.success(
        '全库备份已导出',
        exportPassphrase ? '已使用 PBKDF2 + AES-256-GCM 加密' : '明文 JSON 备份',
      );
    },
    onError: (err) => toast.error('导出备份失败', err instanceof Error ? err.message : undefined),
  });

  const inspectBackupMutation = useMutation({
    mutationFn: () => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(restoreRawText);
      } catch {
        throw new Error('备份文件不是有效的 JSON 格式');
      }
      return api.inspectBackup({
        backup: parsed,
        passphrase: restorePassphrase || undefined,
      });
    },
    onSuccess: (res) => {
      setInspectResult(res);
      toast.success('备份校验成功', '请核对下方统计后执行恢复');
    },
    onError: (err) => {
      setInspectResult(null);
      toast.error('解析备份失败', err instanceof ApiError ? err.message : (err as Error).message);
    },
  });

  const restoreBackupMutation = useMutation({
    mutationFn: () => {
      const parsed = JSON.parse(restoreRawText);
      return api.restoreBackup({
        backup: parsed,
        passphrase: restorePassphrase || undefined,
        mode: 'replace',
      });
    },
    onSuccess: () => {
      qc.invalidateQueries();
      setInspectResult(null);
      setRestoreRawText('');
      setRestorePassphrase('');
      toast.success('全库数据已恢复并重新加密', '跨服务器迁移完成');
    },
    onError: (err) => toast.error('恢复失败', err instanceof Error ? err.message : undefined),
  });

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* Export */}
      <Card className="space-y-4 p-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            一键导出全库备份 (.subdeck-backup.json)
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            解密当前库中的订阅 URL、Token 与自建节点后重新打包，可跨不同 APP_SECRET 的服务器无损迁移
          </p>
        </div>

        <FieldLabel label="备份保护口令 (强烈建议设置)" hint="留空则导出明文 JSON">
          <Input
            type="password"
            value={exportPassphrase}
            onChange={(e) => setExportPassphrase(e.target.value)}
            placeholder="设置导出加密口令（使用 PBKDF2-SHA256 + AES-256-GCM）"
          />
        </FieldLabel>

        <Switch
          checked={includeSnapshots}
          onChange={setIncludeSnapshots}
          label="包含订阅最新缓存快照（断网迁移后即可直接分发）"
        />

        <div className="flex justify-end">
          <Button
            size="sm"
            loading={exportBackupMutation.isPending}
            onClick={() => exportBackupMutation.mutate()}
          >
            <Download className="h-3.5 w-3.5" /> 导出全库备份
          </Button>
        </div>
      </Card>

      {/* Inspect + Restore Wizard */}
      <Card className="space-y-4 p-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            校验并恢复全库备份
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            先预览备份包内容统计，确认无误后再以目标服务器密钥重新加密入库
          </p>
        </div>

        <div className="space-y-3">
          <input
            type="file"
            accept=".json,.subdeck-backup.json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) {
                setRestoreRawText(await file.text());
                setInspectResult(null);
              }
            }}
            className="block text-xs text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-200 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100 dark:text-slate-400 dark:file:border-slate-700 dark:file:bg-slate-800 dark:file:text-slate-200 dark:hover:file:bg-slate-700"
          />

          <FieldLabel label="备份解密口令 (若导出时设置了口令)">
            <Input
              type="password"
              value={restorePassphrase}
              onChange={(e) => setRestorePassphrase(e.target.value)}
              placeholder="未加密备份可留空"
            />
          </FieldLabel>

          <div className="flex justify-end pt-1">
            <Button
              size="sm"
              variant="outline"
              disabled={!restoreRawText}
              loading={inspectBackupMutation.isPending}
              onClick={() => inspectBackupMutation.mutate()}
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> 1. 校验并预览备份
            </Button>
          </div>

          {inspectResult && (
            <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-100">
              <div className="flex items-center justify-between">
                <span className="font-semibold">备份解析成功 (v{inspectResult.formatVersion})</span>
                <Badge tone={inspectResult.encrypted ? 'emerald' : 'neutral'}>
                  {inspectResult.encrypted ? '加密信封' : '明文信封'}
                </Badge>
              </div>
              <p>导出时间: {formatDateTime(inspectResult.exportedAt)}</p>
              <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
                <span>订阅源: {inspectResult.counts.sources}</span>
                <span>快照: {inspectResult.counts.snapshots}</span>
                <span>自建节点: {inspectResult.counts.manualNodes}</span>
                <span>模板: {inspectResult.counts.templates}</span>
                <span>分发配置: {inspectResult.counts.profiles}</span>
                <span>设置项: {inspectResult.counts.settings}</span>
              </div>
              <div className="flex items-center justify-between border-t border-amber-200/80 pt-2.5 dark:border-amber-800/60">
                <span className="inline-flex items-center gap-1 text-[11px] text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="h-3.5 w-3.5" /> 恢复将覆盖当前全部数据
                </span>
                <Button
                  size="xs"
                  variant="danger"
                  loading={restoreBackupMutation.isPending}
                  onClick={() => {
                    if (confirm('确定要覆盖当前数据库并恢复此备份吗？此操作不可撤销。')) {
                      restoreBackupMutation.mutate();
                    }
                  }}
                >
                  <Upload className="h-3 w-3" /> 2. 确认覆盖恢复
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
