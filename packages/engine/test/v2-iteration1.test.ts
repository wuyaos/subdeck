import {
  createDefaultTemplateIR,
  OPENCLASH_MULTIPORT_TEMPLATE_IR,
  type ProxyNode,
} from '@subdeck/shared';
import { describe, expect, it } from 'vitest';
import yaml from 'yaml';
import {
  clashYamlToCustomRules,
  compileTemplate,
  customRulesToClashYaml,
  inferDefaultPlatforms,
  isSafePublicHttpUrl,
  parseClashRuleEntry,
  runNodePipeline,
  sanitizeP1NodeName,
  simulateRoute,
} from '../src/index';

const SAMPLE_NODES: ProxyNode[] = [
  {
    id: 'n1',
    name: '花云 🇯🇵 东京 IEPL 0.5x 原生',
    protocol: 'vless',
    server: 'jp1.example.com',
    port: 443,
    uuid: '11111111-1111-1111-1111-111111111111',
    meta: { sourceId: 'src-a', sourceName: '花云', isManual: false },
  },
  {
    id: 'n2',
    name: '花云 日本大阪 1x BGP',
    protocol: 'vless',
    server: 'jp2.example.com',
    port: 443,
    uuid: '22222222-2222-2222-2222-222222222222',
    meta: { sourceId: 'src-a', sourceName: '花云', isManual: false },
  },
  {
    id: 'n3',
    name: 'Yue Japan 东京 2x 家宽',
    protocol: 'trojan',
    server: 'jp3.example.com',
    port: 443,
    password: 'secret',
    meta: { sourceId: 'src-b', sourceName: 'Yue', isManual: false },
  },
  {
    id: 'n4',
    name: 'My-Home-VPS,Tokyo=01',
    protocol: 'ss',
    server: 'home.example.com',
    port: 8388,
    cipher: 'aes-256-gcm',
    password: 'pwd',
    meta: { sourceId: 'manual', sourceName: 'Manual', isManual: true, detectedRegion: 'JP' },
  },
];

