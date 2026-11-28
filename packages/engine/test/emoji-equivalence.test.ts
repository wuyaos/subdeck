import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_NODE_PIPELINE, type ProxyNode } from '@subdeck/shared';
import { matchBuiltinEmoji, runNodePipeline } from '../src/index';

const GENERAL_INI_PATH = 'D:\\work\\project\\person\\OpenClash-Rules\\config\\general.ini';

function toJsRegex(rawPattern: string): RegExp {
  let pattern = rawPattern.replace(/\[🇦-🇿\]/g, '[\\u{1F1E6}-\\u{1F1FF}]');
  let hasCaseInsensitive = false;
  if (pattern.includes('(?i:') || pattern.includes('(?i)')) {
    hasCaseInsensitive = true;
    pattern = pattern.replace(/\(\?i:/g, '(?:').replace(/\(\?i\)/g, '');
  }
  return new RegExp(pattern, hasCaseInsensitive ? 'iu' : 'u');
}

function loadRawEmojiRules(iniPath: string): Array<{ re: RegExp; emoji: string }> {
  const text = fs.readFileSync(iniPath, 'utf8');
  const rules: Array<{ re: RegExp; emoji: string }> = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('emoji=')) continue;
    const body = line.slice('emoji='.length);
    const commaIdx = body.lastIndexOf(',');
    if (commaIdx <= 0) continue;
    const rawPattern = body.slice(0, commaIdx);
    let emoji = body.slice(commaIdx + 1).trim();
    if (emoji === '🇺🇲') emoji = '🇺🇸';
    rules.push({ re: toJsRegex(rawPattern), emoji });
  }
  return rules;
}

function matchReferenceRules(
  name: string,
  rules: ReadonlyArray<{ re: RegExp; emoji: string }>,
): string | null {
  for (const rule of rules) {
    if (rule.re.test(name)) {
      return rule.emoji;
    }
  }
  return null;
}

describe('O(N) Emoji Evaluator Equivalence vs OpenClash-Rules general.ini (364 rules)', () => {
  const hasIni = fs.existsSync(GENERAL_INI_PATH);

  it.skipIf(!hasIni)('matches raw 364 regexes identically across 35+ tricky test cases', () => {
    const rawRules = loadRawEmojiRules(GENERAL_INI_PATH);
    expect(rawRules).toHaveLength(364);

    const testCases: string[] = [
      '美国-香港',
      '香港-美国',
      '美国中转-日本',
      '美国中转',
      '香港中转-新加坡',
      '香港中转',
      '🇨🇳 香港 01',
      '🇨🇳 台湾 01',
      '🇨🇳 澳门 01',
      '🇨🇳 日本 01',
      '🇭🇰 香港 01',
      '🇺🇸 美国 01',
      '剩余流量: 100GB',
      'Data Left: 50G',
      'Expire: 2026-12-31',
      '官网: https://example.com',
      '加入tg群组',
      '联系客服微信',
      '新加坡-狮城-日本',
      '日本-新加坡-美国',
      '京德 01',
      '沪日 01',
      '深港 IPLC 01',
      'h01',
      't01',
      'j01',
      'HKG-01',
      'HKBN-02',
      'US-Seattle-01',
      'Tokyo-JP-02',
      'Taiwan-HiNet-01',
      '深圳 CN2 GIA',
      'China-Direct-01',
      'UK-London-01',
      'DE-Frankfurt-01',
      'KR-Seoul-01',
      'AU-Sydney-01',
      'TR-Istanbul-01',
      'AR-Argentina-01',
      '未知节点 999',
      'ℹ 节点说明',
    ];

    for (const tc of testCases) {
      const expected = matchReferenceRules(tc, rawRules);
      const actual = matchBuiltinEmoji(tc);
      expect(actual, `Mismatch for "${tc}"`).toBe(expected);
    }
  });
});

describe('5-Stage Node Pipeline Ordering', () => {
  function makeNode(id: string, name: string, server = '1.1.1.1', port = 443): ProxyNode {
    return {
      id,
      name,
      protocol: 'trojan',
      server,
      port,
      password: 'secret',
      meta: {
        sourceId: 'src-isp',
        sourceName: 'ISP-Sub',
        prefixTag: 'AirportA',
        isManual: false,
      },
    };
  }

  it('runs exclude_remarks BEFORE source prefixing, then prefixes, flag-fronts, emoji-tags, and disambiguates', () => {
    const nodes: ProxyNode[] = [
      makeNode('n1', '剩余流量：100 GB', '1.1.1.1', 443), // should be excluded even though sourceName is ISP-Sub
      makeNode('n2', '香港 🇭🇰 01', '2.2.2.2', 443),      // flag-fronted preserving [AirportA] + collapsed double space
      makeNode('n3', '香港 01', '3.3.3.3', 443),         // emoji tagged after [AirportA]
      makeNode('n4', '香港 01', '4.4.4.4', 443),         // duplicate name -> disambiguated to 02
      makeNode('n5', '香港 01', '4.4.4.4', 443),         // duplicate server+port+creds -> deduped
      makeNode('n6', '美国中转-日本 2x', '5.5.5.5', 443),
      makeNode('n7', '新加坡 0.1x', '6.6.6.6', 443),
    ];

    const res = runNodePipeline(nodes, {
      ...DEFAULT_NODE_PIPELINE,
      filters: {
        ...DEFAULT_NODE_PIPELINE.filters,
        multiplierFilter: {
          enabled: true,
          maxMultiplier: 2,
          includeUnknown: true,
        },
      },
      rename: {
        ...DEFAULT_NODE_PIPELINE.rename,
        sourcePrefix: { enabled: true, format: 'bracket' },
        flagFronting: true,
      },
    });

    expect(res.filteredOutCount).toBe(1);
    expect(res.dedupedCount).toBe(1);
    expect(res.nodes.map((n) => n.name)).toEqual([
      '[AirportA] 🇭🇰 香港 01',
      '[AirportA] 🇭🇰 香港 01 02',
      '[AirportA] 🇭🇰 香港 01 03',
      '[AirportA] 🇯🇵 美国中转-日本 2x',
      '[AirportA] 🇸🇬 新加坡 0.1x',
    ]);
    expect(res.nodes[3]?.meta?.detectedRegion).toBe('JP');
    expect(res.nodes[3]?.meta?.detectedMultiplier).toBe(2);
    expect(res.nodes[4]?.meta?.detectedMultiplier).toBe(0.1);
  });

  it('filters out high-multiplier nodes across 0.1x|2x|×3|3倍 formats', () => {
    const nodes: ProxyNode[] = [
      makeNode('m1', 'HK 0.1x', '1.1.1.1', 1001),
      makeNode('m2', 'HK 2x', '1.1.1.1', 1002),
      makeNode('m3', 'HK ×3', '1.1.1.1', 1003),
      makeNode('m4', 'HK 3倍', '1.1.1.1', 1004),
    ];

    const res = runNodePipeline(nodes, {
      ...DEFAULT_NODE_PIPELINE,
      filters: {
        ...DEFAULT_NODE_PIPELINE.filters,
        excludeInfoNodes: false,
        multiplierFilter: {
          enabled: true,
          maxMultiplier: 2,
          includeUnknown: false,
        },
      },
    });

    expect(res.nodes).toHaveLength(2);
    expect(res.nodes.map((n) => n.id)).toEqual(['m1', 'm2']);
  });
});
