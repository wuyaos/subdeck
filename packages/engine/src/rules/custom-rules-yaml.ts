import {
  CustomRuleTypeSchema,
  DevicePlatformSchema,
  type BuiltinTarget,
  type CustomRule,
  type CustomRuleType,
  type DevicePlatform,
  type ProxyGroupSpec,
  type TargetRef,
} from '@subdeck/shared';
import yaml, { isMap, isScalar, isSeq } from 'yaml';
import {
  expandCustomRuleValues,
  getCustomRulePorts,
  inferDefaultPlatforms,
} from './custom-rules';

export interface YamlParseError {
  line?: number;
  message: string;
}

export interface CustomRulesYamlParseResult {
  rules: CustomRule[];
  errors: YamlParseError[];
}

const BUILTIN_TARGETS = new Set<string>(['DIRECT', 'REJECT', 'REJECT-DROP', 'REJECT_DROP']);

function formatTargetName(target: TargetRef, groups: readonly ProxyGroupSpec[]): string {
  if (target.kind === 'builtin') {
    return target.target === 'REJECT_DROP' ? 'REJECT-DROP' : target.target;
  }
  const g = groups.find((x) => x.id === target.groupId);
  return g?.plainName ?? g?.name ?? target.groupId;
}

function parseTargetName(raw: string, groups: readonly ProxyGroupSpec[]): TargetRef {
  const trimmed = raw.trim();
  const upper = trimmed.toUpperCase();
  if (BUILTIN_TARGETS.has(upper)) {
    const normalized: BuiltinTarget =
      upper === 'REJECT-DROP' || upper === 'REJECT_DROP'
        ? 'REJECT_DROP'
        : (upper as BuiltinTarget);
    return { kind: 'builtin', target: normalized };
  }
  const byExact = groups.find(
    (g) => g.id === trimmed || g.name === trimmed || g.plainName === trimmed,
  );
  if (byExact) return { kind: 'group', groupId: byExact.id };

  const lower = trimmed.toLowerCase();
  const byFuzzy = groups.find(
    (g) =>
      g.id.toLowerCase() === lower ||
      g.name.toLowerCase() === lower ||
      (g.plainName?.toLowerCase() === lower),
  );
  if (byFuzzy) return { kind: 'group', groupId: byFuzzy.id };

  return { kind: 'group', groupId: trimmed };
}

interface ParsedHeaderMeta {
  groupTitle?: string;
  ports?: string[];
  platforms?: DevicePlatform[];
  position?: 'top' | 'before-final';
}

function parseSectionComment(commentText: string | null | undefined): ParsedHeaderMeta | null {
  if (!commentText) return null;
  const lines = commentText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;

  const result: ParsedHeaderMeta = {};
  for (const line of lines) {
    const portsMatch = line.match(/\[ports:\s*([^\]]+)\]/i);
    if (portsMatch) {
      const parsed = portsMatch[1]!
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (parsed.length > 0) result.ports = parsed;
    }

    const platMatch = line.match(/\[platforms:\s*([^\]]+)\]/i);
    if (platMatch) {
      const parsed = platMatch[1]!
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter((s): s is DevicePlatform => DevicePlatformSchema.safeParse(s).success);
      if (parsed.length > 0) result.platforms = parsed;
    }

    const posMatch = line.match(/\[position:\s*(top|before-final)\]/i);
    if (posMatch) {
      result.position = posMatch[1]!.toLowerCase() as 'top' | 'before-final';
    }

    const cleanedTitle = line
      .replace(/\[ports:\s*[^\]]+\]/gi, '')
      .replace(/\[platforms:\s*[^\]]+\]/gi, '')
      .replace(/\[position:\s*[^\]]+\]/gi, '')
      .replace(/^[—\-=\s]+|[—\-=\s]+$/g, '')
      .trim();

    if (cleanedTitle) {
      result.groupTitle = cleanedTitle;
    }
  }

  return Object.keys(result).length > 0 ? result : null;
}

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

