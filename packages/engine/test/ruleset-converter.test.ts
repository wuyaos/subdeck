import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { convertClashRulesetToSingbox } from '../src/index';

const PT_LIST_PATH = 'D:\\work\\project\\person\\OpenClash-Rules\\rules\\pt.list';
const CUSTOM_DIRECT_LIST_PATH = 'D:\\work\\project\\person\\OpenClash-Rules\\rules\\custom-direct.list';

describe('Clash Ruleset -> Sing-box v3 JSON Converter', () => {
  const hasPtList = fs.existsSync(PT_LIST_PATH);
  const hasCustomDirect = fs.existsSync(CUSTOM_DIRECT_LIST_PATH);

  it.skipIf(!hasPtList)('converts rules/pt.list dropping 4 URL-REGEX rules with warnings and preserving 1.1.1.1/32', () => {
    const raw = fs.readFileSync(PT_LIST_PATH, 'utf8');
    const res = convertClashRulesetToSingbox(raw, 'text');

    expect(res.json.version).toBe(3);
    expect(res.json.rules).toHaveLength(1);
    expect(res.droppedByType['URL-REGEX']).toBe(4);
    expect(res.warnings.some((w) => w.includes('URL-REGEX'))).toBe(true);

    const rule = res.json.rules[0]!;
    expect(Array.isArray(rule.domain_suffix)).toBe(true);
    expect(Array.isArray(rule.ip_cidr)).toBe(true);
    expect(rule.ip_cidr as string[]).toContain('1.1.1.1/32');
    expect(rule.ip_cidr as string[]).toContain('8.8.8.8/32');
  });

  it.skipIf(!hasCustomDirect)('converts rules/custom-direct.list mapping Android package vs desktop process_name', () => {
    const raw = fs.readFileSync(CUSTOM_DIRECT_LIST_PATH, 'utf8');
    const res = convertClashRulesetToSingbox(raw, 'text');

    expect(res.json.version).toBe(3);
    expect(res.droppedByType).toEqual({});

    const rule = res.json.rules[0]!;
    expect(rule.package_name as string[]).toContain('com.seeyon.cmp');
    expect(rule.process_name as string[]).toContain('Weixin.exe');
    expect(rule.process_name as string[]).toContain('mosdns');
    expect(rule.process_name as string[]).not.toContain('com.seeyon.cmp');
  });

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
    expect(res.json.rules[0]).toEqual({
      domain_suffix: ['github.com'],
      ip_cidr: ['192.168.0.0/16'],
      process_name: ['UniGetUI.exe'],
      package_name: ['com.example.app'],
    });
  });
});