describe('Iteration 1: Cross-platform CustomRules & Multi-port Auto-Routing', () => {
  it('infers safe default platforms for desktop, mobile, and unix process names', () => {
    expect(inferDefaultPlatforms('PROCESS-NAME', 'Weixin.exe')).toEqual(['desktop']);
    expect(inferDefaultPlatforms('PROCESS-NAME', 'com.tencent.mm')).toEqual(['mobile']);
    expect(inferDefaultPlatforms('PROCESS-NAME', 'node')).toEqual(['desktop']);
    expect(inferDefaultPlatforms('DOMAIN-SUFFIX', 'bigmodel.cn')).toBeUndefined();
  });

  it('compiles multi-value rules to main + 17890 with auto-routing and platform filtering', () => {
    const ir = structuredClone(OPENCLASH_MULTIPORT_TEMPLATE_IR);
    ir.customRules = [
      {
        id: 'r-direct',
        enabled: true,
        position: 'top',
        type: 'DOMAIN-SUFFIX',
        value: 'bigmodel.cn',
        values: ['bigmodel.cn', 'llmapi.paratera.com'],
        ports: ['main', 'ai'],
        target: { kind: 'builtin', target: 'DIRECT' },
      },
      {
        id: 'r-win-proc',
        enabled: true,
        position: 'top',
        type: 'PROCESS-NAME',
        value: 'Weixin.exe',
        ports: ['main', 'ai'],
        platforms: ['desktop'],
        target: { kind: 'builtin', target: 'DIRECT' },
      },
      {
        id: 'r-ai-auto',
        enabled: true,
        position: 'top',
        type: 'PROCESS-NAME',
        value: 'node.exe',
        ports: ['main', 'ai'],
        platforms: ['desktop'],
        target: { kind: 'group', groupId: 'ai' },
      },
    ];

    // Desktop Mihomo
    const desktopRes = compileTemplate({
      ir,
      nodes: SAMPLE_NODES,
      target: 'mihomo',
      mode: 'preview',
      queryOverrides: { platform: 'desktop' },
    });
    const desktopDoc = yaml.parse(desktopRes.content) as Record<string, unknown>;
    const mainRules = desktopDoc.rules as string[];
    const subAi = (desktopDoc['sub-rules'] as Record<string, string[]>)['sub-port-ai'] ?? [];

    expect(mainRules).toContain('DOMAIN-SUFFIX,bigmodel.cn,DIRECT');
    expect(mainRules).toContain('DOMAIN-SUFFIX,llmapi.paratera.com,DIRECT');
    expect(mainRules).toContain('PROCESS-NAME,Weixin.exe,DIRECT');
    expect(mainRules).toContain('PROCESS-NAME,node.exe,AI');

    // Auto-routed `ai` -> `🎯 17890-AI` in sub-port-ai!
    expect(subAi).toContain('DOMAIN-SUFFIX,bigmodel.cn,DIRECT');
    expect(subAi).toContain('PROCESS-NAME,Weixin.exe,DIRECT');
    expect(subAi).toContain('PROCESS-NAME,node.exe,🎯 17890-AI');

    // Router Mihomo skips desktop process rules and sets find-process-mode: off
    const routerRes = compileTemplate({
      ir,
      nodes: SAMPLE_NODES,
      target: 'mihomo',
      mode: 'preview',
      queryOverrides: { platform: 'router' },
    });
    const routerDoc = yaml.parse(routerRes.content) as Record<string, unknown>;
    expect(routerDoc['find-process-mode']).toBe('off');
    expect((routerDoc.rules as string[]).some((r) => r.includes('Weixin.exe'))).toBe(false);
    expect((routerDoc.rules as string[]).some((r) => r.includes('bigmodel.cn'))).toBe(true);

    // Sing-box compiles port-scoped custom rules with inbound tag
    const sbRes = compileTemplate({
      ir,
      nodes: SAMPLE_NODES,
      target: 'singbox',
      mode: 'preview',
      queryOverrides: { platform: 'desktop' },
    });
    const sbDoc = JSON.parse(sbRes.content) as { route: { rules: Record<string, unknown>[] } };
    expect(
      sbDoc.route.rules.some(
        (r) =>
          Array.isArray(r.inbound) &&
          r.inbound.includes('in-port-ai') &&
          Array.isArray(r.domain_suffix) &&
          r.domain_suffix.includes('bigmodel.cn'),
      ),
    ).toBe(true);
  });

  it('supports Mihomo Party +rules and sub-rules.+sub-port-ai prepend in advancedOverrides', () => {
    const ir = structuredClone(OPENCLASH_MULTIPORT_TEMPLATE_IR);
    ir.advancedOverrides.mihomoYaml = `
+rules:
  - "DOMAIN,prepended.example.com,DIRECT"
sub-rules:
  +sub-port-ai:
    - "DOMAIN,sub-prepended.example.com,DIRECT"
`;
    const res = compileTemplate({ ir, nodes: SAMPLE_NODES, target: 'mihomo', mode: 'preview' });
    const doc = yaml.parse(res.content) as {
      rules: string[];
      'sub-rules': Record<string, string[]>;
    };
    expect(doc.rules[0]).toBe('DOMAIN,prepended.example.com,DIRECT');
    expect(doc['sub-rules']['sub-port-ai']?.[0]).toBe('DOMAIN,sub-prepended.example.com,DIRECT');
  });
});

