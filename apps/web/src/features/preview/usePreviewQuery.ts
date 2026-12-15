import type { PreviewTemplateResponse, TargetFormat } from '@subdeck/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { useToast } from '@/components/ui/Toast';

/**
 * PreviewPage 的查询与预览编译状态（自 PreviewPage 原样抽离）：
 * 3 个列表 useQuery、4 个默认值同步 useEffect、previewMutation 及其依赖的表单 state。
 */
export function usePreviewQuery({ initialProfileId }: { initialProfileId?: string | null }) {
  const toast = useToast();

  const [mode, setMode] = useState<'profile' | 'custom'>(initialProfileId ? 'profile' : 'custom');
  const [selectedProfileId, setSelectedProfileId] = useState<string>(initialProfileId ?? '');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [includeAllManualNodes, setIncludeAllManualNodes] = useState(true);
  const [target, setTarget] = useState<TargetFormat>('mihomo');
  const [ipv6Override, setIpv6Override] = useState<'' | 'true' | 'false'>('');
  const [thresholdOverride, setThresholdOverride] = useState('');
  const [groupEmojiOverride, setGroupEmojiOverride] = useState<'' | 'true' | 'false'>('');

  const [previewResult, setPreviewResult] = useState<PreviewTemplateResponse | null>(null);

  const profilesQuery = useQuery({ queryKey: queryKeys.profiles.all(), queryFn: api.listProfiles });
  const templatesQuery = useQuery({
    queryKey: queryKeys.templates.all(),
    queryFn: api.listTemplates,
  });
  const sourcesQuery = useQuery({ queryKey: queryKeys.sources.all(), queryFn: api.listSources });

  const profiles = profilesQuery.data ?? [];
  const templates = templatesQuery.data ?? [];
  const sources = sourcesQuery.data ?? [];

  useEffect(() => {
    if (initialProfileId) {
      setMode('profile');
      setSelectedProfileId(initialProfileId);
    }
  }, [initialProfileId]);

  useEffect(() => {
    if (!selectedTemplateId && templates.length > 0) {
      const firstUser = templates.find((t) => !t.isBuiltin);
      setSelectedTemplateId((firstUser ?? templates[0]!).id);
    }
  }, [selectedTemplateId, templates]);

  useEffect(() => {
    if (selectedSourceIds.length === 0 && sources.length > 0) {
      setSelectedSourceIds(sources.filter((s) => s.enabled).map((s) => s.id));
    }
  }, [sources, selectedSourceIds.length]);

  useEffect(() => {
    if (!selectedProfileId && profiles.length > 0) {
      setSelectedProfileId(profiles[0]!.id);
    }
  }, [selectedProfileId, profiles]);

  const previewMutation = useMutation({
    mutationFn: async () => {
      let tplId = selectedTemplateId;
      let sourceIds = selectedSourceIds;
      let includeManual = includeAllManualNodes;
      let manualNodeIds: string[] = [];
      const queryOverrides: Record<string, unknown> = {};

      if (mode === 'profile') {
        const prof = profiles.find((p) => p.id === selectedProfileId);
        if (!prof) throw new Error('请选择一个分发配置');
        tplId = prof.templateId;
        sourceIds = prof.sourceIds;
        includeManual = prof.includeAllManualNodes;
        manualNodeIds = prof.manualNodeIds;
        Object.assign(queryOverrides, prof.queryOverrides);
      }

      if (!tplId) throw new Error('请选择一个策略模板');
      if (ipv6Override !== '') queryOverrides.ipv6 = ipv6Override === 'true';
      if (thresholdOverride !== '')
        queryOverrides.threshold = Math.max(0, Number(thresholdOverride) || 0);
      if (groupEmojiOverride !== '') queryOverrides.groupEmoji = groupEmojiOverride === 'true';

      return api.previewTemplate(tplId, {
        sourceIds,
        includeAllManualNodes: includeManual,
        manualNodeIds,
        target,
        queryOverrides,
      });
    },
    onSuccess: (res) => {
      setPreviewResult(res);
      toast.success('编译预览完成', `生成 ${res.stats.survivingNodeCount} 个存活节点`);
    },
    onError: (err) => toast.error('编译预览失败', err instanceof Error ? err.message : undefined),
  });

  return {
    mode,
    setMode,
    selectedProfileId,
    setSelectedProfileId,
    selectedTemplateId,
    setSelectedTemplateId,
    selectedSourceIds,
    setSelectedSourceIds,
    includeAllManualNodes,
    setIncludeAllManualNodes,
    target,
    setTarget,
    ipv6Override,
    setIpv6Override,
    thresholdOverride,
    setThresholdOverride,
    groupEmojiOverride,
    setGroupEmojiOverride,
    profiles,
    templates,
    sources,
    previewMutation,
    previewResult,
  };
}
