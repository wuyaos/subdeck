import type { CustomRule, ProxyGroupSpec } from '@subdeck/shared';
import yaml, { isMap, isScalar, isSeq } from 'yaml';
import { inferDefaultPlatforms } from '../custom-rules';
import {
  type ParsedClashRuleEntry,
  type ParsedHeaderMeta,
  parseClashRuleEntry,
  parseSectionCommentLine,
  parseTargetName,
  tryParseCommentedDisabledRule,
} from './comment-ast';

export interface YamlParseError {
  line?: number;
  message: string;
}

export interface CustomRulesYamlParseResult {
  rules: CustomRule[];
  errors: YamlParseError[];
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