/**
 * Parse Clash YAML rules (`- "TYPE,VALUE,TARGET[,no-resolve]"` or `+rules:` / `rules:` mapping)
 * into `CustomRule[]` using `yaml.parseDocument` to preserve section comments & metadata tags.
 */
export function clashYamlToCustomRules(
  yamlSrc: string,
  groups: readonly ProxyGroupSpec[],
): CustomRulesYamlParseResult {
  const errors: YamlParseError[] = [];
  const trimmed = yamlSrc.trim();
  if (!trimmed) return { rules: [], errors: [] };

  const doc = yaml.parseDocument(yamlSrc, { keepSourceTokens: true });
  for (const err of doc.errors) {
    errors.push({
      line: err.linePos?.[0]?.line,
      message: err.message,
    });
  }
  if (errors.length > 0) {
    return { rules: [], errors };
  }

  let seqNode = isSeq(doc.contents) ? doc.contents : null;
  let rootComment: string | null | undefined = doc.commentBefore;

  if (!seqNode && isMap(doc.contents)) {
    for (const pair of doc.contents.items) {
      const k = isScalar(pair.key) ? String(pair.key.value ?? '') : '';
      if (k === 'rules' || k === '+rules') {
        if (isSeq(pair.value)) {
          seqNode = pair.value;
          rootComment = pair.key && isScalar(pair.key) ? pair.key.commentBefore || doc.commentBefore : doc.commentBefore;
          break;
        }
      }
    }
  }

  if (!seqNode) {
    return {
      rules: [],
      errors: [{ line: 1, message: 'Expected a YAML sequence of rules (or a mapping with rules / +rules).' }],
    };
  }

  const rules: CustomRule[] = [];
  let activeMeta: ParsedHeaderMeta =
    parseSectionComment(seqNode.commentBefore) ?? parseSectionComment(rootComment) ?? {};
  let index = 0;

  for (const item of seqNode.items) {
    index += 1;
    if (!isScalar(item)) {
      errors.push({ message: `Rule #${index}: expected a string entry like "DOMAIN-SUFFIX,example.com,DIRECT".` });
      continue;
    }

    const itemHeader = parseSectionComment(item.commentBefore);
    if (itemHeader) {
      activeMeta = {
        groupTitle: itemHeader.groupTitle ?? activeMeta.groupTitle,
        ports: itemHeader.ports,
        platforms: itemHeader.platforms,
        position: itemHeader.position ?? activeMeta.position,
      };
    }

    const raw = String(item.value ?? '').trim();
    if (!raw) continue;

    const parts = raw.split(',').map((p) => p.trim());
    if (parts.length < 3) {
      errors.push({ message: `Rule #${index} ("${raw}"): expected at least TYPE,VALUE,TARGET.` });
      continue;
    }

    const typeCandidate = parts[0]!.toUpperCase();
    const parsedType = CustomRuleTypeSchema.safeParse(typeCandidate);
    if (!parsedType.success) {
      errors.push({ message: `Rule #${index}: unsupported rule type "${parts[0]}".` });
      continue;
    }

    const ruleType: CustomRuleType = parsedType.data;
    const value = parts[1]!;
    const targetRaw = parts[2]!;
    const hasNoResolve = parts.slice(3).some((p) => p.toLowerCase() === 'no-resolve');

    const platforms = activeMeta.platforms ?? inferDefaultPlatforms(ruleType, value);
    const ports = activeMeta.ports && activeMeta.ports.length > 0 ? activeMeta.ports : ['main'];

    rules.push({
      id: `yaml-rule-${index}-${ruleType.toLowerCase()}`,
      enabled: true,
      position: activeMeta.position ?? 'top',
      type: ruleType,
      value,
      ...(activeMeta.groupTitle ? { groupTitle: activeMeta.groupTitle } : {}),
      ...(ports.length > 0 ? { ports } : {}),
      ...(platforms && platforms.length > 0 ? { platforms } : {}),
      target: parseTargetName(targetRaw, groups),
      ...(hasNoResolve ? { noResolve: true } : {}),
      ...(item.comment?.trim() ? { comment: item.comment.trim() } : {}),
    });
  }

  return { rules, errors };
}
