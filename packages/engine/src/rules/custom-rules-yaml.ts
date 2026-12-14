import {
  type BuiltinTarget,
  type CustomRule,
  type CustomRuleType,
  CustomRuleTypeSchema,
  type DevicePlatform,
  DevicePlatformSchema,
  type ProxyGroupSpec,
  type TargetRef,
} from '@subdeck/shared';
import yaml, { isMap, isScalar, isSeq } from 'yaml';
import { expandCustomRuleValues, getCustomRulePorts, inferDefaultPlatforms } from './custom-rules';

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
      upper === 'REJECT-DROP' || upper === 'REJECT_DROP' ? 'REJECT_DROP' : (upper as BuiltinTarget);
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
      g.plainName?.toLowerCase() === lower,
  );
  if (byFuzzy) return { kind: 'group', groupId: byFuzzy.id };

  return { kind: 'group', groupId: trimmed };
}

export interface ParsedClashRuleEntry {
  type: CustomRuleType;
  value: string;
  targetRaw: string;
  noResolve: boolean;
}

/**
 * Parse a single Clash rule entry string (`TYPE,VALUE,TARGET[,no-resolve]`),
 * preserving commas inside regex patterns (e.g. `DOMAIN-REGEX,^foo.{1,3}\\.com$,DIRECT,no-resolve`).
 */
export function parseClashRuleEntry(
  raw: string,
): { ok: true; entry: ParsedClashRuleEntry } | { ok: false; message: string } {
  const trimmed = raw.trim();
  const firstComma = trimmed.indexOf(',');
  if (firstComma <= 0) {
    return { ok: false, message: `expected at least TYPE,VALUE,TARGET.` };
  }

  const typeRaw = trimmed.slice(0, firstComma).trim();
  const parsedType = CustomRuleTypeSchema.safeParse(typeRaw.toUpperCase());
  if (!parsedType.success) {
    return { ok: false, message: `unsupported rule type "${typeRaw}".` };
  }

  let rest = trimmed.slice(firstComma + 1).trim();
  let noResolve = false;
  const noResolveMatch = rest.match(/,\s*no-resolve\s*$/i);
  if (noResolveMatch && noResolveMatch.index !== undefined) {
    noResolve = true;
    rest = rest.slice(0, noResolveMatch.index).trim();
  }

  const lastComma = rest.lastIndexOf(',');
  if (lastComma <= 0) {
    return { ok: false, message: `expected at least TYPE,VALUE,TARGET.` };
  }

  const value = rest.slice(0, lastComma).trim();
  const targetRaw = rest.slice(lastComma + 1).trim();
  if (!value || !targetRaw) {
    return { ok: false, message: `expected non-empty VALUE and TARGET.` };
  }

  return {
    ok: true,
    entry: {
      type: parsedType.data,
      value,
      targetRaw,
      noResolve,
    },
  };
}

interface ParsedHeaderMeta {
  groupTitle?: string;
  ports?: string[];
  platforms?: DevicePlatform[];
  position?: 'top' | 'before-final';
}

function parseSectionCommentLine(line: string): ParsedHeaderMeta | null {
  const result: ParsedHeaderMeta = {};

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

  return Object.keys(result).length > 0 ? result : null;
}

