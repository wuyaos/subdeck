import type {
  BuiltinTarget,
  CustomRuleType,
  DevicePlatform,
  ProxyGroupSpec,
  TargetRef,
} from '@subdeck/shared';
import { CustomRuleTypeSchema, DevicePlatformSchema } from '@subdeck/shared';
import yaml, { isScalar } from 'yaml';

const BUILTIN_TARGETS = new Set<string>(['DIRECT', 'REJECT', 'REJECT-DROP', 'REJECT_DROP']);

export function formatTargetName(target: TargetRef, groups: readonly ProxyGroupSpec[]): string {
  if (target.kind === 'builtin') {
    return target.target === 'REJECT_DROP' ? 'REJECT-DROP' : target.target;
  }
  const g = groups.find((x) => x.id === target.groupId);
  return g?.plainName ?? g?.name ?? target.groupId;
}

export function parseTargetName(raw: string, groups: readonly ProxyGroupSpec[]): TargetRef {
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

export interface ParsedHeaderMeta {
  groupTitle?: string;
  ports?: string[];
  platforms?: DevicePlatform[];
  position?: 'top' | 'before-final';
}

export function parseSectionCommentLine(line: string): ParsedHeaderMeta | null {
  const result: ParsedHeaderMeta = {};

  const portsMatch = line.match(/\[ports:\s*([^\]]+)\]/i);
  if (portsMatch?.[1]) {
    const parsed = portsMatch[1]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parsed.length > 0) result.ports = parsed;
  }

  const platMatch = line.match(/\[platforms:\s*([^\]]+)\]/i);
  if (platMatch?.[1]) {
    const parsed = platMatch[1]
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s): s is DevicePlatform => DevicePlatformSchema.safeParse(s).success);
    if (parsed.length > 0) result.platforms = parsed;
  }

  const posMatch = line.match(/\[position:\s*(top|before-final)\]/i);
  if (posMatch?.[1]) {
    result.position = posMatch[1].toLowerCase() as 'top' | 'before-final';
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

export function tryParseCommentedDisabledRule(
  line: string,
): { entry: ParsedClashRuleEntry; inlineComment?: string } | null {
  const dashMatch = line.match(/^\s*-\s*(.+)$/);
  if (!dashMatch?.[1]) return null;
  const payload = dashMatch[1].trim();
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
