import type { RedactedProxyNode, SourceSummaryDto } from '@subdeck/shared';
import { Zap } from 'lucide-react';
import { Badge, Button, Modal } from '@/components/ui/Primitives';

export function SourceNodesPreviewModal({
  source,
  nodes,
  isLoading,
  onClose,
  onLaunch,
}: {
  source: SourceSummaryDto | null;
  nodes: RedactedProxyNode[] | undefined;
  isLoading: boolean;
  onClose: () => void;
  onLaunch: (src: SourceSummaryDto) => void;
}) {
  return (
    <Modal
      open={Boolean(source)}
      onClose={onClose}
      title={`节点列表 / ${source?.name ?? ''}`}
      subtitle="当前最新快照解析结果（凭据已脱敏）"
      maxWidth="max-w-3xl"
    >
      {source?.kind === 'subscription' && (
        <div className="flex justify-end pb-3">
          <Button
            size="xs"
            variant="primary"
            className="gap-1 shadow-xs"
            onClick={() => onLaunch(source)}
            title="一键调起 Clash、小火箭等客户端导入此源"
          >
            <Zap className="h-3.5 w-3.5 fill-current" /> 调起客户端导入此源
          </Button>
        </div>
      )}
      {isLoading ? (
        <div className="py-12 text-center text-xs text-slate-400">正在加载节点...</div>
      ) : (nodes?.length ?? 0) === 0 ? (
        <div className="py-12 text-center text-xs text-slate-400">
          暂无缓存节点，请先点击同步按钮拉取订阅。
        </div>
      ) : (
        <div className="max-h-[60vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2 font-medium">#</th>
                <th className="px-3 py-2 font-medium">名称</th>
                <th className="px-3 py-2 font-medium">协议</th>
                <th className="px-3 py-2 font-medium">服务器</th>
                <th className="px-3 py-2 font-medium">传输/TLS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {nodes?.map((n, idx) => (
                <tr key={`${n.id}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-3 py-2 font-mono text-slate-400">{idx + 1}</td>
                  <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                    {n.name}
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone="indigo">{n.protocol}</Badge>
                  </td>
                  <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-400">
                    {n.server}:{n.port}
                  </td>
                  <td className="px-3 py-2 text-slate-500 dark:text-slate-400">
                    {n.transport?.type ?? 'tcp'}
                    {n.tls?.enabled ? (n.tls.reality ? ' / Reality' : ' / TLS') : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
