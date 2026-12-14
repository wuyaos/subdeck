import type { ProfileSummaryDto } from '@subdeck/shared';
import { describe, expect, it } from 'vitest';
import {
  buildProfileFormState,
  buildProfilePayload,
  createEmptyProfileForm,
  profilePlatformEntry,
} from './profile-form';

function makeProfile(overrides: Partial<ProfileSummaryDto> = {}): ProfileSummaryDto {
  return {
    id: 'p1',
    name: '日常手机',
    description: '',
    templateId: 'tpl1',
    sourceIds: ['src1', 'src2'],
    includeAllManualNodes: true,
    manualNodeIds: ['m1'],
    tokenPrefix: 'sub',
    defaultTarget: 'auto',
    defaultPlatform: 'auto',
    queryOverrides: {},
    enabled: true,
    autoSyncOnFetch: false,
    accessCount: 0,
    lastAccessAt: null,
    lastAccessUa: null,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

describe('buildProfileFormState', () => {
  it('包含 defaultPlatform 且原样透传', () => {
    const form = buildProfileFormState(makeProfile({ defaultPlatform: 'router' }));
    expect(form.defaultPlatform).toBe('router');
  });

  it('clone（nameOverride）沿用来源 Profile 的 defaultPlatform', () => {
    const form = buildProfileFormState(makeProfile({ defaultPlatform: 'mobile' }), '日常手机 副本');
    expect(form.name).toBe('日常手机 副本');
    expect(form.defaultPlatform).toBe('mobile');
    expect(form.sourceIds).toEqual(['src1', 'src2']);
  });

  it('queryOverrides 缺省时映射为空串（ipv6/threshold/groupEmoji）', () => {
    const form = buildProfileFormState(makeProfile());
    expect(form.ipv6).toBe('');
    expect(form.threshold).toBe('');
    expect(form.groupEmoji).toBe('');
  });
});

describe('buildProfilePayload', () => {
  it('defaultPlatform 透传到请求体', () => {
    const payload = buildProfilePayload({
      ...createEmptyProfileForm(),
      name: '  家中软路由  ',
      templateId: 'tpl1',
      defaultPlatform: 'desktop',
    });
    expect(payload.defaultPlatform).toBe('desktop');
    expect(payload.name).toBe('家中软路由');
  });

  it('create 默认值为 auto 且 includeAllManualNodes=true 时清空 manualNodeIds', () => {
    const payload = buildProfilePayload(createEmptyProfileForm());
    expect(payload.defaultPlatform).toBe('auto');
    expect(payload.includeAllManualNodes).toBe(true);
    expect(payload.manualNodeIds).toEqual([]);
  });

  it('queryOverrides 仅在非空时写入', () => {
    const payload = buildProfilePayload({
      ...createEmptyProfileForm(),
      ipv6: 'true',
      threshold: '12',
    });
    expect(payload.queryOverrides).toEqual({ ipv6: true, threshold: 12 });
  });
});

describe('profilePlatformEntry', () => {
  it("非 'auto' 平台返回条目", () => {
    expect(profilePlatformEntry({ defaultPlatform: 'router' })?.label).toBe('软路由');
    expect(profilePlatformEntry({ defaultPlatform: 'all' })?.label).toBe('全端保留');
  });

  it("'auto' 返回 undefined（不显示徽章）", () => {
    expect(profilePlatformEntry({ defaultPlatform: 'auto' })).toBeUndefined();
  });
});
