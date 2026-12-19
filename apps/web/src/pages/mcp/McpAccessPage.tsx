import type { McpSnapshotSummary, UpdateMcpSettingsRequest } from '@subdeck/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Copy,
  Download,
  History,
  KeyRound,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Terminal,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearch } from 'wouter';
import { api } from '@/api/client';
import type { McpToolCatalogItem } from '@/api/endpoints/v3.api';
import { queryKeys } from '@/api/query-keys';
import { useToast } from '@/components/ui/Toast';
import {
  PanelCard,
  PanelHead,
  SemanticBadge,
  V3Button,
  V3Dialog,
  V3Switch,
  V3Tabs,
  V3TabsContent,
  V3TabsList,
  V3TabsTrigger,
} from '@/components/v3/Primitives';
import { copyToClipboard, formatRelativeTime } from '@/lib/format';

type SnippetMode = 'http' | 'stdio' | 'json';

const DOMAIN_LABELS: Record<McpToolCatalogItem['domain'], string> = {
  nodes: '节点与池',
  strategies: '策略规则',
  outputs: '多端与运维',
};

const SKILL_MODULE_OPTIONS = [
  { id: 'read_before_write', label: '写前必读只读诊断工具' },
  { id: 'orthogonal_boundaries', label: '四层正交边界护栏' },
  { id: 'dns_and_multiport', label: 'DNS no-resolve 与多端口回测' },
  { id: 'compile_verification', label: '变更后全格式编译预览验收' },
  { id: 'snapshot_rollback', label: '写前快照与无密钥回滚规范' },
] as const;

function resolveTabFromUrl(raw: string | null): 'catalog' | 'skill' | 'snapshots' {
  if (raw === 'skill') return 'skill';
  if (raw === 'rollback' || raw === 'snapshots') return 'snapshots';
  return 'catalog';
}