describe('Iteration 1: Lossless Clash YAML <-> CustomRule[] Dual Mode', () => {
  it('round-trips section comments, ports, platforms, and supports +rules mapping', () => {
    const src = `
+rules:
  # — 直连进程 — [ports: main, ai] [platforms: desktop]
  - "PROCESS-NAME,Weixin.exe,DIRECT"
  - "DOMAIN-SUFFIX,bigmodel.cn,DIRECT" # 智谱
`;
    const parsed = clashYamlToCustomRules(src, OPENCLASH_MULTIPORT_TEMPLATE_IR.groups);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rules).toHaveLength(2);
    expect(parsed.rules[0]?.groupTitle).toBe('直连进程');
    expect(parsed.rules[0]?.ports).toEqual(['main', 'ai']);
    expect(parsed.rules[0]?.platforms).toEqual(['desktop']);
    expect(parsed.rules[1]?.comment).toBe('智谱');

    const serialized = customRulesToClashYaml(parsed.rules, OPENCLASH_MULTIPORT_TEMPLATE_IR.groups);
    expect(serialized).toContain('# — 直连进程 — [ports: main, ai] [platforms: desktop]');
    expect(serialized).toContain('"PROCESS-NAME,Weixin.exe,DIRECT"');
    expect(serialized).toContain('# 智谱');
  });

  it('losslessly round-trips disabled rules at head/middle/tail without polluting groupTitle and preserves regex commas', () => {
    const inputRules = [
      {
        id: 'r1',
        enabled: false,
        position: 'top' as const,
        groupTitle: '首部直连',
        type: 'PROCESS-NAME' as const,
        value: 'Weixin.exe',
        ports: ['main', 'ai'],
        platforms: ['desktop' as const],
        target: { kind: 'builtin' as const, target: 'DIRECT' as const },
        comment: '禁用微信',
      },
      {
        id: 'r2',
        enabled: true,
        position: 'top' as const,
        groupTitle: '首部直连',
        type: 'DOMAIN-SUFFIX' as const,
        value: 'bigmodel.cn',
        ports: ['main', 'ai'],
        platforms: ['desktop' as const],
        target: { kind: 'builtin' as const, target: 'DIRECT' as const },
      },
      {
        id: 'r3',
        enabled: false,
        position: 'top' as const,
        groupTitle: '正则分流',
        type: 'DOMAIN-REGEX' as const,
        value: '^foo.{1,3}\\.com$',
        ports: ['main'],
        target: { kind: 'builtin' as const, target: 'DIRECT' as const },
        noResolve: true,
        comment: '含逗号正则',
      },
      {
        id: 'r4',
        enabled: true,
        position: 'top' as const,
        groupTitle: '正则分流',
        type: 'DOMAIN-REGEX' as const,
        value: '^bar.{2,5}\\.net$',
        ports: ['main'],
        target: { kind: 'group' as const, groupId: 'ai' },
        noResolve: true,
      },
      {
        id: 'r5',
        enabled: false,
        position: 'before-final' as const,
        groupTitle: '尾部禁用',
        type: 'PROCESS-NAME' as const,
        value: 'com.tencent.mm',
        ports: ['main'],
        platforms: ['mobile' as const],
        target: { kind: 'builtin' as const, target: 'DIRECT' as const },
      },
    ];

    const yamlText = customRulesToClashYaml(inputRules, OPENCLASH_MULTIPORT_TEMPLATE_IR.groups);
    const parsed = clashYamlToCustomRules(yamlText, OPENCLASH_MULTIPORT_TEMPLATE_IR.groups);

    expect(parsed.errors).toEqual([]);
    expect(parsed.rules).toHaveLength(5);

    expect(parsed.rules[0]).toMatchObject({
      enabled: false,
      groupTitle: '首部直连',
      type: 'PROCESS-NAME',
      value: 'Weixin.exe',
      ports: ['main', 'ai'],
      platforms: ['desktop'],
      comment: '禁用微信',
    });
    expect(parsed.rules[1]).toMatchObject({
      enabled: true,
      groupTitle: '首部直连',
      type: 'DOMAIN-SUFFIX',
      value: 'bigmodel.cn',
    });
    expect(parsed.rules[2]).toMatchObject({
      enabled: false,
      groupTitle: '正则分流',
      type: 'DOMAIN-REGEX',
      value: '^foo.{1,3}\\.com$',
      noResolve: true,
      comment: '含逗号正则',
    });
    expect(parsed.rules[3]).toMatchObject({
      enabled: true,
      groupTitle: '正则分流',
      type: 'DOMAIN-REGEX',
      value: '^bar.{2,5}\\.net$',
      noResolve: true,
      target: { kind: 'group', groupId: 'ai' },
    });
    expect(parsed.rules[4]).toMatchObject({
      enabled: false,
      position: 'before-final',
      groupTitle: '尾部禁用',
      type: 'PROCESS-NAME',
      value: 'com.tencent.mm',
      platforms: ['mobile'],
    });

    // Also verify all-disabled YAML does not error or drop rules
    const firstInputRule = inputRules[0];
    if (!firstInputRule) throw new Error('Expected input rule');
    const allDisabledYaml = customRulesToClashYaml(
      [firstInputRule],
      OPENCLASH_MULTIPORT_TEMPLATE_IR.groups,
    );
    const allDisabledParsed = clashYamlToCustomRules(
      allDisabledYaml,
      OPENCLASH_MULTIPORT_TEMPLATE_IR.groups,
    );
    expect(allDisabledParsed.errors).toEqual([]);
    expect(allDisabledParsed.rules).toHaveLength(1);
    expect(allDisabledParsed.rules[0]?.enabled).toBe(false);

    // Direct parser test for comma quantifier + no-resolve
    const direct = parseClashRuleEntry('DOMAIN-REGEX,^foo.{1,3}\\.com$,DIRECT,no-resolve');
    expect(direct).toEqual({
      ok: true,
      entry: {
        type: 'DOMAIN-REGEX',
        value: '^foo.{1,3}\\.com$',
        targetRaw: 'DIRECT',
        noResolve: true,
      },
    });
  });

  it('infers platform per value for multi-value process rules when platforms is not explicitly locked (P2-3)', () => {
    const ir = structuredClone(OPENCLASH_MULTIPORT_TEMPLATE_IR);
    ir.customRules = [
      {
        id: 'r-multi-proc',
        enabled: true,
        position: 'top',
        type: 'PROCESS-NAME',
        value: 'Weixin.exe',
        values: ['Weixin.exe', 'com.tencent.mm'],
        ports: ['main'],
        target: { kind: 'builtin', target: 'DIRECT' },
      },
    ];

    const desktopDoc = yaml.parse(
      compileTemplate({
        ir,
        nodes: SAMPLE_NODES,
        target: 'mihomo',
        mode: 'preview',
        queryOverrides: { platform: 'desktop' },
      }).content,
    ) as { rules: string[] };
    expect(desktopDoc.rules).toContain('PROCESS-NAME,Weixin.exe,DIRECT');
    expect(desktopDoc.rules.some((r) => r.includes('com.tencent.mm'))).toBe(false);

    const mobileDoc = yaml.parse(
      compileTemplate({
        ir,
        nodes: SAMPLE_NODES,
        target: 'mihomo',
        mode: 'preview',
        queryOverrides: { platform: 'mobile' },
      }).content,
    ) as { rules: string[] };
    expect(mobileDoc.rules).toContain('PROCESS-NAME,com.tencent.mm,DIRECT');
    expect(mobileDoc.rules.some((r) => r.includes('Weixin.exe'))).toBe(false);

    const routerDoc = yaml.parse(
      compileTemplate({
        ir,
        nodes: SAMPLE_NODES,
        target: 'mihomo',
        mode: 'preview',
        queryOverrides: { platform: 'router' },
      }).content,
    ) as { rules: string[] };
    expect(
      routerDoc.rules.some((r) => r.includes('Weixin.exe') || r.includes('com.tencent.mm')),
    ).toBe(false);

    // Sing-box mobile gets only package_name: ['com.tencent.mm']
    const sbMobile = JSON.parse(
      compileTemplate({
        ir,
        nodes: SAMPLE_NODES,
        target: 'singbox',
        mode: 'preview',
        queryOverrides: { platform: 'mobile' },
      }).content,
    ) as { route: { rules: Array<{ package_name?: string[]; process_name?: string[] }> } };
    expect(sbMobile.route.rules.some((r) => r.package_name?.includes('com.tencent.mm'))).toBe(true);
    expect(sbMobile.route.rules.some((r) => r.process_name?.includes('Weixin.exe'))).toBe(false);

    // Route simulator matches per platform
    expect(
      simulateRoute({
        ir,
        input: 'com.tencent.mm',
        processName: 'com.tencent.mm',
        platform: 'mobile',
      }).matchSource,
    ).toBe('custom-rule');
    expect(
      simulateRoute({
        ir,
        input: 'com.tencent.mm',
        processName: 'com.tencent.mm',
        platform: 'desktop',
      }).matchSource,
    ).not.toBe('custom-rule');
  });

  it('blocks private/loopback/local URLs in isSafePublicHttpUrl SSRF guard (P2-2)', () => {
    expect(isSafePublicHttpUrl('https://raw.githubusercontent.com/user/repo/main/list.txt')).toBe(
      true,
    );
    expect(isSafePublicHttpUrl('http://1.1.1.1/rules.list')).toBe(true);
    expect(isSafePublicHttpUrl('http://localhost:3000/api')).toBe(false);
    expect(isSafePublicHttpUrl('http://127.0.0.1/secret')).toBe(false);
    expect(isSafePublicHttpUrl('http://0.0.0.0/secret')).toBe(false);
    expect(isSafePublicHttpUrl('http://[::1]/secret')).toBe(false);
    expect(isSafePublicHttpUrl('http://169.254.169.254/latest/meta-data/')).toBe(false);
    expect(isSafePublicHttpUrl('http://10.0.0.1/internal')).toBe(false);
    expect(isSafePublicHttpUrl('http://172.16.0.5/internal')).toBe(false);
    expect(isSafePublicHttpUrl('http://192.168.1.1/admin')).toBe(false);
    expect(isSafePublicHttpUrl('http://router.local/rules.txt')).toBe(false);
    expect(isSafePublicHttpUrl('file:///etc/passwd')).toBe(false);
  });
});

