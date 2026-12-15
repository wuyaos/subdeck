import type { ManualNodeDto } from '@subdeck/shared';
import { Pencil, Plus, Server, Trash2, Upload } from 'lucide-react';
import { Badge, Button, Card, EmptyState, Switch } from '@/components/ui/Primitives';
import type { useSourcesActions } from '../hooks/useSourcesActions';

type SourcesActions = ReturnType<typeof useSourcesActions>;

interface ManualNodesSectionProps {
  manualNodes: ManualNodeDto[];
  onOpenImport: () => void;
  onCreateNode: () => void;
  onEditNode: (id: string) => void;
  toggleManualNodeMutation: SourcesActions['toggleManualNodeMutation'];
  deleteManualNodeMutation: SourcesActions['deleteManualNodeMutation'];
}

export function ManualNodesSection({
  manualNodes,
  onOpenImport,
  onCreateNode,
  onEditNode,
  toggleManualNodeMutation,
  deleteManualNodeMutation,
}: ManualNodesSectionProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          支持单条或批量 URI / Base64 / Clash YAML 导入，常用于自建
          VPS、家宽落地节点（可配合链式代理）。
        </p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={onOpenImport}>
            <Upload className="h-3.5 w-3.5" /> 批量 URI/YAML 导入
          </Button>
          <Button size="sm" onClick={onCreateNode}>
            <Plus className="h-3.5 w-3.5" /> 新建节点
          </Button>
        </div>
      </div>

      {manualNodes.length === 0 ? (
        <EmptyState
          icon={Server}
          title="暂无自建节点"
          description="您可以直接粘贴 vless://、vmess://、hy2://、ss:// 等 URI 或 Clash YAML 片段一键导入，也可以手动创建。"
          action={
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={onOpenImport}>
                <Upload className="h-3.5 w-3.5" /> 批量导入
              </Button>
              <Button size="sm" onClick={onCreateNode}>
                <Plus className="h-3.5 w-3.5" /> 新建节点
              </Button>
            </div>
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-medium">启用</th>
                  <th className="px-4 py-3 font-medium">名称</th>
                  <th className="px-4 py-3 font-medium">协议</th>
                  <th className="px-4 py-3 font-medium">地址:端口</th>
                  <th className="px-4 py-3 font-medium">标签</th>
                  <th className="px-4 py-3 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {manualNodes.map((node) => (
                  <tr key={node.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <Switch
                        checked={node.enabled}
                        onChange={(checked) =>
                          toggleManualNodeMutation.mutate({ id: node.id, enabled: checked })
                        }
                      />
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                      {node.name}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone="indigo">{node.protocol.toUpperCase()}</Badge>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums dark:text-slate-400">
                      {node.server}:{node.port}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {node.tags.map((tag) => (
                          <Badge key={tag} tone="neutral">
                            {tag}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button size="xs" variant="outline" onClick={() => onEditNode(node.id)}>
                          <Pencil className="h-3 w-3" /> 编辑
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          className="text-rose-600 hover:border-rose-300 hover:text-rose-700 dark:text-rose-400"
                          onClick={() => {
                            if (confirm(`确认删除节点「${node.name}」？`)) {
                              deleteManualNodeMutation.mutate(node.id);
                            }
                          }}
                        >
                          <Trash2 className="h-3 w-3 text-rose-500" /> 删除
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
