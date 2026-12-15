import type {
  BuiltinTarget,
  CustomRule,
  RuleSetBinding,
  TargetRef,
  TemplateIRv1,
} from '@subdeck/shared';

export function serializeTargetRef(ref: TargetRef): string {
  return ref.kind === 'builtin' ? `builtin:${ref.target}` : `group:${ref.groupId}`;
}

export function parseTargetRef(val: string): TargetRef {
  if (val.startsWith('builtin:')) {
    return { kind: 'builtin', target: val.slice(8) as BuiltinTarget };
  }
  return { kind: 'group', groupId: val.slice(6) };
}

export function targetsEqual(a: TargetRef, b: TargetRef): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'builtin' && b.kind === 'builtin') return a.target === b.target;
  if (a.kind === 'group' && b.kind === 'group') return a.groupId === b.groupId;
  return false;
}

export function getRelayExitGroupId(relayId: string): string {
  return `${relayId}:exit`;
}

export interface TargetRuleCounts {
  total: number;
  enabled: number;
  ruleSets: number;
  customRules: number;
}

export function computeRuleCountsByTarget(ir: TemplateIRv1): Map<string, TargetRuleCounts> {
  const map = new Map<string, TargetRuleCounts>();
  const ensure = (key: string): TargetRuleCounts => {
    let entry = map.get(key);
    if (!entry) {
      entry = { total: 0, enabled: 0, ruleSets: 0, customRules: 0 };
      map.set(key, entry);
    }
    return entry;
  };

  for (const rs of ir.ruleSets) {
    const key = serializeTargetRef(rs.target);
    const entry = ensure(key);
    entry.total += 1;
    entry.ruleSets += 1;
    if (rs.enabled) entry.enabled += 1;
  }

  for (const cr of ir.customRules) {
    const key = serializeTargetRef(cr.target);
    const entry = ensure(key);
    entry.total += 1;
    entry.customRules += 1;
    if (cr.enabled) entry.enabled += 1;
  }

  return map;
}

export function getCustomRulePositionIndex(
  customRules: readonly CustomRule[],
  ruleSets: readonly RuleSetBinding[],
  rule: CustomRule,
): number {
  const topRules = customRules.filter((r) => r.position === 'top');
  if (rule.position === 'top') {
    const idx = topRules.findIndex((r) => r.id === rule.id);
    return idx >= 0 ? idx + 1 : 1;
  }
  const beforeFinalRules = customRules.filter((r) => r.position === 'before-final');
  const idx = beforeFinalRules.findIndex((r) => r.id === rule.id);
  return topRules.length + ruleSets.length + (idx >= 0 ? idx + 1 : 1);
}

export function getRuleSetGlobalIndex(
  customRules: readonly CustomRule[],
  ruleSets: readonly RuleSetBinding[],
  ruleSetId: string,
): number {
  const topCount = customRules.filter((r) => r.position === 'top').length;
  const idx = ruleSets.findIndex((r) => r.id === ruleSetId);
  return topCount + (idx >= 0 ? idx + 1 : 1);
}
