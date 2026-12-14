import { OPENCLASH_GENERAL_TEMPLATE_IR, type ProxyNode } from '@subdeck/shared';
import { describe, expect, it } from 'vitest';
import yaml from 'yaml';
import { compileTemplate, rewriteRuleSourceUrl } from '../src/index';

function sampleNodes(): ProxyNode[] {
  return [
    {
      id: 'n-hk-1',
      name: '香港 01',
      protocol: 'vless',
      server: 'hk1.example.com',
      port: 443,
      uuid: '11111111-1111-1111-1111-111111111111',
      tls: { enabled: true, serverName: 'hk1.example.com' },
      transport: { type: 'tcp' },
      meta: { sourceId: 's1', sourceName: 'Airport1', isManual: false },
    },
    {
      id: 'n-us-1',
      name: '美国 01',
      protocol: 'trojan',
      server: 'us1.example.com',
      port: 443,
      password: 'pw1',
      tls: { enabled: true, serverName: 'us1.example.com' },
      meta: { sourceId: 's1', sourceName: 'Airport1', isManual: false },
    },
  ];
}

describe('rewriteRuleSourceUrl', () => {
  const rawMain =
    'https://raw.githubusercontent.com/wuyaos/OpenClash-Rules/main/rules/android-block.list';
  const rawRefsHeads =
    'https://raw.githubusercontent.com/Kwisma/ASN-List/refs/heads/main/country/CN/CN_ASN.yaml';
  const githubRawRefsHeads =
    'https://github.com/MetaCubeX/meta-rules-dat/raw/refs/heads/sing/geo/geosite/cn.srs';
  const githubRawBranch = 'https://github.com/MetaCubeX/meta-rules-dat/raw/meta/geo/geosite/cn.mrs';
  const liveConverter = 'https://sub.example.com/ruleset/acl-ban-ad.json';
  const thirdParty = 'https://rules.example.org/custom/list.yaml';
  const qureIcon = 'https://cdn.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Proxy.png';

  it('returns URL unchanged when mirror is off or omitted', () => {
    expect(rewriteRuleSourceUrl(rawMain, 'off')).toBe(rawMain);
    expect(rewriteRuleSourceUrl(githubRawRefsHeads, undefined)).toBe(githubRawRefsHeads);
  });

  it('rewrites raw.githubusercontent.com (with and without refs/heads/) to all jsDelivr hosts', () => {
    expect(rewriteRuleSourceUrl(rawMain, 'jsdelivr')).toBe(
      'https://cdn.jsdelivr.net/gh/wuyaos/OpenClash-Rules@main/rules/android-block.list',
    );
    expect(rewriteRuleSourceUrl(rawMain, 'jsdelivr-testingcf')).toBe(
      'https://testingcf.jsdelivr.net/gh/wuyaos/OpenClash-Rules@main/rules/android-block.list',
    );
    expect(rewriteRuleSourceUrl(rawMain, 'jsdelivr-fastly')).toBe(
      'https://fastly.jsdelivr.net/gh/wuyaos/OpenClash-Rules@main/rules/android-block.list',
    );
    expect(rewriteRuleSourceUrl(rawRefsHeads, 'jsdelivr-testingcf')).toBe(
      'https://testingcf.jsdelivr.net/gh/Kwisma/ASN-List@main/country/CN/CN_ASN.yaml',
    );
  });

  it('rewrites github.com /raw/refs/heads/ and /raw/{branch}/ to jsDelivr', () => {
    expect(rewriteRuleSourceUrl(githubRawRefsHeads, 'jsdelivr-testingcf')).toBe(
      'https://testingcf.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@sing/geo/geosite/cn.srs',
    );
    expect(rewriteRuleSourceUrl(githubRawBranch, 'jsdelivr-fastly')).toBe(
      'https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/cn.mrs',
    );
  });

  it('prefixes GitHub URLs with default or custom ghproxy prefix', () => {
    expect(rewriteRuleSourceUrl(rawMain, 'ghproxy')).toBe(`https://ghfast.top/${rawMain}`);
    expect(rewriteRuleSourceUrl(githubRawRefsHeads, 'ghproxy', 'https://mirror.example.cn')).toBe(
      `https://mirror.example.cn/${githubRawRefsHeads}`,
    );
    expect(rewriteRuleSourceUrl(rawMain, 'ghproxy', 'https://mirror.example.cn/')).toBe(
      `https://mirror.example.cn/${rawMain}`,
    );
  });

  it('leaves non-GitHub URLs, SubDeck live converter URLs, and existing jsDelivr URLs untouched', () => {
    for (const mirror of [
      'jsdelivr',
      'jsdelivr-testingcf',
      'jsdelivr-fastly',
      'ghproxy',
    ] as const) {
      expect(rewriteRuleSourceUrl(liveConverter, mirror)).toBe(liveConverter);
      expect(rewriteRuleSourceUrl(thirdParty, mirror)).toBe(thirdParty);
      expect(rewriteRuleSourceUrl(qureIcon, mirror)).toBe(qureIcon);
    }
  });
});