describe('Iteration 1: Clean-Badges Stable Slot Rename & P1 Sanitization', () => {
  it('assigns independent slot numbers per (sourceId, region), hides 1x, extracts line tags, preserves manual', () => {
    const baseIr = createDefaultTemplateIR();
    baseIr.nodePipeline.rename.preset = 'clean_badges';
    baseIr.nodePipeline.rename.cleanBadges = {
      sourceLayout: 'flag_first',
      autoHideSingleSource: true,
      preserveManualName: true,
      showMultiplier: true,
      hideOneXMultiplier: true,
      extractLineTags: true,
      maxUnlockBadges: 4,
    };

    const res = runNodePipeline(SAMPLE_NODES, baseIr.nodePipeline);
    // Only line-craft tags (IEPL, BGP) are extracted; airport marketing words (原生, 家宽) are ignored
    expect(res.nodes[0]?.name).toBe('🇯🇵 花云·日本 01 · 0.5x · IEPL');
    expect(res.nodes[1]?.name).toBe('🇯🇵 花云·日本 02 · BGP');
    expect(res.nodes[2]?.name).toBe('🇯🇵 Yue·日本 01 · 2x');
    // Manual node preserves hand-written name + adds missing flag
    expect(res.nodes[3]?.name).toBe('🇯🇵 My-Home-VPS,Tokyo=01');
    // P1 sanitization replaces `,` and `=`
    expect(sanitizeP1NodeName(res.nodes[3]?.name ?? '')).toBe('🇯🇵 My-Home-VPS，Tokyo＝01');
  });
});

