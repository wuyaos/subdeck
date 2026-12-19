import { describe, expect, it } from 'vitest';
import {
  applyMultiPortPack,
  BLANK_TEMPLATE_IR,
  BUILTIN_CLEANING_PRESETS,
  BUILTIN_MULTIPORT_PACKS,
  BUILTIN_POOL_TEMPLATES,
  BUILTIN_TEMPLATES,
  CHINA_ASN_RULE_URL,
  CustomRuleSchema,
  DiagnosticSchema,
  DUSTINWIN_BINARY_TEMPLATE_IR,
  DUSTINWIN_RULESET_CATALOG,
  EXCLUDE_REMARKS,
  FLAG_FRONTING_RENAME,
  InPlaceCleaningConfigSchema,
  METACUBEX_MODERN_TEMPLATE_IR,
  METACUBEX_RULESET_CATALOG,
  MULTIPORT_GROUP_IDS,
  normalizeRenameStyle,
  OPENCLASH_APP_PROXY_TEMPLATE_IR,
  OPENCLASH_GENERAL_TEMPLATE_IR,
  OPENCLASH_MULTIPORT_TEMPLATE_IR,
  OPENCLASH_ROUTER_MULTIPORT_TEMPLATE_IR,
  OPENCLASH_ROUTER_TEMPLATE_IR,
  OPENCLASH_RULESET_CATALOG,
  ProxyNodeSchema,
  pickQureIcon,
  QueryOverridesSchema,
  REGION_EMOJI_TABLE,
  RETIRED_BUILTIN_MIGRATIONS,
  RULESET_CATALOG,
  SPECIAL_EMOJI_RULES,
  SUKKA_MINIMAL_TEMPLATE_IR,
  SUKKA_RULESET_CATALOG,
  type TemplateIRv1,
  TemplateIRv1Schema,
  YOUKO_EMBY_DIRECT_URL,
  YOUKO_EMBY_PROXY_URL,
  YOUKO_RULESET_CATALOG,
  YOUKO_STANDARD_TEMPLATE_IR,
} from '../src/index';

function assertGroupIdIntegrity(ir: TemplateIRv1) {
  const groupIds = new Set<string>();
  for (const group of ir.groups) {
    expect(groupIds.has(group.id)).toBe(false);
    groupIds.add(group.id);
    expect(group.name).not.toMatch(/\s\u200D/);
  }
  if (ir.finalTarget.kind === 'group') {
    expect(groupIds.has(ir.finalTarget.groupId)).toBe(true);
  }
  if (ir.dns.dnsProxyGroupId) {
    expect(groupIds.has(ir.dns.dnsProxyGroupId)).toBe(true);
  }
  for (const group of ir.groups) {
    if (group.dialer?.kind === 'group') {
      expect(groupIds.has(group.dialer.groupId)).toBe(true);
    }
    for (const member of group.members) {
      if (member.kind === 'group') {
        expect(groupIds.has(member.groupId)).toBe(true);
      }
    }
  }
  const ruleSetIds = new Set(ir.ruleSets.map((rs) => rs.id));
  for (const rs of ir.ruleSets) {
    if (rs.target.kind === 'group') {
      expect(groupIds.has(rs.target.groupId)).toBe(true);
    }
  }
  for (const cr of ir.customRules) {
    if (cr.target.kind === 'group') {
      expect(groupIds.has(cr.target.groupId)).toBe(true);
    }
  }
  for (const pb of ir.portBindings) {
    if (pb.target.kind === 'group') {
      expect(groupIds.has(pb.target.groupId)).toBe(true);
    }
    for (const mapping of pb.ruleMappings) {
      if (mapping.target.kind === 'group') {
        expect(groupIds.has(mapping.target.groupId)).toBe(true);
      }
      for (const rsId of mapping.ruleSetIds) {
        expect(ruleSetIds.has(rsId)).toBe(true);
      }
    }
  }
}

