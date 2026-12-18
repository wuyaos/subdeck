import { createDefaultTemplateIR } from '../../ir/defaults';
import type { PortBinding, ProxyGroupSpec, TemplateIRv1 } from '../../ir/schema';
import { buildCoreTier1To3Groups, createAntiLeakDnsConfig } from '../shared-groups';
import { openclashAdblockGroups, openclashInfraGroups } from './dns-tun';
import { openclashPrimaryGroups } from './groups';
import { buildOpenClashRuleSets } from './rules';

/**
 * Unified 5-tier OpenClash group layout:
 * - Tier 1: Core Entry (`proxy`, `auto`, `manual-1`, `ai`)
 * - Tier 2: Regional AI Auto (`ai-us`, `ai-jp`, `ai-tw`, `ai-sg`)
 * - Tier 3: Normal Regional Auto + Low-rate (`auto-hk/tw/sg/jp/us/other`, `low-rate`)
 * - Tier 4: Business Rule Groups + Infra & backward-compat hidden groups (`manual-2`, `auto-cn`)
 * - Tier 5: Port-scoped groups (composed orthogonally via `applyMultiPortPack`)
 */
export function buildOpenClashGroups(options: { includeAdBlock: boolean }): ProxyGroupSpec[] {
  const groups: ProxyGroupSpec[] = [...buildCoreTier1To3Groups(), ...openclashPrimaryGroups()];

  if (options.includeAdBlock) {
    groups.push(...openclashAdblockGroups());
  }

  groups.push(...openclashInfraGroups());

  return groups;
}

export { buildOpenClashRuleSets };

export function buildOpenClashPreset(params: {
  presetOrigin:
    | 'openclash-general'
    | 'openclash-router'
    | 'openclash-app-proxy'
    | 'openclash-multiport'
    | 'openclash-router-multiport';
  name: string;
  description: string;
  tags: string[];
  includeAdBlock: boolean;
  excludedRuleSetIds: ReadonlySet<string>;
  portBindings?: PortBinding[];
}): TemplateIRv1 {
  return createDefaultTemplateIR({
    meta: {
      name: params.name,
      description: params.description,
      author: 'OpenClash-Rules',
      tags: params.tags,
      presetOrigin: params.presetOrigin,
    },
    groups: buildOpenClashGroups({ includeAdBlock: params.includeAdBlock }),
    portBindings: params.portBindings ?? [],
    ruleSets: buildOpenClashRuleSets(params.excludedRuleSetIds),
    customRules: [
      {
        id: 'oc-dev-github-api',
        enabled: true,
        type: 'DOMAIN',
        value: 'api.github.com',
        target: { kind: 'group', groupId: 'developer' },
        position: 'top',
        noResolve: false,
        ports: ['main', 'ai'],
        comment: '将 GitHub API 归属开发组，避免被 oc-ai 误路由至 AI 节点',
      },
    ],
    finalTarget: { kind: 'group', groupId: 'final' },
    dns: createAntiLeakDnsConfig('proxy'),
  });
}
