import type { ProfileDetailDto } from '@subdeck/shared';
import { type QueryClient, useMutation, useQuery } from '@tanstack/react-query';
import type { Dispatch, SetStateAction } from 'react';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import type { useToast } from '@/components/ui/Toast';
import { buildProfilePayload, type ProfileFormState } from '../profile-form';

/**
 * ProfilesPage 的数据查询与变更（自原页面组件原样搬入）：
 * 4 个 useQuery + 3 个 useMutation，调用顺序与依赖保持不变。
 */
export function useProfilesQueries({
  qc,
  toast,
  form,
  editingId,
  setEditModalOpen,
  setLinksModalProfile,
}: {
  qc: QueryClient;
  toast: ReturnType<typeof useToast>;
  form: ProfileFormState;
  editingId: string | null;
  setEditModalOpen: Dispatch<SetStateAction<boolean>>;
  setLinksModalProfile: Dispatch<SetStateAction<ProfileDetailDto | null>>;
}) {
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

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = buildProfilePayload(form);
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

  return {
    profilesQuery,
    templatesQuery,
    sourcesQuery,
    manualNodesQuery,
    saveMutation,
    rotateMutation,
    deleteMutation,
  };
}