describe('TemplateIRv1 Built-in Presets & Group ID Integrity', () => {
  it('validates all 7 built-in presets against TemplateIRv1Schema and retired migration targets', () => {
    expect(BUILTIN_TEMPLATES).toHaveLength(7);
    const activeIds = new Set(BUILTIN_TEMPLATES.map((p) => p.id));
    for (const preset of BUILTIN_TEMPLATES) {
      const parsed = TemplateIRv1Schema.parse(preset.ir);
      expect(parsed.schemaVersion).toBe(1);
    }
    for (const [retiredId, rule] of Object.entries(RETIRED_BUILTIN_MIGRATIONS)) {
      expect(activeIds.has(retiredId)).toBe(false);
      expect(activeIds.has(rule.targetTemplateId)).toBe(true);
    }
  });

  it('matches exact group & ruleset counts across built-in and legacy-exported presets', () => {
    expect(OPENCLASH_GENERAL_TEMPLATE_IR.groups).toHaveLength(33);
    expect(OPENCLASH_GENERAL_TEMPLATE_IR.ruleSets).toHaveLength(42);

    expect(OPENCLASH_ROUTER_TEMPLATE_IR.groups).toHaveLength(32);
    expect(OPENCLASH_ROUTER_TEMPLATE_IR.ruleSets).toHaveLength(39);

    expect(OPENCLASH_APP_PROXY_TEMPLATE_IR.groups).toHaveLength(32);
    expect(OPENCLASH_APP_PROXY_TEMPLATE_IR.ruleSets).toHaveLength(37);

    expect(OPENCLASH_MULTIPORT_TEMPLATE_IR.groups).toHaveLength(38);
    expect(OPENCLASH_MULTIPORT_TEMPLATE_IR.ruleSets).toHaveLength(42);
    expect(OPENCLASH_MULTIPORT_TEMPLATE_IR.portBindings).toHaveLength(2);

    expect(OPENCLASH_ROUTER_MULTIPORT_TEMPLATE_IR.groups).toHaveLength(37);
    expect(OPENCLASH_ROUTER_MULTIPORT_TEMPLATE_IR.ruleSets).toHaveLength(39);
    expect(OPENCLASH_ROUTER_MULTIPORT_TEMPLATE_IR.portBindings).toHaveLength(2);

    expect(YOUKO_STANDARD_TEMPLATE_IR.groups).toHaveLength(14);
    expect(YOUKO_STANDARD_TEMPLATE_IR.ruleSets).toHaveLength(YOUKO_RULESET_CATALOG.length);
    expect(YOUKO_STANDARD_TEMPLATE_IR.customRules).toHaveLength(25);

    expect(METACUBEX_MODERN_TEMPLATE_IR.groups).toHaveLength(23);
    expect(METACUBEX_MODERN_TEMPLATE_IR.ruleSets).toHaveLength(33);

    expect(DUSTINWIN_BINARY_TEMPLATE_IR.groups).toHaveLength(21);
    expect(DUSTINWIN_BINARY_TEMPLATE_IR.ruleSets).toHaveLength(14);

    expect(SUKKA_MINIMAL_TEMPLATE_IR.groups).toHaveLength(21);
    expect(SUKKA_MINIMAL_TEMPLATE_IR.ruleSets).toHaveLength(13);

    expect(BLANK_TEMPLATE_IR.groups).toHaveLength(1);
    expect(BLANK_TEMPLATE_IR.ruleSets).toHaveLength(0);

    // Key ordering & anti-split-brain invariants
    const ocLanIdx = OPENCLASH_GENERAL_TEMPLATE_IR.ruleSets.findIndex((r) => r.id === 'acl-lan');
    const ocFbIdx = OPENCLASH_GENERAL_TEMPLATE_IR.ruleSets.findIndex(
      (r) => r.id === 'bm7-facebook',
    );
    expect(ocLanIdx).toBeGreaterThanOrEqual(0);
    expect(ocLanIdx).toBeLessThan(ocFbIdx);

    const mcxIds = METACUBEX_MODERN_TEMPLATE_IR.ruleSets.map((r) => r.id);
    expect(mcxIds).not.toContain('mcx-geolocation-cn');
    expect(mcxIds.indexOf('mcx-steam-cn')).toBeGreaterThanOrEqual(0);
    expect(mcxIds.indexOf('mcx-steam-cn')).toBeLessThan(mcxIds.indexOf('mcx-steam'));

    const dwIds = DUSTINWIN_BINARY_TEMPLATE_IR.ruleSets.map((r) => r.id);
    expect(dwIds.indexOf('mcx-telegram')).toBeGreaterThanOrEqual(0);
    expect(dwIds.indexOf('mcx-telegram')).toBeLessThan(dwIds.indexOf('dw-telegramip'));
  });

  it('enforces unified 5-tier ordering and 4-region AI fallback + qualitySort', () => {
    const core15 = [
      'proxy',
      'auto',
      'manual-1',
      'ai',
      'ai-us',
      'ai-jp',
      'ai-tw',
      'ai-sg',
      'auto-hk',
      'auto-tw',
      'auto-sg',
      'auto-jp',
      'auto-us',
      'auto-other',
      'low-rate',
    ];

    for (const preset of [
      OPENCLASH_GENERAL_TEMPLATE_IR,
      OPENCLASH_ROUTER_TEMPLATE_IR,
      OPENCLASH_APP_PROXY_TEMPLATE_IR,
      OPENCLASH_MULTIPORT_TEMPLATE_IR,
      OPENCLASH_ROUTER_MULTIPORT_TEMPLATE_IR,
      METACUBEX_MODERN_TEMPLATE_IR,
      DUSTINWIN_BINARY_TEMPLATE_IR,
      SUKKA_MINIMAL_TEMPLATE_IR,
    ]) {
      expect(preset.groups.slice(0, core15.length).map((g) => g.id)).toEqual(core15);
    }

    // Tier 5 port groups sit at the very bottom on multiport presets
    for (const multiport of [
      OPENCLASH_MULTIPORT_TEMPLATE_IR,
      OPENCLASH_ROUTER_MULTIPORT_TEMPLATE_IR,
    ]) {
      expect(multiport.groups.slice(-5).map((g) => g.id)).toEqual([
        'port-17890-ai',
        'port-17890-proxy',
        'port-17890-scraper-jp',
        'port-17890-scraper-nojp',
        'direct-27890',
      ]);
    }

    // ai-us / ai-jp / ai-tw / ai-sg use fallback + qualitySort across all non-blank presets (incl. Youko)
    for (const entry of BUILTIN_TEMPLATES) {
      if (entry.presetKey === 'blank') continue;
      for (const aiGroupId of ['ai-us', 'ai-jp', 'ai-tw', 'ai-sg']) {
        const g = entry.ir.groups.find((item) => item.id === aiGroupId);
        expect(g?.type).toBe('fallback');
        expect(g?.qualitySort).toEqual({
          enabled: true,
          prioritizeResidential: true,
          preferredChecks: ['openai', 'claude', 'gemini'],
        });
        expect(g?.healthCheck).toEqual({
          url: 'https://cp.cloudflare.com/generate_204',
          intervalSec: 180,
          timeoutMs: 5000,
          maxFailedTimes: 2,
        });
      }
    }

    // Youko my-ai wires ai-us -> ai-jp -> ai-tw -> ai-sg -> compliant AI matcher
    const myAi = YOUKO_STANDARD_TEMPLATE_IR.groups.find((g) => g.id === 'my-ai');
    expect(myAi?.members[0]).toEqual({ kind: 'group', groupId: 'ai-us' });
    expect(myAi?.members[1]).toEqual({ kind: 'group', groupId: 'ai-jp' });
    expect(myAi?.members[2]).toEqual({ kind: 'group', groupId: 'ai-tw' });
    expect(myAi?.members[3]).toEqual({ kind: 'group', groupId: 'ai-sg' });
    expect(myAi?.members[4]?.kind).toBe('dynamic');

    // OpenClash pt-proxy prioritizes low-rate -> proxy; manual-2 & auto-cn stay hidden for compat
    const ptProxy = OPENCLASH_GENERAL_TEMPLATE_IR.groups.find((g) => g.id === 'pt-proxy');
    expect(ptProxy?.members[0]).toEqual({ kind: 'group', groupId: 'low-rate' });
    expect(ptProxy?.members[1]).toEqual({ kind: 'group', groupId: 'proxy' });
    expect(OPENCLASH_GENERAL_TEMPLATE_IR.groups.find((g) => g.id === 'manual-2')?.hidden).toBe(
      true,
    );
    expect(OPENCLASH_GENERAL_TEMPLATE_IR.groups.find((g) => g.id === 'auto-cn')?.hidden).toBe(true);
  });

  it('routes upstream AI agent rule sources before developer rules in every OpenClash preset', () => {
    const ai = OPENCLASH_RULESET_CATALOG.find((entry) => entry.id === 'oc-ai');
    expect(ai?.useLiveConverter).toBe(true);
    expect(ai?.sources.singbox).toBeUndefined();
    const ids = [
      'oc-ai',
      'mcx-category-ai-chat-not-cn',
      'vpsdance-google-ai',
      'vpsdance-cursor',
      'vpsdance-windsurf',
    ];
    for (const preset of [
      OPENCLASH_GENERAL_TEMPLATE_IR,
      OPENCLASH_ROUTER_TEMPLATE_IR,
      OPENCLASH_APP_PROXY_TEMPLATE_IR,
    ]) {
      const start = preset.ruleSets.findIndex((entry) => entry.id === 'oc-ai');
      expect(preset.ruleSets.slice(start, start + ids.length).map((entry) => entry.id)).toEqual(
        ids,
      );
      expect(preset.ruleSets[start + ids.length]?.id).toBe('oc-developer');
      const ocAi = preset.ruleSets.find((ruleSet) => ruleSet.id === 'oc-ai');
      expect(ocAi?.excludedItems).toContain('DOMAIN-SUFFIX,bing.com.cn');
      expect(
        preset.customRules.some(
          (r) =>
            r.type === 'DOMAIN' &&
            r.value === 'api.github.com' &&
            r.target.kind === 'group' &&
            r.target.groupId === 'developer',
        ),
      ).toBe(true);
      const mcxAi = preset.ruleSets.find((ruleSet) => ruleSet.id === 'mcx-category-ai-chat-not-cn');
      expect(mcxAi?.target).toEqual({ kind: 'group', groupId: 'ai' });
      expect(mcxAi?.sources.mihomo).toMatchObject({ behavior: 'domain', format: 'mrs' });
      expect(mcxAi?.sources.singbox).toMatchObject({ format: 'binary' });
      for (const id of ids.slice(2)) {
        const entry = preset.ruleSets.find((ruleSet) => ruleSet.id === id);
        expect(entry?.target).toEqual({ kind: 'group', groupId: 'ai' });
        expect(entry?.useLiveConverter).toBe(true);
        expect(entry?.sources.mihomo).toMatchObject({ behavior: 'classical', format: 'yaml' });
      }
    }
  });

  it('maintains immutable groupId integrity and strips stray post-space ZWJ', () => {
    for (const preset of BUILTIN_TEMPLATES) {
      assertGroupIdIntegrity(preset.ir);
    }

    const devGroup = OPENCLASH_GENERAL_TEMPLATE_IR.groups.find((g) => g.id === 'developer');
    expect(devGroup?.name).toBe('开发');

    const foldable = OPENCLASH_GENERAL_TEMPLATE_IR.groups.filter((g) => g.isFoldableRegionGroup);
    expect(foldable.map((g) => g.id)).toEqual([
      'auto-hk',
      'auto-tw',
      'auto-sg',
      'auto-jp',
      'auto-us',
      'auto-cn',
    ]);
    expect(foldable.every((g) => g.foldWhenWeak)).toBe(true);
    expect(
      OPENCLASH_GENERAL_TEMPLATE_IR.groups.find((g) => g.id === 'auto-other')?.isFallbackOtherGroup,
    ).toBe(true);
  });

  it('compiles all group rawRegex strings cleanly in JS u-mode', () => {
    for (const preset of BUILTIN_TEMPLATES) {
      for (const group of preset.ir.groups) {
        for (const member of group.members) {
          if (member.kind === 'dynamic' && member.matcher.rawRegex) {
            const rawRegex = member.matcher.rawRegex;
            expect(() => new RegExp(rawRegex, 'u')).not.toThrow();
          }
        }
      }
    }
  });
});

