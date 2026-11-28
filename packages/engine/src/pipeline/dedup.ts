import type { ProxyNode } from '@subdeck/shared';

function buildTransportIdentity(transport: ProxyNode['transport']): string {
  if (!transport) return 'tcp';
  switch (transport.type) {
    case 'tcp':
      return 'tcp';
    case 'ws':
      return `ws:${transport.path ?? ''}|${transport.headers?.Host ?? transport.headers?.host ?? ''}`;
    case 'grpc':
      return `grpc:${transport.serviceName}`;
    case 'http':
      return `http:${(transport.host ?? []).join(',')}|${transport.path ?? ''}`;
    case 'httpupgrade':
      return `httpupgrade:${transport.host ?? ''}|${transport.path ?? ''}`;
    case 'xhttp':
      return `xhttp:${transport.host ?? ''}|${transport.path ?? ''}|${transport.mode ?? ''}`;
  }
}

function buildDedupKey(
  node: ProxyNode,
  strategy: 'server_port_type' | 'server_port_type_creds' | 'name',
): string {
  if (strategy === 'name') {
    return node.name.trim();
  }
  const base = `${node.server.trim().toLowerCase()}:${node.port}:${node.protocol}`;
  if (strategy === 'server_port_type') {
    return base;
  }
  const cred =
    node.uuid ??
    node.password ??
    node.username ??
    node.wg?.publicKey ??
    '';
  const transportId = buildTransportIdentity(node.transport);
  const sni = node.tls?.serverName?.trim().toLowerCase() ?? '';
  const reality = node.tls?.reality
    ? `${node.tls.reality.publicKey}:${node.tls.reality.shortId ?? ''}`
    : '';
  const obfs = `${node.obfs?.type ?? ''}:${node.obfs?.password ?? ''}`;
  const ports = node.ports ?? '';
  const plugin = node.plugin ?? '';
  return [base, transportId, cred, sni, reality, obfs, ports, plugin].join('\0');
}

export function deduplicateNodes(
  nodes: readonly ProxyNode[],
  options: {
    enabled: boolean;
    strategy: 'server_port_type' | 'server_port_type_creds' | 'name';
    keep: 'first' | 'last';
  },
): { nodes: ProxyNode[]; dedupedCount: number } {
  if (!options.enabled || nodes.length <= 1) {
    return { nodes: [...nodes], dedupedCount: 0 };
  }

  const seen = new Map<string, number>();
  const result: ProxyNode[] = [];

  for (const node of nodes) {
    const key = buildDedupKey(node, options.strategy);
    const existingIdx = seen.get(key);
    if (existingIdx === undefined) {
      seen.set(key, result.length);
      result.push(node);
    } else if (options.keep === 'last') {
      result[existingIdx] = node;
    }
  }

  return {
    nodes: result,
    dedupedCount: nodes.length - result.length,
  };
}