function tryParseCommentedDisabledRule(
  line: string,
): { entry: ParsedClashRuleEntry; inlineComment?: string } | null {
  const dashMatch = line.match(/^\s*-\s*(.+)$/);
  if (!dashMatch) return null;
  const payload = dashMatch[1]!.trim();
  if (!payload) return null;

  let rawEntry = payload;
  let inlineComment: string | undefined;

  try {
    const miniDoc = yaml.parseDocument(payload);
    if (miniDoc.errors.length === 0 && isScalar(miniDoc.contents)) {
      rawEntry = String(miniDoc.contents.value ?? '').trim();
      const cmt = miniDoc.contents.comment?.trim();
      if (cmt) inlineComment = cmt;
    }
  } catch {
    rawEntry = payload.replace(/^["']|["']$/g, '').trim();
  }

  const parsed = parseClashRuleEntry(rawEntry);
  if (!parsed.ok) return null;
  return { entry: parsed.entry, inlineComment };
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
          rootComment =
            pair.key && isScalar(pair.key)
              ? pair.key.commentBefore || doc.commentBefore
              : doc.commentBefore;
          break;
        }
      }
    }
  }

  const rules: CustomRule[] = [];
  let activeMeta: ParsedHeaderMeta = {};
  let ruleSeq = 0;

  const pushParsedRule = (
    entry: ParsedClashRuleEntry,
    enabled: boolean,
    inlineComment?: string,
  ) => {
    ruleSeq += 1;
    const platforms = activeMeta.platforms ?? inferDefaultPlatforms(entry.type, entry.value);
    const ports = activeMeta.ports && activeMeta.ports.length > 0 ? activeMeta.ports : ['main'];
    rules.push({
      id: `yaml-rule-${ruleSeq}-${entry.type.toLowerCase()}`,
      enabled,
      position: activeMeta.position ?? 'top',
      type: entry.type,
      value: entry.value,
      ...(activeMeta.groupTitle ? { groupTitle: activeMeta.groupTitle } : {}),
      ...(ports.length > 0 ? { ports } : {}),
      ...(platforms && platforms.length > 0 ? { platforms } : {}),
      target: parseTargetName(entry.targetRaw, groups),
      ...(entry.noResolve ? { noResolve: true } : {}),
      ...(inlineComment ? { comment: inlineComment } : {}),
    });
  };

  const consumeCommentBlock = (commentText: string | null | undefined) => {
    if (!commentText) return;
    const lines = commentText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    for (const line of lines) {
      const disabledRule = tryParseCommentedDisabledRule(line);
      if (disabledRule) {
        pushParsedRule(disabledRule.entry, false, disabledRule.inlineComment);
        continue;
      }

      const header = parseSectionCommentLine(line);
      if (header) {
        activeMeta = {
          groupTitle: header.groupTitle ?? activeMeta.groupTitle,
          ports: header.ports,
          platforms: header.platforms,
          position: header.position,
        };
      }
    }
  };

  if (!seqNode) {
    if (doc.contents === null) {
      consumeCommentBlock(doc.commentBefore);
      if (doc.comment && doc.comment !== doc.commentBefore) {
        consumeCommentBlock(doc.comment);
      }
      return { rules, errors: [] };
    }
    return {
      rules: [],
      errors: [
        {
          line: 1,
          message: 'Expected a YAML sequence of rules (or a mapping with rules / +rules).',
        },
      ],
    };
  }

  consumeCommentBlock(rootComment);
  if (seqNode.commentBefore && seqNode.commentBefore !== rootComment) {
    consumeCommentBlock(seqNode.commentBefore);
  }

  let itemIdx = 0;
  for (const item of seqNode.items) {
    itemIdx += 1;
    if (!isScalar(item)) {
      errors.push({
        message: `Rule #${itemIdx}: expected a string entry like "DOMAIN-SUFFIX,example.com,DIRECT".`,
      });
      continue;
    }

    consumeCommentBlock(item.commentBefore);

    const raw = String(item.value ?? '').trim();
    if (!raw) continue;

    const parsed = parseClashRuleEntry(raw);
    if (!parsed.ok) {
      errors.push({ message: `Rule #${itemIdx} ("${raw}"): ${parsed.message}` });
      continue;
    }

    pushParsedRule(parsed.entry, true, item.comment?.trim() || undefined);
  }

  consumeCommentBlock(seqNode.comment);
  if (doc.comment && doc.comment !== seqNode.comment) {
    consumeCommentBlock(doc.comment);
  }

  return { rules, errors };
}