describe('Orthogonal Multi-Port Pack Composer (applyMultiPortPack)', () => {
  it('composes ai-scraper-dual, ai-isolated-single, and none cleanly across diverse presets', () => {
    const targets = [
      OPENCLASH_GENERAL_TEMPLATE_IR,
      YOUKO_STANDARD_TEMPLATE_IR,
      METACUBEX_MODERN_TEMPLATE_IR,
      DUSTINWIN_BINARY_TEMPLATE_IR,
      SUKKA_MINIMAL_TEMPLATE_IR,
      BLANK_TEMPLATE_IR,
    ];

    for (const baseIr of targets) {
      const dual = applyMultiPortPack(baseIr, 'ai-scraper-dual');
      expect(() => TemplateIRv1Schema.parse(dual)).not.toThrow();
      assertGroupIdIntegrity(dual);
      expect(dual.portBindings).toHaveLength(2);
      expect(dual.portBindings.map((pb) => pb.port)).toEqual([17890, 27890]);
      const hasScraperJp = baseIr.ruleSets.some((rs) => rs.id === 'oc-scraper-jp');
      const hasScraperNoJp = baseIr.ruleSets.some((rs) => rs.id === 'oc-scraper-nojp');
      const expectedPortGroups = [
        'port-17890-ai',
        'port-17890-proxy',
        ...(hasScraperJp ? ['port-17890-scraper-jp'] : []),
        ...(hasScraperNoJp ? ['port-17890-scraper-nojp'] : []),
        'direct-27890',
      ];
      expect(dual.groups.slice(-expectedPortGroups.length).map((g) => g.id)).toEqual(
        expectedPortGroups,
      );

      const single = applyMultiPortPack(dual, 'ai-isolated-single');
      expect(() => TemplateIRv1Schema.parse(single)).not.toThrow();
      assertGroupIdIntegrity(single);
      expect(single.portBindings).toHaveLength(1);
      expect(single.portBindings[0]?.port).toBe(17890);
      expect(single.portBindings[0]?.routingMode).toBe('sub-rules');
      expect(single.portBindings[0]?.bypassLanAndCn).toBe(true);
      expect(single.groups[single.groups.length - 1]?.id).toBe('port-17890-ai');
      expect(single.groups.some((g) => g.id === 'direct-27890')).toBe(false);

      const stripped = applyMultiPortPack(dual, 'none');
      expect(() => TemplateIRv1Schema.parse(stripped)).not.toThrow();
      assertGroupIdIntegrity(stripped);
      expect(stripped.portBindings).toEqual([]);
      expect(stripped.groups.some((g) => MULTIPORT_GROUP_IDS.has(g.id))).toBe(false);
      expect(stripped.groups.map((g) => g.id)).toEqual(baseIr.groups.map((g) => g.id));
    }

    // MetaCubeX dual maps only MetaCubeX AI rulesets (not OpenClash scraper rulesets)
    const mcxDual = applyMultiPortPack(METACUBEX_MODERN_TEMPLATE_IR, 'ai-scraper-dual');
    const mcxAiMapping = mcxDual.portBindings[0]?.ruleMappings.find(
      (m) => m.target.kind === 'group' && m.target.groupId === 'port-17890-ai',
    );
    expect(mcxAiMapping?.ruleSetIds).toContain('mcx-openai');
    expect(mcxAiMapping?.ruleSetIds).toContain('mcx-cursor');
    expect(mcxAiMapping?.ruleSetIds).toContain('mcx-xai');
    const mcxDevMapping = mcxDual.portBindings[0]?.ruleMappings.find(
      (m) => m.target.kind === 'group' && m.target.groupId === 'port-17890-proxy',
    );
    expect(mcxDevMapping?.ruleSetIds).toContain('mcx-github');
    expect(mcxDevMapping?.ruleSetIds).toContain('mcx-docker');
    expect(mcxDevMapping?.ruleSetIds).toContain('mcx-jetbrains');
    expect(
      mcxDual.portBindings[0]?.ruleMappings.some((m) => m.ruleSetIds.includes('oc-scraper-jp')),
    ).toBe(false);
    expect(mcxDual.groups.some((g) => g.id.includes('scraper'))).toBe(false);
  });
});

