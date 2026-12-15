import type {
  ProfileDetailDto,
  ProfileSummaryDto,
  ProfileTarget,
  TargetFormat,
} from '@subdeck/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Plus, Share2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/api/client';
import { ClientLaunchModal } from '@/components/ClientLaunchModal';
import { QrModal } from '@/components/QrModal';
import { Button, EmptyState, Modal } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { ProfileCard } from './components/ProfileCard';
import { ProfileEditorModal } from './components/ProfileEditorModal';
import { SubUrlCopyBox } from './components/SubUrlCopyBox';
import { useProfilesQueries } from './hooks/useProfilesQueries';
import {
  buildProfileFormState,
  createEmptyProfileForm,
  type ProfileFormState,
} from './profile-form';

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
  const [form, setForm] = useState<ProfileFormState>({
    name: '',
    description: '',
    templateId: '',
    sourceIds: [] as string[],
    includeAllManualNodes: true,
    manualNodeIds: [] as string[],
    defaultTarget: 'auto' as ProfileTarget,
    defaultPlatform: 'auto',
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

  const {
    profilesQuery,
    templatesQuery,
    sourcesQuery,
    manualNodesQuery,
    saveMutation,
    rotateMutation,
    deleteMutation,
  } = useProfilesQueries({ qc, toast, form, editingId, setEditModalOpen, setLinksModalProfile });

  const profiles = profilesQuery.data ?? [];
  const templates = templatesQuery.data ?? [];
  const sources = sourcesQuery.data ?? [];
  const manualNodes = manualNodesQuery.data ?? [];

  const openCreate = () => {
    setEditingId(null);
    setModalMode('create');
    const defaultTpl = templates.find((t) => !t.isBuiltin) ?? templates[0];
    setForm({
      ...createEmptyProfileForm(),
      templateId: defaultTpl?.id ?? '',
      sourceIds: sources.filter((s) => s.enabled).map((s) => s.id),
    });
    setEditModalOpen(true);
  };

  const buildFormFromProfile = (p: ProfileSummaryDto, nameOverride?: string) =>
    buildProfileFormState(p, nameOverride);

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
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
            分发中心
          </h1>
          <span className="hidden text-xs text-slate-500 dark:text-slate-400 sm:inline">
            为路由器、桌面与移动端绑定模板及安全分发 Token
          </span>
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
              <ProfileCard
                key={p.id}
                p={p}
                tplName={tplName}
                onJumpToPreview={onJumpToPreview}
                onEditTemplate={onEditTemplate}
                openLinksModal={openLinksModal}
                openLaunchProfile={openLaunchProfile}
                openClone={openClone}
                openEdit={openEdit}
                onDelete={(id) => deleteMutation.mutate(id)}
              />
            );
          })}
        </div>
      )}

      {/* Create / Edit Profile Modal */}
      <ProfileEditorModal
        editModalOpen={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        modalMode={modalMode}
        form={form}
        setForm={setForm}
        templates={templates}
        sources={sources}
        manualNodes={manualNodes}
        isSaving={saveMutation.isPending}
        onSubmit={() => saveMutation.mutate()}
      />

      {/* Links & Token Modal */}
      <Modal
        open={Boolean(linksModalProfile)}
        onClose={() => setLinksModalProfile(null)}
        title={`订阅分发链接 / ${linksModalProfile?.name ?? ''}`}
        subtitle="支持通用自适应链接或各客户端专用直链"
        maxWidth="max-w-2xl"
      >
        {linksModalProfile && (
          <SubUrlCopyBox
            linksModalProfile={linksModalProfile}
            getUrlForTarget={getUrlForTarget}
            setQrState={setQrState}
            setLaunchState={setLaunchState}
            rotateLoading={rotateMutation.isPending}
            onRotate={() => {
              if (confirm('确定要轮换 Token 吗？所有客户端需更新为新链接。')) {
                rotateMutation.mutate(linksModalProfile.id);
              }
            }}
          />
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
