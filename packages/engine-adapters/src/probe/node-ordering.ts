import type { ProxyNode } from '@subdeck/shared/models';
import ipaddr from 'ipaddr.js';

/**
 * Group nodes by `/24` IPv4 subnet (or root domain) and round-robin interleave
 * to avoid hammering the same entry IP concurrently.
 */
export function shuffleBySubnet24<T extends { node: ProxyNode }>(items: readonly T[]): T[] {
  const buckets = new Map<string, T[]>();
  for (const item of items) {
    const server = item.node.server.trim().toLowerCase();
    let bucketKey = server;
    if (ipaddr.isValid(server)) {
      try {
        const parsed = ipaddr.parse(server);
        if (parsed.kind() === 'ipv4') {
          const octets = (parsed as ipaddr.IPv4).octets;
          bucketKey = `${octets[0]}.${octets[1]}.${octets[2]}.0/24`;
        } else {
          bucketKey = parsed.toNormalizedString().split(':').slice(0, 4).join(':');
        }
      } catch {
        // Keep raw server
      }
    } else {
      const parts = server.split('.');
      bucketKey = parts.length >= 2 ? parts.slice(-2).join('.') : server;
    }
    const list = buckets.get(bucketKey) ?? [];
    list.push(item);
    buckets.set(bucketKey, list);
  }

  const queues = [...buckets.values()].sort((a, b) => b.length - a.length);
  const out: T[] = [];
  let remaining = true;
  while (remaining) {
    remaining = false;
    for (const q of queues) {
      const next = q.shift();
      if (next) {
        out.push(next);
        remaining = true;
      }
    }
  }
  return out;
}