describe('Cleaning Presets, Rename Style Normalization, Pool Templates & Multi-Port DTOs', () => {
  it('normalizes legacy and canonical rename styles and defaults to ai_focused', () => {
    expect(InPlaceCleaningConfigSchema.parse({}).renameStyle).toBe('ai_focused');
    expect(InPlaceCleaningConfigSchema.parse({ renameStyle: 'region_quality' }).renameStyle).toBe(
      'region_quality',
    );
    expect(InPlaceCleaningConfigSchema.parse({ renameStyle: 'minimal' }).renameStyle).toBe(
      'minimal',
    );

    expect(normalizeRenameStyle('minimal')).toBe('standard');
    expect(normalizeRenameStyle('region_quality')).toBe('ai_focused');
    expect(normalizeRenameStyle('standard')).toBe('standard');
    expect(normalizeRenameStyle('ai_focused')).toBe('ai_focused');
    expect(normalizeRenameStyle('geek_full')).toBe('geek_full');
    expect(normalizeRenameStyle('raw')).toBe('raw');
  });

  it('exposes 3 cleaning presets, 4 pool templates, and 3 multi-port pack descriptors', () => {
    expect(BUILTIN_CLEANING_PRESETS.map((p) => p.id)).toEqual(['daily', 'ai_pro', 'geek']);
    expect(BUILTIN_CLEANING_PRESETS[0]?.config.maxRate).toBe(1.5);
    expect(BUILTIN_CLEANING_PRESETS[1]?.config.renameStyle).toBe('ai_focused');
    expect(BUILTIN_CLEANING_PRESETS[2]?.config.stripDeadNodes).toBe(false);
    expect(BUILTIN_CLEANING_PRESETS[2]?.config.dedupIp).toBe(false);

    expect(BUILTIN_POOL_TEMPLATES.map((t) => t.id)).toEqual([
      'pool-all-main',
      'pool-mobile-lite',
      'pool-ai-isolated',
      'pool-quality-residential',
    ]);
    expect(BUILTIN_POOL_TEMPLATES[2]?.spec.excludeRegions).toEqual([
      'HK',
      'MO',
      'CN',
      'RU',
      'BY',
      'KP',
      'IR',
    ]);
    expect(BUILTIN_POOL_TEMPLATES[3]?.spec.onlyQuality).toBe(true);

    expect(BUILTIN_MULTIPORT_PACKS.map((p) => p.id)).toEqual([
      'none',
      'ai-scraper-dual',
      'ai-isolated-single',
    ]);
    expect(QueryOverridesSchema.parse({ multiPortPack: 'ai-scraper-dual' }).multiPortPack).toBe(
      'ai-scraper-dual',
    );
  });
});