describe('Iteration 1: Route Simulator with ipaddr.js', () => {
  it('matches custom rules, CIDR, private LAN, and secondary ports', () => {
    const ir = structuredClone(OPENCLASH_MULTIPORT_TEMPLATE_IR);
    ir.customRules = [
      {
        id: 'r-cidr',
        enabled: true,
        position: 'top',
        type: 'IP-CIDR',
        value: '203.0.113.0/24',
        ports: ['main'],
        target: { kind: 'group', groupId: 'proxy' },
      },
    ];

    const cidrHit = simulateRoute({ ir, input: '203.0.113.42', portId: 'main' });
    expect(cidrHit.matchSource).toBe('custom-rule');
    expect(cidrHit.targetId).toBe('proxy');

    const lan17890 = simulateRoute({ ir, input: '192.168.1.10', portId: 'ai' });
    expect(lan17890.matchSource).toBe('port-bypass');
    expect(lan17890.targetName).toBe('DIRECT');

    const direct27890 = simulateRoute({ ir, input: '192.168.1.10', portId: 'direct-node' });
    expect(direct27890.matchSource).toBe('port-direct-proxy');
    expect(direct27890.targetId).toBe('direct-27890');

    const rsHit = simulateRoute({
      ir,
      input: 'open.bigmodel.cn',
      portId: 'ai',
      ruleSetContents: { 'oc-custom-direct': 'DOMAIN-SUFFIX,bigmodel.cn\n' },
    });
    expect(rsHit.matchSource).toBe('ruleset');
    expect(rsHit.ruleSetId).toBe('oc-custom-direct');
    expect(rsHit.targetName).toBe('DIRECT');
  });
});
