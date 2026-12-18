import { compileTemplate } from '@subdeck/engine';
import { createDefaultTemplateIR } from '@subdeck/shared/ir';
import type { ProxyNode } from '@subdeck/shared/models';
import yaml from 'yaml';
import type { ProbeTargetItem } from '../types';

export interface TempMihomoListener {
  name: string;
  type: 'mixed';
  port: number;
  listen: '127.0.0.1';
  proxy: string;
}

export type TempMihomoRunConfig = {
  mode: 'rule';
  'allow-lan': false;
  'log-level': 'silent';
  'unified-delay': true;
  'external-controller': string;
  secret: string;
  proxies: Record<string, unknown>[];
  listeners: TempMihomoListener[];
  rules: string[];
};

/**
 * Compile nodes into flat Mihomo `proxies` entries using a minimal IR
 * (no dedup / no rename / no filters) so every node keeps a slot.
 */
export function buildTempMihomoProxies(nodes: readonly ProxyNode[]): Record<string, unknown>[] {
  const ir = createDefaultTemplateIR({
    clientBase: {
      fullConfig: false,
      // IR schema 要求 mixedPort ≥ 1024；探测只用编译出的 proxies 数组，
      // 顶层 mixed-port 会被 buildProbeRunConfig 覆盖，这里取 schema 默认值占位。
      mixedPort: 7890,
      allowLan: false,
      unifiedDelay: true,
      tcpConcurrent: true,
      blockQuic: false,
      singboxTun: false,
      singboxClashApi: false,
    },
    dns: {
      enabled: false,
      preset: 'anti-leak-fakeip',
      mode: 'fake-ip',
      ipv6: false,
      respectRules: false,
      dnsProxyGroupId: null,
      bootstrapDns: [],
      domesticDns: [],
      proxyServerDns: [],
      overseasDns: [],
      windowsNcsiBypass: false,
      extraFakeIpBypass: [],
      fakeIpRangeV4: '198.18.0.1/16',
      fakeIpRangeV6: 'fc00::/18',
      hosts: {},
    },
    nodePipeline: {
      dedup: { enabled: false, strategy: 'server_port_type_creds', keep: 'first' },
      filters: {
        excludeInfoNodes: false,
        excludeKeywords: [],
        includeKeywords: [],
        excludeRegions: [],
        includeRegions: [],
        multiplierFilter: { enabled: false, includeUnknown: true },
      },
      rename: {
        preset: 'classic',
        sourcePrefix: { enabled: false, format: 'none' },
        flagFronting: false,
        emojiTagging: {
          enabled: false,
          useBuiltin364Rules: false,
          removeOldEmoji: false,
          customRules: [],
        },
        replacements: [],
        normalizeWhitespace: false,
        dedupNodeNames: false,
      },
    },
  });

  const compiled = compileTemplate({
    ir,
    nodes: [...nodes],
    target: 'mihomo',
    mode: 'preview',
  });
  const doc = (yaml.parse(compiled.content) ?? {}) as { proxies?: Record<string, unknown>[] };
  return doc.proxies ?? [];
}

/**
 * Give each node a safe deterministic unique name (`p_<i>`) in the temp Mihomo
 * instance; landing nodes with an explicit `dialerNode` get a `dialer_<i>` companion.
 */
export function tagBatchNodes(batch: readonly ProbeTargetItem[]): ProxyNode[] {
  const taggedNodes: ProxyNode[] = batch.map((b, i) => ({
    ...b.node,
    name: `p_${i}`,
  }));

  // Support chain-proxy (dialer-proxy) for landing nodes via explicit dialerNode
  for (let i = 0; i < batch.length; i += 1) {
    const dialerNode = batch[i]?.dialerNode;
    if (dialerNode) {
      taggedNodes.push({ ...dialerNode, name: `dialer_${i}` });
    }
  }
  return taggedNodes;
}

/** Wire `dialer-proxy` on each landing proxy whose dialer survived compilation. */
export function wireDialerProxies(
  serializedProxies: Record<string, unknown>[],
  batch: readonly ProbeTargetItem[],
): void {
  const serializedByName = new Map(serializedProxies.map((p) => [String(p.name), p]));
  for (let i = 0; i < batch.length; i += 1) {
    const dialerTag = `dialer_${i}`;
    const targetProxy = serializedByName.get(`p_${i}`);
    if (batch[i]?.dialerNode && targetProxy && serializedByName.has(dialerTag)) {
      targetProxy['dialer-proxy'] = dialerTag;
    }
  }
}

/** One loopback `mixed` listener per node that actually compiled to a proxy. */
export function buildListeners(
  batchLength: number,
  listenerPorts: readonly number[],
  validProxyNames: ReadonlySet<string>,
): TempMihomoListener[] {
  const out: TempMihomoListener[] = [];
  for (let i = 0; i < batchLength; i += 1) {
    if (validProxyNames.has(`p_${i}`)) {
      out.push({
        name: `in_${i}`,
        type: 'mixed',
        port: listenerPorts[i] ?? 0,
        listen: '127.0.0.1',
        proxy: `p_${i}`,
      });
    }
  }
  return out;
}

export function buildProbeRunConfig(params: {
  ctrlPort: number;
  secret: string;
  proxies: Record<string, unknown>[];
  listeners: TempMihomoListener[];
}): TempMihomoRunConfig {
  const { ctrlPort, secret, proxies, listeners } = params;
  return {
    mode: 'rule',
    'allow-lan': false,
    'log-level': 'silent',
    'unified-delay': true,
    'external-controller': `127.0.0.1:${ctrlPort}`,
    secret,
    proxies,
    listeners,
    rules: ['MATCH,DIRECT'],
  };
}