describe('Emoji Rules, Exclude Remarks, Flag-Fronting, Icon Map & Catalog', () => {
  it('compiles all 116 regions and 16 special rules with zero syntax errors', () => {
    expect(REGION_EMOJI_TABLE).toHaveLength(116);
    expect(SPECIAL_EMOJI_RULES).toHaveLength(16);

    expect(REGION_EMOJI_TABLE[0]?.flag).toBe('🇺🇸');
    expect(REGION_EMOJI_TABLE.filter((r) => r.allowCN).map((r) => r.flag)).toEqual([
      '🇭🇰',
      '🇹🇼',
      '🇲🇴',
    ]);

    for (const region of REGION_EMOJI_TABLE) {
      expect(() => new RegExp(region.zh, 'u')).not.toThrow();
      expect(() => new RegExp(region.en, 'iu')).not.toThrow();
    }

    for (const rule of SPECIAL_EMOJI_RULES) {
      expect(() => new RegExp(rule.pattern, rule.flags)).not.toThrow();
    }
  });

  it('compiles EXCLUDE_REMARKS and FLAG_FRONTING_RENAME accurately', () => {
    const excludeRe = new RegExp(EXCLUDE_REMARKS.pattern, EXCLUDE_REMARKS.flags);
    expect(excludeRe.test('官网：example.com')).toBe(true);
    expect(excludeRe.test('剩余流量：100 GB')).toBe(true);
    expect(excludeRe.test('流量剩余 50GB')).toBe(true);
    expect(excludeRe.test('Traffic: 100GB')).toBe(true);
    expect(excludeRe.test('🇭🇰 香港 IEPL 01')).toBe(false);
    // Regression: multiplier/billing/ISP/Premium/GB real nodes must never be blocked as info_node
    expect(excludeRe.test('🇸🇬SG高倍01 3x流量')).toBe(false);
    expect(excludeRe.test('🇹🇼TW高倍家宽01 3x流量 IEPL')).toBe(false);
    expect(excludeRe.test('🇺🇸US高倍 3x流量')).toBe(false);
    expect(excludeRe.test('🇯🇵JP高倍 3x流量')).toBe(false);
    expect(excludeRe.test('🇺🇸 美国 ISP 住宅 01')).toBe(false);
    expect(excludeRe.test('🇯🇵 JP Premium IEPL 01')).toBe(false);
    expect(excludeRe.test('🇬🇧 GB 伦敦 10Gbps 01')).toBe(false);

    const renameRe = new RegExp(FLAG_FRONTING_RENAME.pattern, FLAG_FRONTING_RENAME.flags);
    expect(
      '香港 🇭🇰 01'
        .replace(renameRe, FLAG_FRONTING_RENAME.replace)
        .replace(/\s{2,}/g, ' ')
        .trim(),
    ).toBe('🇭🇰 香港 01');
    expect(
      '[AirportA] 香港 🇭🇰 01'
        .replace(renameRe, FLAG_FRONTING_RENAME.replace)
        .replace(/\s{2,}/g, ' ')
        .trim(),
    ).toBe('[AirportA] 🇭🇰 香港 01');
    expect('[AirportA] 🇭🇰 香港 01'.replace(renameRe, FLAG_FRONTING_RENAME.replace)).toBe(
      '[AirportA] 🇭🇰 香港 01',
    );
  });

  it('resolves Qure icons with 刮削日本 before 刮削 and Youko service icons', () => {
    expect(pickQureIcon('🕸 刮削🇯🇵')).toContain('/Japan.png');
    expect(pickQureIcon('刮削日本')).toContain('/Japan.png');
    expect(pickQureIcon('🕸 刮削')).toContain('/Media.png');
    expect(pickQureIcon('Emby代理')).toContain('/Emby.png');
    expect(pickQureIcon('APPLE')).toContain('/Apple.png');
    expect(pickQureIcon('Netflix')).toContain('/Netflix.png');
    expect(pickQureIcon('Disney')).toContain('/Disney.png');
    expect(pickQureIcon('Spotify')).toContain('/Spotify.png');
  });

  it('validates Ruleset Catalog IDs, MetaCubeX/DustinWin/Sukka additions, and Youko URLs', () => {
    const ids = new Set<string>();
    for (const entry of RULESET_CATALOG) {
      expect(entry.id).toMatch(/^[a-z0-9-]+$/);
      expect(ids.has(entry.id)).toBe(false);
      ids.add(entry.id);
    }
    expect(OPENCLASH_RULESET_CATALOG).toHaveLength(46);
    expect(DUSTINWIN_RULESET_CATALOG).toHaveLength(12);
    expect(SUKKA_RULESET_CATALOG).toHaveLength(12);
    expect(METACUBEX_RULESET_CATALOG.some((e) => e.id === 'mcx-xai')).toBe(true);
    expect(METACUBEX_RULESET_CATALOG.some((e) => e.id === 'mcx-perplexity')).toBe(true);
    expect(METACUBEX_RULESET_CATALOG.some((e) => e.id === 'mcx-apple-intelligence')).toBe(true);
    expect(METACUBEX_RULESET_CATALOG.some((e) => e.id === 'mcx-bilibili')).toBe(true);
    expect(METACUBEX_RULESET_CATALOG.some((e) => e.id === 'mcx-steam')).toBe(true);

    for (const dw of DUSTINWIN_RULESET_CATALOG) {
      expect(dw.sources.mihomo?.format).toBe('mrs');
      expect(dw.sources.singbox?.format).toBe('binary');
    }
    for (const skk of SUKKA_RULESET_CATALOG) {
      expect(skk.sources.mihomo?.format).toBe('text');
      expect(skk.singboxApprox?.url).toContain('.srs');
      expect(skk.sources.singbox?.format).toBe('binary');
    }

    const loyal = OPENCLASH_RULESET_CATALOG.find((e) => e.id === 'loyal-applications');
    expect(loyal?.sources.mihomo?.format).toBe('yaml');
    expect(loyal?.useLiveConverter).toBe(true);

    expect(
      YOUKO_RULESET_CATALOG.find((e) => e.id === 'youko-emby-direct')?.sources.mihomo?.url,
    ).toBe(YOUKO_EMBY_DIRECT_URL);
    expect(
      YOUKO_RULESET_CATALOG.find((e) => e.id === 'youko-emby-proxy')?.sources.mihomo?.url,
    ).toBe(YOUKO_EMBY_PROXY_URL);
    expect(YOUKO_RULESET_CATALOG.find((e) => e.id === 'youko-cn-asn')?.sources.mihomo?.url).toBe(
      CHINA_ASN_RULE_URL,
    );
  });
});

