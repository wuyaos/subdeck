import type {
  ProfileDetailDto,
  ProfileSummaryDto,
  ProfileTarget,
  TargetFormat,
} from '@subdeck/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  CopyPlus,
  ExternalLink,
  Eye,
  Layers,
  Link,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  Share2,
  Trash2,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { ClientLaunchModal } from '@/components/ClientLaunchModal';
import { QrModal } from '@/components/QrModal';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FieldLabel,
  Input,
  Modal,
  Select,
  Switch,
} from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { getClientSchemeUrl, launchClient, type SupportedClient } from '@/lib/client-launcher';
import { copyToClipboard, formatRelativeTime, TARGET_FORMAT_META } from '@/lib/format';

const TARGET_FORMATS: TargetFormat[] = [
  'mihomo',
  'mihomo-js',
  'singbox',
  'surge',
  'loon',
  'shadowrocket',
  'quanx',
  'base64',
];

const TARGET_TO_CLIENT: Record<TargetFormat, SupportedClient> = {
  mihomo: 'clash',
  'mihomo-js': 'clash',
  singbox: 'singbox',
  surge: 'surge',
  loon: 'loon',
  shadowrocket: 'shadowrocket',
  quanx: 'quanx',
  base64: 'shadowrocket',
};

export function ProfilesPage({
  onJumpToPreview,
  onEditTemplate,
}: {
  onJumpToPreview?: (profileId: string) => void;
  onEditTemplate?: (templateId: string) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [modalMode, setModalMode] = useState<'create' | 'edit' | 'clone'>('create');
  const [form, setForm] = useState({
    name: '',
    description: '',
    templateId: '',
    sourceIds: [] as string[],
    includeAllManualNodes: true,
    manualNodeIds: [] as string[],
    defaultTarget: 'auto' as ProfileTarget,
    ipv6: '' as '' | 'true' | 'false',
    threshold: '',
    groupEmoji: '' as '' | 'true' | 'false',
    enabled: true,
    autoSyncOnFetch: false,
  });

  const [linksModalProfile, setLinksModalProfile] = useState<ProfileDetailDto | null>(null);
  const [qrState, setQrState] = useState<{ open: boolean; title: string; url: string }>({
    open: false,
    title: '',
    url: '',
  });
  const [launchState, setLaunchState] = useState<{
    open: boolean;
    title: string;
    url: string;
  } | null>(null);

  const profilesQuery = useQuery({ queryKey: queryKeys.profiles.all(), queryFn: api.listProfiles });
  const templatesQuery = useQuery({
    queryKey: queryKeys.templates.all(),
    queryFn: api.listTemplates,
  });
  const sourcesQuery = useQuery({ queryKey: queryKeys.sources.all(), queryFn: api.listSources });
  const manualNodesQuery = useQuery({
    queryKey: queryKeys.manualNodes.all(),
    queryFn: api.listManualNodes,
  });

  const profiles = profilesQuery.data ?? [];
  const templates = templatesQuery.data ?? [];
  const sources = sourcesQuery.data ?? [];
  const manualNodes = manualNodesQuery.data ?? [];

  const saveMutation = useMutation({
    mutationFn: async () => {
      const queryOverrides = {
        ...(form.ipv6 !== '' ? { ipv6: form.ipv6 === 'true' } : {}),
        ...(form.threshold !== '' ? { threshold: Math.max(0, Number(form.threshold) || 0) } : {}),
        ...(form.groupEmoji !== '' ? { groupEmoji: form.groupEmoji === 'true' } : {}),
      };
      const payload = {
        name: form.name.trim(),
        description: form.description,
        templateId: form.templateId,
        sourceIds: form.sourceIds,
        includeAllManualNodes: form.includeAllManualNodes,
        manualNodeIds: form.includeAllManualNodes ? [] : form.manualNodeIds,
        defaultTarget: form.defaultTarget,
        queryOverrides,
        enabled: form.enabled,
        autoSyncOnFetch: form.autoSyncOnFetch,
      };
      if (editingId) {
        return api.updateProfile(editingId, payload);
      }
      return api.createProfile(payload);
    },
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: queryKeys.profiles.all() });
      setEditModalOpen(false);
      toast.success(editingId ? '分发配置已更新' : '分发配置已创建', saved.name);
      if (!editingId) {
        setLinksModalProfile(saved);
      }
    },
    onError: (err) => toast.error('保存失败', err instanceof Error ? err.message : undefined),
  });

  const rotateMutation = useMutation({
    mutationFn: api.rotateProfileToken,
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: queryKeys.profiles.all() });
      setLinksModalProfile(updated);
      toast.success('订阅 Token 已轮换', '旧订阅链接已立即失效');
    },
    onError: (err) => toast.error('轮换失败', err instanceof Error ? err.message : undefined),
  });

  const deleteMutation = useMutation({
    mutationFn: api.deleteProfile,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.profiles.all() });
      toast.success('分发配置已删除');
    },
  });

  const openCreate = () => {
    setEditingId(null);
    setModalMode('create');
    const defaultTpl = templates.find((t) => !t.isBuiltin) ?? templates[0];
    setForm({
      name: '',
      description: '',
      templateId: defaultTpl?.id ?? '',
      sourceIds: sources.filter((s) => s.enabled).map((s) => s.id),
      includeAllManualNodes: true,
      manualNodeIds: [],
      defaultTarget: 'auto',
      ipv6: '',
      threshold: '',
      groupEmoji: '',
      enabled: true,
      autoSyncOnFetch: false,
    });
    setEditModalOpen(true);
  };

  const buildFormFromProfile = (p: ProfileSummaryDto, nameOverride?: string) => ({
    name: nameOverride ?? p.name,
    description: p.description,
    templateId: p.templateId,
    sourceIds: [...p.sourceIds],
    includeAllManualNodes: p.includeAllManualNodes,
    manualNodeIds: [...p.manualNodeIds],
    defaultTarget: p.defaultTarget,
    ipv6: (p.queryOverrides.ipv6 === undefined ? '' : p.queryOverrides.ipv6 ? 'true' : 'false') as
      | ''
      | 'true'
      | 'false',
    threshold: p.queryOverrides.threshold === undefined ? '' : String(p.queryOverrides.threshold),
    groupEmoji: (p.queryOverrides.groupEmoji === undefined
      ? ''
      : p.queryOverrides.groupEmoji
        ? 'true'
        : 'false') as '' | 'true' | 'false',
    enabled: p.enabled,
    autoSyncOnFetch: p.autoSyncOnFetch,
  });

  const openEdit = (p: ProfileSummaryDto) => {
    setEditingId(p.id);
    setModalMode('edit');
    setForm(buildFormFromProfile(p));
    setEditModalOpen(true);
  };

  const openClone = (p: ProfileSummaryDto) => {
    setEditingId(null);
    setModalMode('clone');
    setForm(buildFormFromProfile(p, `${p.name} 副本`));
    setEditModalOpen(true);
  };

  const openLinksModal = async (id: string) => {
    try {
      const detail = await api.getProfile(id);
      setLinksModalProfile(detail);
    } catch (err) {
      toast.error('获取订阅链接失败', err instanceof Error ? err.message : undefined);
    }
  };

  const openLaunchProfile = async (id: string) => {
    try {
      const detail = await api.getProfile(id);
      const autoUrl = getUrlForTarget(detail, 'auto');
      setLaunchState({ open: true, title: detail.name, url: autoUrl });
    } catch (err) {
      toast.error('获取订阅链接失败', err instanceof Error ? err.message : undefined);
    }
  };

  const buildAbsoluteUrl = (rawPathOrUrl: string) => {
    if (/^https?:\/\//i.test(rawPathOrUrl)) return rawPathOrUrl;
    return `${window.location.origin}${rawPathOrUrl.startsWith('/') ? '' : '/'}${rawPathOrUrl}`;
  };

  const getUrlForTarget = (detail: ProfileDetailDto, target: 'auto' | TargetFormat) => {
    const mapped = detail.urls?.[target];
    if (mapped) return buildAbsoluteUrl(mapped);
    const base = `${window.location.origin}/sub/${detail.token}`;
    return target === 'auto' ? base : `${base}?target=${target}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            分发中心
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            为不同设备（路由器、桌面、手机）绑定模板与节点源，生成独立安全 Token 分发链接
          </p>
        </div>
        <Button size="sm" onClick={openCreate}>
          <Plus className="h-3.5 w-3.5" /> 新建分发配置
        </Button>
      </div>

      {profiles.length === 0 ? (
        <EmptyState
          icon={Share2}
          title="暂无分发配置"
          description="创建一个分发配置，将您的策略模板与订阅源组合，生成支持 Mihomo / Sing-box / Surge / Loon / 小火箭 / 圈 X 的订阅地址。"
          action={
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" /> 新建分发配置
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {profiles.map((p) => {
            const tplName =
              p.templateName ?? templates.find((t) => t.id === p.templateId)?.name ?? p.templateId;
            return (
              <Card
                key={p.id}
                className={`flex flex-col justify-between p-5 ${!p.enabled ? 'opacity-65' : ''}`}
              >
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3
                        className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900 dark:text-slate-100"
                        title={p.name}
                      >
                        {p.name}
                      </h3>
                      <Badge
                        tone={p.enabled ? 'emerald' : 'neutral'}
                        className="shrink-0 whitespace-nowrap"
                      >
                        {p.enabled ? '启用中' : '已停用'}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="indigo" className="shrink-0 whitespace-nowrap">
                        {p.defaultTarget === 'auto'
                          ? 'UA 自动识别'
                          : (TARGET_FORMAT_META[p.defaultTarget]?.shortLabel ?? p.defaultTarget)}
                      </Badge>
                      {p.description && (
                        <p
                          className="min-w-0 flex-1 truncate text-xs text-slate-500 dark:text-slate-400"
                          title={p.description}
                        >
                          {p.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5 rounded-xl border border-slate-100/80 bg-slate-50/80 p-3.5 text-xs text-slate-600 dark:border-slate-800/60 dark:bg-slate-950/40 dark:text-slate-300">
                    <div className="flex items-center justify-between gap-2">
                      <span className="shrink-0 text-slate-400 dark:text-slate-400">绑定模板</span>
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className="truncate font-medium text-slate-800 dark:text-slate-200"
                          title={tplName}
                        >
                          {tplName}
                        </span>
                        {onEditTemplate && (
                          <button
                            type="button"
                            onClick={() => onEditTemplate(p.templateId)}
                            className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-indigo-600 transition-colors hover:bg-indigo-100/70 dark:text-indigo-400 dark:hover:bg-indigo-950/60"
                            title="前往模板工坊编辑此模板"
                          >
                            <Layers className="h-3 w-3" />
                            编辑
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="shrink-0 text-slate-400 dark:text-slate-400">节点来源</span>
                      <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                        {p.sourceIds.length} 订阅源
                        {p.includeAllManualNodes
                          ? ' + 全部自建'
                          : p.manualNodeIds.length > 0
                            ? ` + ${p.manualNodeIds.length} 自建`
                            : ''}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="shrink-0 text-slate-400 dark:text-slate-400">拉取统计</span>
                      <span className="truncate tabular-nums">
                        {p.accessCount} 次 / 最近 {formatRelativeTime(p.lastAccessAt)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  {/* Row 1: 3 Client Actions - Equal Width, All Outline, All Icon + Text */}
                  <div className="grid grid-cols-3 gap-1.5">
                    <Button
                      size="xs"
                      variant="outline"
                      className="w-full truncate px-1 text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/50"
                      onClick={() => openLinksModal(p.id)}
                      title="查看订阅链接与客户端二维码"
                    >
                      <Link className="h-3 w-3 shrink-0" /> 订阅二维码
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      className="w-full truncate px-1 text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/50"
                      onClick={() => openLaunchProfile(p.id)}
                      title="一键调起本地 Clash、小火箭、Sing-box 等客户端"
                    >
                      <Zap className="h-3 w-3 shrink-0 fill-amber-500 text-amber-500" /> 调起客户端
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      className="w-full truncate px-1"
                      onClick={() => onJumpToPreview?.(p.id)}
                      title="实时预览各客户端配置输出"
                    >
                      <Eye className="h-3 w-3 shrink-0" /> 预览输出
                    </Button>
                  </div>

                  {/* Row 2: 3 Management Actions - Equal Width, All Outline, All Icon + Text */}
                  <div className="grid grid-cols-3 gap-1.5">
                    <Button
                      size="xs"
                      variant="outline"
                      className="w-full truncate px-1"
                      onClick={() => openClone(p)}
                      title="基于此配置克隆新副本"
                    >
                      <CopyPlus className="h-3 w-3 shrink-0" /> 克隆副本
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      className="w-full truncate px-1"
                      onClick={() => openEdit(p)}
                      title="编辑配置"
                      aria-label="编辑配置"
                    >
                      <Pencil className="h-3 w-3 shrink-0" /> 编辑配置
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      className="w-full truncate px-1 text-rose-600 hover:border-rose-300 hover:text-rose-700 dark:text-rose-400"
                      title="删除配置"
                      aria-label="删除配置"
                      onClick={() => {
                        if (confirm(`确认删除分发配置「${p.name}」？旧链接将立即失效。`)) {
                          deleteMutation.mutate(p.id);
                        }
                      }}
                    >
                      <Trash2 className="h-3 w-3 shrink-0 text-rose-500" /> 删除配置
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Profile Modal */}
      <Modal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        title={
          modalMode === 'edit'
            ? '编辑分发配置'
            : modalMode === 'clone'
              ? '克隆分发配置'
              : '新建分发配置'
        }
        subtitle={
          modalMode === 'clone'
            ? '基于原配置创建新副本，保存后将生成独立的新订阅 Token'
            : '将策略模板与多个订阅源/自建节点绑定为独立订阅链接'
        }
        maxWidth="max-w-2xl"
      >
        <form
          id="profile-form"
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldLabel label="配置名称">
              <Input
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="例如: 手机日常 / 家中软路由"
                required
              />
            </FieldLabel>
            <FieldLabel label="默认目标客户端">
              <Select
                value={form.defaultTarget}
                onChange={(e) =>
                  setForm((p) => ({ ...p, defaultTarget: e.target.value as ProfileTarget }))
                }
              >
                <option value="auto">自动根据 User-Agent 识别 (推荐)</option>
                {TARGET_FORMATS.map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {TARGET_FORMAT_META[fmt].label}
                  </option>
                ))}
              </Select>
            </FieldLabel>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldLabel label="绑定策略模板">
              <Select
                value={form.templateId}
                onChange={(e) => setForm((p) => ({ ...p, templateId: e.target.value }))}
                required
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.isBuiltin ? `[内置] ${t.name}` : t.name}
                  </option>
                ))}
              </Select>
            </FieldLabel>
            <FieldLabel label="说明 (可选)">
              <Input
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="用途备注"
              />
            </FieldLabel>
          </div>

          {/* Sources multi-select */}
          <FieldLabel label={`绑定订阅源 (${form.sourceIds.length} 个已选)`}>
            <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/60 sm:grid-cols-2">
              {sources.length === 0 ? (
                <span className="text-xs text-slate-400">
                  暂无订阅源，请先前往「订阅与节点池」添加
                </span>
              ) : (
                sources.map((s) => {
                  const checked = form.sourceIds.includes(s.id);
                  return (
                    <label key={s.id} className="flex cursor-pointer items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            sourceIds: e.target.checked
                              ? [...p.sourceIds, s.id]
                              : p.sourceIds.filter((id) => id !== s.id),
                          }))
                        }
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-800"
                      />
                      <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                        {s.name}
                      </span>
                      <span className="text-slate-400">({s.nodeCount})</span>
                    </label>
                  );
                })
              )}
            </div>
          </FieldLabel>

          {/* Manual nodes binding */}
          <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <Switch
              checked={form.includeAllManualNodes}
              onChange={(v) => setForm((p) => ({ ...p, includeAllManualNodes: v }))}
              label="包含全部已启用的自建节点"
            />
            {!form.includeAllManualNodes && manualNodes.length > 0 && (
              <div className="grid grid-cols-1 gap-1.5 pt-2 sm:grid-cols-2">
                {manualNodes.map((n) => (
                  <label key={n.id} className="flex cursor-pointer items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={form.manualNodeIds.includes(n.id)}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          manualNodeIds: e.target.checked
                            ? [...p.manualNodeIds, n.id]
                            : p.manualNodeIds.filter((id) => id !== n.id),
                        }))
                      }
                      className="rounded border-slate-300 text-indigo-600 dark:border-slate-600 dark:bg-slate-800"
                    />
                    <span className="truncate dark:text-slate-200">{n.name}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* Query overrides */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-700 dark:bg-slate-800/50 sm:grid-cols-3">
            <FieldLabel label="IPv6 覆盖">
              <Select
                value={form.ipv6}
                onChange={(e) =>
                  setForm((p) => ({ ...p, ipv6: e.target.value as '' | 'true' | 'false' }))
                }
              >
                <option value="">遵循模板</option>
                <option value="true">强制开启</option>
                <option value="false">强制关闭</option>
              </Select>
            </FieldLabel>
            <FieldLabel label="弱地区折叠阈值覆盖">
              <Input
                type="number"
                min={0}
                value={form.threshold}
                onChange={(e) => setForm((p) => ({ ...p, threshold: e.target.value }))}
                placeholder="遵循模板"
              />
            </FieldLabel>
            <FieldLabel label="策略组 Emoji 覆盖">
              <Select
                value={form.groupEmoji}
                onChange={(e) =>
                  setForm((p) => ({ ...p, groupEmoji: e.target.value as '' | 'true' | 'false' }))
                }
              >
                <option value="">遵循模板</option>
                <option value="true">保留 Emoji</option>
                <option value="false">纯文字</option>
              </Select>
            </FieldLabel>
          </div>

          <div className="flex flex-wrap gap-5 pt-1">
            <Switch
              checked={form.enabled}
              onChange={(v) => setForm((p) => ({ ...p, enabled: v }))}
              label="启用分发链接"
            />
            <Switch
              checked={form.autoSyncOnFetch}
              onChange={(v) => setForm((p) => ({ ...p, autoSyncOnFetch: v }))}
              label="客户端拉取时若缓存过期则自动同步上游"
            />
          </div>
        </form>
        <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <Button variant="outline" onClick={() => setEditModalOpen(false)}>
            取消
          </Button>
          <Button type="submit" form="profile-form" loading={saveMutation.isPending}>
            {modalMode === 'clone' ? '创建副本' : '保存配置'}
          </Button>
        </div>
      </Modal>

      {/* Links & Token Modal */}
      <Modal
        open={Boolean(linksModalProfile)}
        onClose={() => setLinksModalProfile(null)}
        title={`订阅分发链接 / ${linksModalProfile?.name ?? ''}`}
        subtitle="支持通用自适应链接或各客户端专用直链"
        maxWidth="max-w-2xl"
      >
        {linksModalProfile && (
          <div className="space-y-4">
            {/* Auto UA link */}
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/40">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-indigo-900 dark:text-indigo-200">
                  通用智能链接 (根据客户端 User-Agent 自动匹配格式)
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="xs"
                    variant="primary"
                    className="gap-1 shadow-xs"
                    onClick={() => {
                      const url = getUrlForTarget(linksModalProfile, 'auto');
                      setLaunchState({ open: true, title: linksModalProfile.name, url });
                    }}
                    title="调起本地 Clash / 小火箭等客户端"
                  >
                    <Zap className="h-3 w-3 fill-current" /> 调起客户端
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={async () => {
                      const url = getUrlForTarget(linksModalProfile, 'auto');
                      if (await copyToClipboard(url)) toast.success('已复制通用链接');
                    }}
                  >
                    <Copy className="h-3 w-3" /> 复制
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      setQrState({
                        open: true,
                        title: `${linksModalProfile.name} (自动识别)`,
                        url: getUrlForTarget(linksModalProfile, 'auto'),
                      })
                    }
                  >
                    <QrCode className="h-3 w-3" /> 二维码
                  </Button>
                </div>
              </div>
              <p className="mt-2 break-all font-mono text-xs text-indigo-950 dark:text-indigo-100">
                {getUrlForTarget(linksModalProfile, 'auto')}
              </p>
            </div>

            {/* Client-specific links */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                指定客户端专用链接
              </p>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                {TARGET_FORMATS.map((fmt) => {
                  const url = getUrlForTarget(linksModalProfile, fmt);
                  const meta = TARGET_FORMAT_META[fmt];
                  return (
                    <div
                      key={fmt}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {meta.label}
                          </span>
                          <span className="text-[11px] text-slate-400">{meta.capability}</span>
                        </div>
                        <p className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {url}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          size="xs"
                          variant="outline"
                          className="gap-1 text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/50"
                          onClick={() => {
                            const clientKey = TARGET_TO_CLIENT[fmt];
                            const schemeUrl = getClientSchemeUrl(
                              clientKey,
                              url,
                              linksModalProfile.name,
                            );
                            launchClient(schemeUrl);
                            toast.success(
                              `正在唤起 ${meta.shortLabel}`,
                              '若未自动唤醒，请确认本地已安装对应客户端',
                            );
                          }}
                          title={`直接调起 ${meta.shortLabel} 客户端`}
                        >
                          <ExternalLink className="h-3 w-3" /> 调起
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={async () => {
                            if (await copyToClipboard(url))
                              toast.success(`已复制 ${meta.shortLabel} 链接`);
                          }}
                          title="复制订阅链接"
                        >
                          <Copy className="h-3 w-3" />
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() =>
                            setQrState({
                              open: true,
                              title: `${linksModalProfile.name} (${meta.shortLabel})`,
                              url,
                            })
                          }
                          title="显示二维码"
                        >
                          <QrCode className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Rotate Token */}
            <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50/50 px-4 py-3 dark:border-rose-900/60 dark:bg-rose-950/40">
              <div>
                <p className="text-xs font-semibold text-rose-900 dark:text-rose-200">
                  重置订阅 Token
                </p>
                <p className="text-[11px] text-rose-700 dark:text-rose-300">
                  若订阅链接泄露，重置后旧链接将立即返回 404
                </p>
              </div>
              <Button
                size="xs"
                variant="danger"
                loading={rotateMutation.isPending}
                onClick={() => {
                  if (confirm('确定要轮换 Token 吗？所有客户端需更新为新链接。')) {
                    rotateMutation.mutate(linksModalProfile.id);
                  }
                }}
              >
                <RefreshCw className="h-3 w-3" /> 轮换 Token
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <QrModal
        open={qrState.open}
        onClose={() => setQrState((p) => ({ ...p, open: false }))}
        title={qrState.title}
        url={qrState.url}
      />

      <ClientLaunchModal
        open={Boolean(launchState?.open)}
        onClose={() => setLaunchState(null)}
        title={launchState?.title ?? ''}
        url={launchState?.url ?? ''}
      />
    </div>
  );
}
