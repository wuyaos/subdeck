import type { CustomRule, ProxyGroupSpec } from '@subdeck/shared';
import { expandCustomRuleValues, getCustomRulePorts } from '../custom-rules';
import { formatTargetName } from './comment-ast';

/**
 * Serialize `CustomRule[]` into standard Clash YAML list format with comment headers
 * preserving `groupTitle`, `ports`, `platforms`, and `position`.
 */
export function customRulesToClashYaml(
  rules: readonly CustomRule[],
  groups: readonly ProxyGroupSpec[],
): string {
  if (rules.length === 0) {
    return '# 标准 Clash 规则列表，支持 # — 分组标题 — [ports: main, ai] [platforms: desktop]\n';
  }

  const lines: string[] = [];
  let lastHeaderKey = '';

  for (const rule of rules) {
    const ports = getCustomRulePorts(rule);
    const platforms = rule.platforms ?? [];
    const headerTitle = rule.groupTitle?.trim() || '';
    const metaTags: string[] = [];
    if (!(ports.length === 1 && ports[0] === 'main')) {
      metaTags.push(`[ports: ${ports.join(', ')}]`);
    }
    if (platforms.length > 0) {
      metaTags.push(`[platforms: ${platforms.join(', ')}]`);
    }
    if (rule.position === 'before-final') {
      metaTags.push('[position: before-final]');
    }

    const headerKey = `${headerTitle}|${metaTags.join(' ')}`;
    if (headerKey !== lastHeaderKey && (headerTitle || metaTags.length > 0)) {
      if (lines.length > 0) lines.push('');
      const titlePart = headerTitle ? `— ${headerTitle} —` : '';
      const headerLine = [titlePart, ...metaTags].filter(Boolean).join(' ');
      lines.push(`# ${headerLine}`);
      lastHeaderKey = headerKey;
    }

    const targetName = formatTargetName(rule.target, groups);
    const values = expandCustomRuleValues(rule);
    for (const val of values) {
      const noRes = rule.noResolve ? ',no-resolve' : '';
      const entry = `${rule.type},${val},${targetName}${noRes}`;
      const prefix = rule.enabled ? '- ' : '# - ';
      const inlineComment = rule.comment?.trim() ? ` # ${rule.comment.trim()}` : '';
      lines.push(`${prefix}${JSON.stringify(entry)}${inlineComment}`);
    }
  }

  return `${lines.join('\n')}\n`;
}