describe('Compiled output rule-source mirror integration', () => {
  it('rewrites Mihomo rule-providers URLs and keeps Qure icons untouched', () => {
    const res = compileTemplate({
      ir: OPENCLASH_GENERAL_TEMPLATE_IR,
      nodes: sampleNodes(),
      target: 'mihomo',
      mode: 'distribute',
      ruleMirror: 'jsdelivr-testingcf',
    });

    const doc = yaml.parse(res.content) as {
      'proxy-groups': Array<{ name: string; icon?: string }>;
      'rule-providers': Record<string, { url: string }>;
    };

    const providers = Object.values(doc['rule-providers']);
    expect(providers.length).toBeGreaterThan(0);
    for (const p of providers) {
      expect(p.url).toMatch(/^https:\/\/testingcf\.jsdelivr\.net\/gh\//);
    }

    const iconsWithUrl = doc['proxy-groups'].filter((g) => Boolean(g.icon)).map((g) => g.icon!);
    expect(iconsWithUrl.length).toBeGreaterThan(0);
    for (const iconUrl of iconsWithUrl) {
      expect(iconUrl).not.toContain('testingcf.jsdelivr.net');
    }
  });

  it('rewrites Sing-box GitHub rule_sets with download_detour="direct" and leaves live converter untouched', () => {
    const res = compileTemplate({
      ir: OPENCLASH_GENERAL_TEMPLATE_IR,
      nodes: sampleNodes(),
      target: 'singbox',
      mode: 'distribute',
      publicBaseUrl: 'https://sub.example.com',
      ruleMirror: 'jsdelivr-testingcf',
    });

    const doc = JSON.parse(res.content) as {
      route: {
        rule_set: Array<{ tag: string; type: string; url?: string; download_detour?: string }>;
      };
    };

    const geositeCn = doc.route.rule_set.find((rs) => rs.tag === 'geosite-cn');
    expect(geositeCn).toBeDefined();
    expect(geositeCn?.url).toBe(
      'https://testingcf.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@sing/geo/geosite/cn.srs',
    );
    expect(geositeCn?.download_detour).toBe('direct');

    const liveConverted = doc.route.rule_set.find(
      (rs) => rs.url === 'https://sub.example.com/ruleset/acl-ban-ad.json',
    );
    expect(liveConverted).toBeDefined();
    expect(liveConverted?.download_detour).not.toBe('direct');
  });

  it('allows queryOverrides.ruleMirror to override CompileInput.ruleMirror', () => {
    const res = compileTemplate({
      ir: OPENCLASH_GENERAL_TEMPLATE_IR,
      nodes: sampleNodes(),
      target: 'mihomo',
      mode: 'distribute',
      ruleMirror: 'jsdelivr-testingcf',
      queryOverrides: { ruleMirror: 'off' },
    });

    const doc = yaml.parse(res.content) as {
      'rule-providers': Record<string, { url: string }>;
    };
    const providers = Object.values(doc['rule-providers']);
    expect(providers.some((p) => p.url.startsWith('https://raw.githubusercontent.com/'))).toBe(
      true,
    );
    expect(providers.some((p) => p.url.includes('testingcf.jsdelivr.net'))).toBe(false);
  });
});
