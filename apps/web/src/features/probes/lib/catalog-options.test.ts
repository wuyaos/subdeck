import {
  DEFAULT_PROBE_PLUGIN_IDS,
  PROBE_DIMENSIONS,
  PROBE_PLUGIN_CATALOG,
  ProbeConfigSchema,
} from '@subdeck/shared';
import { describe, expect, it } from 'vitest';
import { toProbeConfig } from '../components/ProbeScheduleDrawer';
import {
  CF_DRIFT_FILTER_VALUE,
  deriveBadgeFilterOptionGroups,
  derivePluginOptionGroups,
  derivePluginOptions,
  getDisplayUnlockBadges,
  getUnlockBadgeCount,
  getVisibleUnlockBadges,
  matchesBadgeFilter,
  resolveDefaultPluginIds,
} from './catalog-options';

describe('目录派生插件选项', () => {
  it('覆盖 PROBE_PLUGIN_CATALOG 全部 id，且不重不漏', () => {
    const catalogIds = PROBE_PLUGIN_CATALOG.map((p) => p.id).sort();
    const optionIds = derivePluginOptions()
      .map((o) => o.id)
      .sort();
    expect(optionIds).toEqual(catalogIds);
    expect(new Set(optionIds).size).toBe(optionIds.length);
  });

  it('分组顺序与标签来自 PROBE_DIMENSIONS，展平 = 分组拼接', () => {
    const groups = derivePluginOptionGroups();
    expect(groups.map((g) => g.dimensionId)).toEqual(PROBE_DIMENSIONS.map((d) => d.id));
    expect(groups.map((g) => g.dimensionLabel)).toEqual(PROBE_DIMENSIONS.map((d) => d.label));
    expect(groups.flatMap((g) => g.plugins.map((p) => p.id)).sort()).toEqual(
      PROBE_PLUGIN_CATALOG.map((p) => p.id).sort(),
    );
  });

  it('每个选项携带 id / 名称 / 徽章 / 所属维度', () => {
    for (const opt of derivePluginOptions()) {
      const entry = PROBE_PLUGIN_CATALOG.find((p) => p.id === opt.id);
      expect(entry, `目录缺少 ${opt.id}`).toBeDefined();
      if (!entry) continue;
      expect(opt.name).toBe(entry.name);
      expect(opt.badge).toBe(entry.badge);
      expect(opt.dimensionId).toBe(entry.category);
      expect(opt.defaultEnabled).toBe(entry.defaultEnabled);
    }
  });
});

describe('目录派生徽章筛选选项', () => {
  it('含全部插件 id + 恰好一个 CF_DRIFT 派生项', () => {
    const values = deriveBadgeFilterOptionGroups().flatMap((g) => g.options.map((o) => o.value));
    expect(values).toEqual(
      expect.arrayContaining([...PROBE_PLUGIN_CATALOG.map((p) => p.id), CF_DRIFT_FILTER_VALUE]),
    );
    expect(values.filter((v) => v === CF_DRIFT_FILTER_VALUE)).toHaveLength(1);
  });
});

describe('matchesBadgeFilter', () => {
  it('CF_DRIFT 看 cfStatus === ok_drift', () => {
    expect(matchesBadgeFilter({ cfStatus: 'ok_drift', checks: {} }, CF_DRIFT_FILTER_VALUE)).toBe(
      true,
    );
    expect(matchesBadgeFilter({ cfStatus: 'ok_same', checks: {} }, CF_DRIFT_FILTER_VALUE)).toBe(
      false,
    );
    expect(matchesBadgeFilter(null, CF_DRIFT_FILTER_VALUE)).toBe(false);
  });

  it('插件项看 checks[id].ok，无健康数据视为未命中', () => {
    expect(
      matchesBadgeFilter(
        { cfStatus: null, checks: { openai: { ok: true, badge: 'GPT⁺' } } },
        'openai',
      ),
    ).toBe(true);
    expect(
      matchesBadgeFilter(
        { cfStatus: null, checks: { openai: { ok: false, badge: '' } } },
        'openai',
      ),
    ).toBe(false);
    expect(matchesBadgeFilter({ cfStatus: null, checks: {} }, 'openai')).toBe(false);
    expect(matchesBadgeFilter(null, 'openai')).toBe(false);
  });
});

describe('resolveDefaultPluginIds', () => {
  it('优先级：显式选择 > 持久化 enabledPlugins > 服务端默认 > 目录默认', () => {
    expect(resolveDefaultPluginIds(['a'], ['b'], ['c'])).toEqual(['a']);
    expect(resolveDefaultPluginIds(null, ['b'], ['c'])).toEqual(['b']);
    expect(resolveDefaultPluginIds(null, [], ['c'])).toEqual(['c']);
    expect(resolveDefaultPluginIds(null, undefined, [])).toEqual([...DEFAULT_PROBE_PLUGIN_IDS]);
  });

  it('返回副本，不与入参共享引用', () => {
    const persisted = ['x'];
    const resolved = resolveDefaultPluginIds(null, persisted);
    expect(resolved).not.toBe(persisted);
    expect(resolved).toEqual(persisted);
  });
});

describe('getVisibleUnlockBadges & toProbeConfig 回归断言', () => {
  it('排除 cf_trace / cn_redirect 内部诊断项，避免挤占流媒体/AI 解锁徽章位', () => {
    const checks = {
      cf_trace: { ok: true, badge: 'CF' },
      cn_redirect: { ok: true, badge: 'NoCN' },
      openai: { ok: true, badge: 'GPT⁺' },
      claude: { ok: true, badge: 'Claude' },
      netflix: { ok: true, badge: 'NF' },
      disney: { ok: false, badge: 'D+' },
    };
    const badges = getVisibleUnlockBadges(checks);
    expect(badges).toEqual([
      { id: 'openai', badge: 'GPT⁺' },
      { id: 'claude', badge: 'Claude' },
      { id: 'netflix', badge: 'NF' },
    ]);
    expect(getUnlockBadgeCount({ checks })).toBe(3);
  });

  it('getDisplayUnlockBadges 将多个 AI 解锁合并为单个 AI 徽章并在 title 保留明细，腾出流媒体槽位', () => {
    const checks = {
      cf_trace: { ok: true, badge: 'CF' },
      openai: { ok: true, badge: 'GPT⁺' },
      claude: { ok: true, badge: 'Claude' },
      gemini: { ok: true, badge: 'GM' },
      netflix: { ok: true, badge: 'NF' },
      disney: { ok: true, badge: 'D+' },
      youtube: { ok: true, badge: 'YT' },
    };
    expect(getDisplayUnlockBadges(checks)).toEqual([
      { id: 'ai_group', badge: 'AI', title: 'GPT⁺ · Claude · GM' },
      { id: 'netflix', badge: 'NF' },
      { id: 'disney', badge: 'D+' },
      { id: 'youtube', badge: 'YT' },
    ]);
  });

  it('toProbeConfig 将抽屉勾选的 selectedPluginIds 写入 enabledPlugins', () => {
    const base = ProbeConfigSchema.parse({});
    const updated = toProbeConfig(
      base,
      { enabled: true, cron: '0 4 * * *', alertWebhookUrl: '  ' },
      ['openai', 'netflix', 'bilibili_hmt'],
    );
    expect(updated.enabledPlugins).toEqual(['openai', 'netflix', 'bilibili_hmt']);
    expect(updated.cron).toBe('0 4 * * *');
    expect(updated.alertWebhookUrl).toBeUndefined();
  });
});