export function McpAccessPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const searchStr = useSearch();
  const [activeTab, setActiveTab] = useState<string>(() =>
    resolveTabFromUrl(new URLSearchParams(searchStr).get('tab')),
  );
  useEffect(() => {
    const raw = new URLSearchParams(searchStr).get('tab');
    if (raw) setActiveTab(resolveTabFromUrl(raw));
  }, [searchStr]);

  const [snippetMode, setSnippetMode] = useState<SnippetMode>('http');
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [rotateConfirmOpen, setRotateConfirmOpen] = useState(false);
  const [rollbackTarget, setRollbackTarget] = useState<McpSnapshotSummary | null>(null);

  const [skillModules, setSkillModules] = useState<string[]>(SKILL_MODULE_OPTIONS.map((m) => m.id));
  const [customSkillRules, setCustomSkillRules] = useState('');
  const [copiedSkill, setCopiedSkill] = useState(false);

  const mcpQuery = useQuery({
    queryKey: queryKeys.mcp.settings(),
    queryFn: api.getMcpSettings,
  });

  const snapshotsQuery = useQuery({
    queryKey: queryKeys.mcp.snapshots(),
    queryFn: () => api.listMcpSnapshots(20),
  });

  const skillQuery = useQuery({
    queryKey: ['mcp-skill-preview', skillModules, customSkillRules],
    queryFn: () => api.fetchMcpSkillMd(skillModules, customSkillRules),
    staleTime: 10_000,
  });

  const settings = mcpQuery.data?.settings;
  const tools = mcpQuery.data?.tools ?? [];
  const endpointUrl = useMemo(() => {
    const raw = mcpQuery.data?.endpointUrl || '/api/mcp';
    if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
    if (typeof window !== 'undefined') return `${window.location.origin}${raw}`;
    return raw;
  }, [mcpQuery.data?.endpointUrl]);

  const updateMut = useMutation({
    mutationFn: (patch: UpdateMcpSettingsRequest) => api.updateMcpSettings(patch),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.mcp.settings() });
      toast.success('MCP 权限与接入设置已更新');
    },
    onError: (err) => toast.error('更新失败', err instanceof Error ? err.message : String(err)),
  });

  const rotateMut = useMutation({
    mutationFn: () => api.rotateMcpToken(),
    onSuccess: (res) => {
      setFreshToken(res.token);
      setRotateConfirmOpen(false);
      void qc.invalidateQueries({ queryKey: queryKeys.mcp.settings() });
      toast.success('MCP Bearer 密钥已生成', '请立即复制，离开页面后将不再显示明文');
    },
    onError: (err) => toast.error('轮换密钥失败', err instanceof Error ? err.message : String(err)),
  });

  const rollbackMut = useMutation({
    mutationFn: (snapshotId: string) => api.rollbackMcpSnapshot(snapshotId),
    onSuccess: () => {
      setRollbackTarget(null);
      void qc.invalidateQueries({ queryKey: queryKeys.mcp.snapshots() });
      void qc.invalidateQueries({ queryKey: queryKeys.pools.all() });
      void qc.invalidateQueries({ queryKey: queryKeys.cleaning.config() });
      void qc.invalidateQueries({ queryKey: queryKeys.templates.all() });
      void qc.invalidateQueries({ queryKey: queryKeys.profiles.all() });
      void qc.invalidateQueries({ queryKey: queryKeys.system.settings() });
      toast.success('已回滚至写前配置快照', '鉴权密钥与用户会话未受影响');
    },
    onError: (err) => toast.error('回滚失败', err instanceof Error ? err.message : String(err)),
  });

  const tokenPlaceholder = freshToken || '<YOUR_MCP_BEARER_TOKEN>';

  const snippetText = useMemo(() => {
    if (snippetMode === 'http') {
      return `Endpoint: ${endpointUrl}\nTransport: Streamable HTTP (JSON-RPC 2.0)\nHeader: Authorization: Bearer ${tokenPlaceholder}`;
    }
    if (snippetMode === 'stdio') {
      return `npx -y mcp-remote ${endpointUrl} \\\n  --header "Authorization: Bearer ${tokenPlaceholder}"`;
    }
    return JSON.stringify(
      {
        mcpServers: {
          subdeck: {
            command: 'npx',
            args: [
              '-y',
              'mcp-remote',
              endpointUrl,
              '--header',
              `Authorization: Bearer ${tokenPlaceholder}`,
            ],
          },
        },
      },
      null,
      2,
    );
  }, [endpointUrl, snippetMode, tokenPlaceholder]);

  const isToolWriteAuthorized = (tool: McpToolCatalogItem): boolean => {
    if (!settings?.enabled) return false;
    if (tool.access === 'read') return true;
    if (tool.domain === 'nodes') return settings.writeNodesAndPools;
    if (tool.domain === 'strategies') return settings.writeStrategies;
    return settings.writeOutputsAndSys;
  };

  const handleCopySnippet = async () => {
    const ok = await copyToClipboard(snippetText);
    if (ok) {
      setCopiedSnippet(true);
      toast.success('接入片段已复制');
      window.setTimeout(() => setCopiedSnippet(false), 1800);
    }
  };

  const handleCopySkill = async () => {
    const text = skillQuery.data ?? '';
    if (!text) return;
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedSkill(true);
      toast.success('SKILL.md 已复制');
      window.setTimeout(() => setCopiedSkill(false), 1800);
    }
  };

  const handleDownloadSkill = () => {
    const text = skillQuery.data ?? '';
    if (!text) return;
    const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'SKILL.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportSkillFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setCustomSkillRules(content.trim());
      toast.success('已载入本地 SKILL.md 作为附加规则');
    } catch {
      toast.error('读取文件失败');
    } finally {
      e.target.value = '';
    }
  };

  const toggleSkillModule = (id: string) => {
    setSkillModules((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const enabledWriteDomains =
    (settings?.writeNodesAndPools ? 1 : 0) +
    (settings?.writeStrategies ? 1 : 0) +
    (settings?.writeOutputsAndSys ? 1 : 0);

  return (
    <div className="space-y-3">
      {freshToken && (
        <div className="panel-card border-amber-300 bg-amber-50/70 p-3 dark:border-amber-800 dark:bg-amber-950/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                一次性明文 MCP Bearer Token（刷新或离开页面后不可再次查看）
              </div>
              <code className="mt-1 block break-all rounded bg-white/80 px-2 py-1 font-mono text-[11px] text-slate-800 dark:bg-slate-950/80 dark:text-slate-100">
                {freshToken}
              </code>
            </div>
            <div className="flex items-center gap-1.5">
              <V3Button
                size="xs"
                variant="primary"
                onClick={async () => {
                  const ok = await copyToClipboard(freshToken);
                  if (ok) toast.success('已复制明文 Token');
                }}
              >
                <Copy className="h-3 w-3" />
                复制 Token
              </V3Button>
              <V3Button size="xs" variant="ghost" onClick={() => setFreshToken(null)}>
                我已保存
              </V3Button>
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-12">
        {/* Left 5 columns: Endpoint + Permission Scope */}
        <div className="min-w-0 space-y-3 lg:col-span-5">
          <PanelCard>
            <PanelHead
              title="MCP 服务端点与接入"
              badge={
                settings?.enabled ? (
                  <SemanticBadge tone="emerald" dot>
                    {tools.length} 工具在线
                  </SemanticBadge>
                ) : (
                  <SemanticBadge tone="neutral">未启用</SemanticBadge>
                )
              }
              actions={
                <V3Switch
                  checked={Boolean(settings?.enabled)}
                  onCheckedChange={(checked) => updateMut.mutate({ enabled: checked })}
                  disabled={updateMut.isPending}
                  ariaLabel="启用全局 MCP Server"
                />
              }
            />
            <div className="space-y-3 p-3">
              <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                纯外部 Agent 接入协议（Claude Code / Codex / Cursor / Gemini CLI），使用独立 Bearer
                Token 鉴权，兼容 Node Docker 与 Cloudflare Workers。
              </p>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <select
                  aria-label="选择接入片段格式"
                  value={snippetMode}
                  onChange={(e) => setSnippetMode(e.target.value as SnippetMode)}
                  className="v3-select h-7 text-xs"
                >
                  <option value="http">HTTP 远程端点</option>
                  <option value="stdio">Stdio 桥接 CLI (mcp-remote)</option>
                  <option value="json">MCP JSON 配置</option>
                </select>
                <div className="flex items-center gap-1.5">
                  <V3Button size="xs" onClick={handleCopySnippet}>
                    {copiedSnippet ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600" />
                        已复制
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        复制
                      </>
                    )}
                  </V3Button>
                  <V3Button
                    size="xs"
                    variant={settings?.hasToken ? 'secondary' : 'primary'}
                    onClick={() => setRotateConfirmOpen(true)}
                  >
                    <KeyRound className="h-3 w-3" />
                    {settings?.hasToken ? '轮换密钥' : '生成密钥'}
                  </V3Button>
                </div>
              </div>

              <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-950 p-2.5 font-mono text-[11px] leading-relaxed text-slate-100 dark:border-slate-800">
                {snippetText}
              </pre>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  当前密钥状态：
                  {settings?.hasToken ? (
                    <code className="ml-1 font-mono text-slate-700 dark:text-slate-200">
                      {settings.tokenPrefix}••••
                    </code>
                  ) : (
                    <span className="ml-1 text-amber-600 dark:text-amber-400">尚未生成</span>
                  )}
                </span>
                {settings?.updatedAt ? (
                  <span>更新于 {formatRelativeTime(settings.updatedAt)}</span>
                ) : null}
              </div>
            </div>
          </PanelCard>

          <PanelCard>
            <PanelHead
              title="外部 Agent 全局权限范围"
              badge={
                <SemanticBadge tone={enabledWriteDomains > 0 ? 'amber' : 'sky'}>
                  {enabledWriteDomains}/3 写域开放
                </SemanticBadge>
              }
            />
            <div className="divide-y divide-slate-100 px-3 dark:divide-slate-800/80">
              <div className="flex items-center justify-between gap-3 py-2.5">
                <div>
                  <div className="text-xs font-medium text-slate-800 dark:text-slate-100">
                    节点与节点池写入
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    允许同步订阅、触发测活、修改全局清洗与虚拟节点池
                  </div>
                </div>
                <V3Switch
                  checked={Boolean(settings?.writeNodesAndPools)}
                  onCheckedChange={(checked) => updateMut.mutate({ writeNodesAndPools: checked })}
                  disabled={updateMut.isPending}
                />
              </div>

              <div className="flex items-center justify-between gap-3 py-2.5">
                <div>
                  <div className="text-xs font-medium text-slate-800 dark:text-slate-100">
                    策略方案与规则写入
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    允许修改代理分组、规则顺序、单条排除项、多端口与重置内置覆写
                  </div>
                </div>
                <V3Switch
                  checked={Boolean(settings?.writeStrategies)}
                  onCheckedChange={(checked) => updateMut.mutate({ writeStrategies: checked })}
                  disabled={updateMut.isPending}
                />
              </div>

              <div className="flex items-center justify-between gap-3 py-2.5">
                <div>
                  <div className="text-xs font-medium text-slate-800 dark:text-slate-100">
                    输出配置与全局运维写入
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    允许新增/更新终端绑定、导入配置与执行快照回滚
                  </div>
                </div>
                <V3Switch
                  checked={Boolean(settings?.writeOutputsAndSys)}
                  onCheckedChange={(checked) => updateMut.mutate({ writeOutputsAndSys: checked })}
                  disabled={updateMut.isPending}
                />
              </div>

              <div className="flex items-center justify-between gap-3 py-2.5">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-slate-100">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                    写前自动创建还原快照
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    每次外部写操作前自动保存轻量化配置快照（最多保留 20 份，不含任何密钥）
                  </div>
                </div>
                <V3Switch
                  checked={settings?.autoSnapshotOnWrite ?? true}
                  onCheckedChange={(checked) => updateMut.mutate({ autoSnapshotOnWrite: checked })}
                  disabled={updateMut.isPending}
                />
              </div>
            </div>
          </PanelCard>
        </div>

        {/* Right 7 columns: Single-focus 3 tabs */}
        <div className="min-w-0 lg:col-span-7">
          <PanelCard>
            <V3Tabs value={activeTab} onValueChange={setActiveTab}>
              <div className="panel-head">
                <V3TabsList>
                  <V3TabsTrigger value="catalog">
                    <Terminal className="h-3.5 w-3.5" />
                    全局工具目录 ({tools.length})
                  </V3TabsTrigger>
                  <V3TabsTrigger value="skill">可选配套 Skill</V3TabsTrigger>
                  <V3TabsTrigger value="snapshots">
                    <History className="h-3.5 w-3.5" />
                    外部变更回滚 ({snapshotsQuery.data?.length ?? 0})
                  </V3TabsTrigger>
                </V3TabsList>
              </div>

              <V3TabsContent value="catalog" className="p-0">
                <div className="v3-table-wrap">
                  <table className="v3-table w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-medium">所属模块</th>
                        <th className="px-3 py-2 font-medium">中文说明</th>
                        <th className="px-3 py-2 font-medium">MCP 工具标识</th>
                        <th className="px-3 py-2 text-right font-medium">当前状态</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {tools.map((tool) => {
                        const authorized = isToolWriteAuthorized(tool);
                        return (
                          <tr
                            key={tool.name}
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                          >
                            <td data-label="所属模块" className="whitespace-nowrap px-3 py-2">
                              <SemanticBadge tone="neutral">
                                {DOMAIN_LABELS[tool.domain]}
                              </SemanticBadge>
                            </td>
                            <td data-label="中文说明" className="px-3 py-2">
                              <div className="font-medium text-slate-800 dark:text-slate-100">
                                {tool.labelZh}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {tool.description}
                              </div>
                            </td>
                            <td data-label="MCP 工具标识" className="whitespace-nowrap px-3 py-2">
                              <code className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                                {tool.name}
                              </code>
                            </td>
                            <td
                              data-label="当前状态"
                              className="whitespace-nowrap px-3 py-2 text-right"
                            >
                              {!settings?.enabled ? (
                                <SemanticBadge tone="neutral">未启用</SemanticBadge>
                              ) : tool.access === 'read' ? (
                                <SemanticBadge tone="sky">只读诊断</SemanticBadge>
                              ) : authorized ? (
                                <SemanticBadge tone="emerald">可写已授权</SemanticBadge>
                              ) : (
                                <SemanticBadge tone="amber">
                                  <Lock className="h-3 w-3" />
                                  已锁只读
                                </SemanticBadge>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {tools.length === 0 && (
                        <tr>
                          <td
                            colSpan={4}
                            className="px-3 py-8 text-center text-xs text-slate-400 dark:text-slate-500"
                          >
                            {mcpQuery.isLoading ? '正在加载工具目录...' : '暂无工具数据'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </V3TabsContent>

              <V3TabsContent value="skill" className="space-y-3 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    按需勾选 Agent 操作护栏，生成配套 `SKILL.md`
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".md,.txt,text/markdown,text/plain"
                      className="hidden"
                      onChange={handleImportSkillFile}
                    />
                    <V3Button size="xs" onClick={() => fileInputRef.current?.click()}>
                      <Upload className="h-3 w-3" />
                      导入本地 MD
                    </V3Button>
                    <V3Button size="xs" onClick={handleCopySkill} disabled={!skillQuery.data}>
                      {copiedSkill ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600" />
                          已复制
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          复制
                        </>
                      )}
                    </V3Button>
                    <V3Button
                      size="xs"
                      variant="primary"
                      onClick={handleDownloadSkill}
                      disabled={!skillQuery.data}
                    >
                      <Download className="h-3 w-3" />
                      导出 SKILL.md
                    </V3Button>
                  </div>
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  {SKILL_MODULE_OPTIONS.map((mod) => {
                    const checked = skillModules.includes(mod.id);
                    return (
                      <label
                        key={mod.id}
                        className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800/40"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSkillModule(mod.id)}
                          className="h-3.5 w-3.5 accent-indigo-600"
                        />
                        <span>{mod.label}</span>
                      </label>
                    );
                  })}
                </div>

                <div>
                  <label
                    htmlFor="mcp-custom-skill"
                    className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300"
                  >
                    自定义附加规则（可选）
                  </label>
                  <textarea
                    id="mcp-custom-skill"
                    rows={3}
                    value={customSkillRules}
                    onChange={(e) => setCustomSkillRules(e.target.value)}
                    placeholder="例如：修改香港流媒体分组前必须保留至少 2 个家宽节点..."
                    className="v3-input w-full py-1.5 font-mono text-xs"
                  />
                </div>

                <pre className="max-h-[300px] overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-100 dark:border-slate-800">
                  {skillQuery.isLoading ? '正在生成 SKILL.md...' : (skillQuery.data ?? '')}
                </pre>
              </V3TabsContent>

              <V3TabsContent value="snapshots" className="space-y-2 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    仅包含节点池、全局清洗、策略方案与终端绑定，回滚绝不覆盖密码与 Token。
                  </span>
                  <V3Button
                    size="xs"
                    onClick={() =>
                      void qc.invalidateQueries({ queryKey: queryKeys.mcp.snapshots() })
                    }
                  >
                    <RefreshCw className="h-3 w-3" />
                    刷新
                  </V3Button>
                </div>

                {(snapshotsQuery.data ?? []).length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 py-10 text-center text-xs text-slate-400 dark:border-slate-800 dark:text-slate-500">
                    暂无外部 MCP 变更快照。开启任意写域并由外部 Agent 写入后将自动记录。
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                    {(snapshotsQuery.data ?? []).map((snap) => (
                      <div
                        key={snap.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-indigo-700 dark:bg-slate-800 dark:text-indigo-300">
                              {snap.toolName}
                            </code>
                            <span className="text-[11px] text-slate-400">
                              {formatRelativeTime(snap.createdAt)}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-slate-700 dark:text-slate-200">
                            {snap.summary}
                          </div>
                        </div>
                        <V3Button
                          size="xs"
                          variant="secondary"
                          onClick={() => setRollbackTarget(snap)}
                        >
                          <RotateCcw className="h-3 w-3" />
                          回滚
                        </V3Button>
                      </div>
                    ))}
                  </div>
                )}
              </V3TabsContent>
            </V3Tabs>
          </PanelCard>
        </div>
      </div>

      {/* Rotate Token Confirm */}
      <V3Dialog
        open={rotateConfirmOpen}
        onOpenChange={setRotateConfirmOpen}
        title={settings?.hasToken ? '确认轮换 MCP Bearer 密钥？' : '生成 MCP Bearer 密钥'}
        description="轮换后原有密钥将立即失效，已在外部客户端配置的 Header 需要同步更新。"
        footer={
          <>
            <V3Button size="sm" onClick={() => setRotateConfirmOpen(false)}>
              取消
            </V3Button>
            <V3Button
              size="sm"
              variant="primary"
              disabled={rotateMut.isPending}
              onClick={() => rotateMut.mutate()}
            >
              {rotateMut.isPending ? '生成中...' : '确认生成'}
            </V3Button>
          </>
        }
      >
        <p className="text-xs text-slate-600 dark:text-slate-300">
          新密钥仅在生成后展示一次（数据库仅存 SHA-256 哈希与前缀），请妥善保存。
        </p>
      </V3Dialog>

      {/* Rollback Confirm */}
      <V3Dialog
        open={Boolean(rollbackTarget)}
        onOpenChange={(open) => {
          if (!open) setRollbackTarget(null);
        }}
        title="确认回滚至写前快照？"
        description={rollbackTarget ? `${rollbackTarget.toolName} · ${rollbackTarget.summary}` : ''}
        footer={
          <>
            <V3Button size="sm" onClick={() => setRollbackTarget(null)}>
              取消
            </V3Button>
            <V3Button
              size="sm"
              variant="danger"
              disabled={rollbackMut.isPending || !rollbackTarget}
              onClick={() => rollbackTarget && rollbackMut.mutate(rollbackTarget.id)}
            >
              {rollbackMut.isPending ? '回滚中...' : '确认回滚'}
            </V3Button>
          </>
        }
      >
        <p className="text-xs text-slate-600 dark:text-slate-300">
          将恢复节点池、全局清洗规则、策略方案与输出配置；管理员密码、上游订阅密钥与所有 Token
          保持不变。
        </p>
      </V3Dialog>
    </div>
  );
}
