import { describe, expect, it } from 'vitest';
import {
  BUILTIN_TEMPLATES,
  CHINA_ASN_RULE_URL,
  CustomRuleSchema,
  DiagnosticSchema,
  EXCLUDE_REMARKS,
  FLAG_FRONTING_RENAME,
  OPENCLASH_APP_PROXY_TEMPLATE_IR,
  OPENCLASH_GENERAL_TEMPLATE_IR,
  OPENCLASH_ROUTER_TEMPLATE_IR,
  OPENCLASH_RULESET_CATALOG,
  ProxyNodeSchema,
  pickQureIcon,
  REGION_EMOJI_TABLE,
  RULESET_CATALOG,
  SPECIAL_EMOJI_RULES,
  TemplateIRv1Schema,
  YOUKO_EMBY_DIRECT_URL,
  YOUKO_EMBY_PROXY_URL,
  YOUKO_RULESET_CATALOG,
  YOUKO_STANDARD_TEMPLATE_IR,
} from '../src/index';

describe('TemplateIRv1 Built-in Presets & Group ID Integrity', () => {
  it('validates all 7 built-in presets against TemplateIRv1Schema', () => {
    expect(BUILTIN_TEMPLATES).toHaveLength(7);
    for (const preset of BUILTIN_TEMPLATES) {
      const parsed = TemplateIRv1Schema.parse(preset.ir);
      expect(parsed.schemaVersion).toBe(1);
    }
  });

  it('matches exact OpenClash-Rules and Youko group & ruleset counts', () => {
    expect(OPENCLASH_GENERAL_TEMPLATE_IR.groups).toHaveLength(28);
    expect(OPENCLASH_GENERAL_TEMPLATE_IR.ruleSets).toHaveLength(46);

    expect(OPENCLASH_ROUTER_TEMPLATE_IR.groups).toHaveLength(27);
    expect(OPENCLASH_ROUTER_TEMPLATE_IR.ruleSets).toHaveLength(40);

    expect(OPENCLASH_APP_PROXY_TEMPLATE_IR.groups).toHaveLength(27);
    expect(OPENCLASH_APP_PROXY_TEMPLATE_IR.ruleSets).toHaveLength(38);

    expect(YOUKO_STANDARD_TEMPLATE_IR.groups).toHaveLength(10);
    expect(YOUKO_STANDARD_TEMPLATE_IR.ruleSets).toHaveLength(YOUKO_RULESET_CATALOG.length);
    expect(YOUKO_STANDARD_TEMPLATE_IR.customRules).toHaveLength(25);
  });

  it('routes upstream AI agent rule sources before developer rules in every OpenClash preset', () => {
    const ai = OPENCLASH_RULESET_CATALOG.find((entry) => entry.id === 'oc-ai');
    expect(ai?.useLiveConverter).toBe(true);
    expect(ai?.sources.singbox).toBeUndefined();
    const ids = [
      'oc-ai',
      'acl-ai',
      'vpsdance-google-ai',
      'vpsdance-cursor',
      'vpsdance-windsurf',
      '10ium-ai',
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
      const ir = preset.ir;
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
    }

    const devGroup = OPENCLASH_GENERAL_TEMPLATE_IR.groups.find((g) => g.id === 'developer');
    expect(devGroup?.name).toBe('开发');

    const foldable = OPENCLASH_GENERAL_TEMPLATE_IR.groups.filter((g) => g.isFoldableRegionGroup);
    expect(foldable.map((g) => g.id)).toEqual([
      'auto-hk',
      'auto-tw',
      'auto-cn',
      'auto-sg',
      'auto-jp',
      'auto-us',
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

  it('validates Ruleset Catalog IDs, Loyalsoldier format fix, and Youko URLs', () => {
    const ids = new Set<string>();
    for (const entry of RULESET_CATALOG) {
      expect(entry.id).toMatch(/^[a-z0-9-]+$/);
      expect(ids.has(entry.id)).toBe(false);
      ids.add(entry.id);
    }
    expect(OPENCLASH_RULESET_CATALOG).toHaveLength(46);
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
  it('supports all 9 proxy protocols and IP-ASN custom rule', () => {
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