describe('ProxyNode, IP-ASN CustomRule, and Diagnostic Schemas', () => {
  it('supports all 10 proxy protocols and IP-ASN custom rule', () => {
    const protocols = [
      'vless',
      'vmess',
      'trojan',
      'ss',
      'hysteria2',
      'tuic',
      'wireguard',
      'socks5',
      'http',
      'anytls',
    ] as const;
    for (const protocol of protocols) {
      const node = ProxyNodeSchema.parse({
        id: `node-${protocol}`,
        name: `Test ${protocol}`,
        protocol,
        server: '1.2.3.4',
        port: 443,
      });
      expect(node.protocol).toBe(protocol);
    }

    const asnRule = CustomRuleSchema.parse({
      id: 'asn-1',
      type: 'IP-ASN',
      value: '4134',
      target: { kind: 'builtin', target: 'DIRECT' },
      noResolve: true,
    });
    expect(asnRule.type).toBe('IP-ASN');

    const diag = DiagnosticSchema.parse({
      code: 'SINGBOX_RULESET_MISSING',
      severity: 'warn',
      stage: 'compile',
      message: 'Rule-set lacks Sing-box source',
    });
    expect(diag.code).toBe('SINGBOX_RULESET_MISSING');
  });
});

describe('TemplateIRv1 portBindings schema', () => {
  it('defaults portBindings to empty array and parses direct-proxy / sub-rules bindings', () => {
    expect(OPENCLASH_GENERAL_TEMPLATE_IR.portBindings).toEqual([]);

    const parsed = TemplateIRv1Schema.parse({
      ...OPENCLASH_GENERAL_TEMPLATE_IR,
      portBindings: [
        {
          id: 'port-ai',
          name: 'AI 专用端口',
          port: 17890,
          routingMode: 'sub-rules',
          target: { kind: 'group', groupId: 'proxy' },
          ruleMappings: [
            { ruleSetIds: ['oc-ai', '10ium-ai'], target: { kind: 'group', groupId: 'ai' } },
          ],
        },
        {
          id: 'port-direct',
          name: '27890 直通',
          port: 27890,
          target: { kind: 'group', groupId: 'ai' },
        },
      ],
    });

    expect(parsed.portBindings).toHaveLength(2);
    expect(parsed.portBindings[0]?.routingMode).toBe('sub-rules');
    expect(parsed.portBindings[0]?.bypassLanAndCn).toBe(true);
    expect(parsed.portBindings[0]?.protocol).toBe('mixed');
    expect(parsed.portBindings[1]?.routingMode).toBe('direct-proxy');
    expect(parsed.portBindings[1]?.enabled).toBe(true);
  });
});
