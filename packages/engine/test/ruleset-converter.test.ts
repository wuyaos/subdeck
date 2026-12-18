import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { convertClashRulesetToSingbox } from '../src/index';

const PT_LIST_PATH = 'D:\\work\\project\\person\\OpenClash-Rules\\rules\\pt.list';
const CUSTOM_DIRECT_LIST_PATH =
  'D:\\work\\project\\person\\OpenClash-Rules\\rules\\custom-direct.list';

describe('Clash Ruleset -> Sing-box v3 JSON Converter', () => {
  const hasPtList = fs.existsSync(PT_LIST_PATH);
  const hasCustomDirect = fs.existsSync(CUSTOM_DIRECT_LIST_PATH);

  it.skipIf(!hasPtList)(
    'converts rules/pt.list dropping 4 URL-REGEX rules with warnings and preserving 1.1.1.1/32',
    () => {
      const raw = fs.readFileSync(PT_LIST_PATH, 'utf8');
      const res = convertClashRulesetToSingbox(raw, 'text');

      expect(res.json.version).toBe(3);
      expect(res.json.rules.length).toBeGreaterThan(1);
      expect(res.droppedByType['URL-REGEX']).toBe(4);
      expect(res.warnings.some((w) => w.includes('URL-REGEX'))).toBe(true);

      const domainRule = res.json.rules.find((rule) => rule.domain_suffix);
      const ipRule = res.json.rules.find((rule) => rule.ip_cidr);
      expect(Array.isArray(domainRule?.domain_suffix)).toBe(true);
      expect(ipRule?.ip_cidr as string[]).toContain('1.1.1.1/32');
      expect(ipRule?.ip_cidr as string[]).toContain('8.8.8.8/32');
      expect(res.json.rules.every((rule) => Object.keys(rule).length === 1)).toBe(true);
    },
  );

  it.skipIf(!hasCustomDirect)(
    'converts rules/custom-direct.list mapping Android package vs desktop process_name',
    () => {
      const raw = fs.readFileSync(CUSTOM_DIRECT_LIST_PATH, 'utf8');
      const res = convertClashRulesetToSingbox(raw, 'text');

      expect(res.json.version).toBe(3);
      expect(res.droppedByType).toEqual({});

      const packageRule = res.json.rules.find((rule) => rule.package_name);
      const processRule = res.json.rules.find((rule) => rule.process_name);
      expect(packageRule?.package_name as string[]).toContain('com.seeyon.cmp');
      expect(processRule?.process_name as string[]).toContain('Weixin.exe');
      expect(processRule?.process_name as string[]).toContain('mosdns');
      expect(processRule?.process_name as string[]).not.toContain('com.seeyon.cmp');
      expect(res.json.rules.every((rule) => Object.keys(rule).length === 1)).toBe(true);
    },
  );

  it('converts YAML payload format (classical and domain-only lists)', () => {
    const yamlClassical = `
payload:
  - 'PROCESS-NAME,UniGetUI.exe'
  - 'PROCESS-NAME,com.example.app'
  - 'DOMAIN-SUFFIX,github.com'
  - 'IP-CIDR,192.168.0.0/16,no-resolve'
  - 'URL-REGEX,^http://bad'
`;
    const res = convertClashRulesetToSingbox(yamlClassical, 'yaml');
    expect(res.totalRules).toBe(4);
    expect(res.droppedByType['URL-REGEX']).toBe(1);
    expect(res.json.rules).toEqual([
      { domain_suffix: ['github.com'] },
      { ip_cidr: ['192.168.0.0/16'] },
      { process_name: ['UniGetUI.exe'] },
      { package_name: ['com.example.app'] },
    ]);
  });

  it('preserves alternatives across every supported matcher without requiring a process and domain together', () => {
    const raw = [
      'DOMAIN,api.openai.com',
      'DOMAIN-SUFFIX,cursor.sh',
      'DOMAIN-KEYWORD,windsurf',
      'DOMAIN-REGEX,^agent[.]example$',
      'IP-CIDR,192.0.2.0/24,no-resolve',
      'IP-CIDR6,2001:db8::/32,no-resolve',
      'PROCESS-NAME,ChatGPT.exe',
      'PROCESS-NAME,claude',
      'PROCESS-NAME,com.example.app',
      'DST-PORT,443',
      'DST-PORT,8000-8080',
      'DST-PORT,9000:9010',
      'URL-REGEX,^https://unsupported',
    ].join('\n');
    const res = convertClashRulesetToSingbox(raw, 'text');

    expect(res.json).toEqual({
      version: 3,
      rules: [
        { domain: ['api.openai.com'] },
        { domain_suffix: ['cursor.sh'] },
        { domain_keyword: ['windsurf'] },
        { domain_regex: ['^agent[.]example$'] },
        { ip_cidr: ['192.0.2.0/24', '2001:db8::/32'] },
        { process_name: ['ChatGPT.exe', 'claude'] },
        { package_name: ['com.example.app'] },
        { port: [443] },
        { port_range: ['8000:8080', '9000:9010'] },
      ],
    });
    expect(res.totalRules).toBe(12);
    expect(res.droppedByType).toEqual({ 'URL-REGEX': 1 });
    expect(res.warnings).toHaveLength(1);
  });

  it('keeps domain-only providers compact and never emits an empty match-all rule', () => {
    expect(
      convertClashRulesetToSingbox('payload: ["+.example.com", "*.example.org"]', 'yaml').json
        .rules,
    ).toEqual([{ domain_suffix: ['example.com', 'example.org'] }]);
    expect(
      convertClashRulesetToSingbox('# comment\nURL-REGEX,^https://unsupported', 'text').json.rules,
    ).toEqual([]);
    expect(convertClashRulesetToSingbox('', 'text').json.rules).toEqual([]);
  });
});
