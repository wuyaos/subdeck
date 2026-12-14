import {
  type CreateProfileRequest,
  getPlatformRoleEntry,
  type PlatformRole,
  type PlatformRoleEntry,
  type ProfileSummaryDto,
} from '@subdeck/shared';

/** ProfilesPage 表单 state 的稳定形状（含 v2.1 新增 defaultPlatform）。 */
export interface ProfileFormState {
  name: string;
  description: string;
  templateId: string;
  sourceIds: string[];
  includeAllManualNodes: boolean;
  manualNodeIds: string[];
  defaultTarget: ProfileSummaryDto['defaultTarget'];
  defaultPlatform: PlatformRole;
  ipv6: '' | 'true' | 'false';
  threshold: string;
  groupEmoji: '' | 'true' | 'false';
  enabled: boolean;
  autoSyncOnFetch: boolean;
}

/** 新建表单默认值（与原 openCreate 字面量完全一致 + defaultPlatform: 'auto'）。 */
export function createEmptyProfileForm(): ProfileFormState {
  return {
    name: '',
    description: '',
    templateId: '',
    sourceIds: [],
    includeAllManualNodes: true,
    manualNodeIds: [],
    defaultTarget: 'auto',
    defaultPlatform: 'auto',
    ipv6: '',
    threshold: '',
    groupEmoji: '',
    enabled: true,
    autoSyncOnFetch: false,
  };
}

/** Profile → 表单 state（clone 时传 nameOverride 沿用其余字段）。 */
export function buildProfileFormState(
  p: ProfileSummaryDto,
  nameOverride?: string,
): ProfileFormState {
  return {
    name: nameOverride ?? p.name,
    description: p.description,
    templateId: p.templateId,
    sourceIds: [...p.sourceIds],
    includeAllManualNodes: p.includeAllManualNodes,
    manualNodeIds: [...p.manualNodeIds],
    defaultTarget: p.defaultTarget,
    defaultPlatform: p.defaultPlatform,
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
  };
}

/** 表单 state → create/update 请求体（defaultPlatform 透传）。 */
export function buildProfilePayload(form: ProfileFormState): CreateProfileRequest {
  return {
    name: form.name.trim(),
    description: form.description,
    templateId: form.templateId,
    sourceIds: form.sourceIds,
    includeAllManualNodes: form.includeAllManualNodes,
    manualNodeIds: form.includeAllManualNodes ? [] : form.manualNodeIds,
    defaultTarget: form.defaultTarget,
    defaultPlatform: form.defaultPlatform,
    queryOverrides: {
      ...(form.ipv6 !== '' ? { ipv6: form.ipv6 === 'true' } : {}),
      ...(form.threshold !== '' ? { threshold: Math.max(0, Number(form.threshold) || 0) } : {}),
      ...(form.groupEmoji !== '' ? { groupEmoji: form.groupEmoji === 'true' } : {}),
    },
    enabled: form.enabled,
    autoSyncOnFetch: form.autoSyncOnFetch,
  };
}

/** 非 'auto' 平台的徽章条目（'auto' 返回 undefined 表示不显示徽章）。 */
export function profilePlatformEntry(p: {
  defaultPlatform: PlatformRole;
}): PlatformRoleEntry | undefined {
  const entry = getPlatformRoleEntry(p.defaultPlatform);
  return entry && entry.id !== 'auto' ? entry : undefined;
}
