import type { ProxyProtocol } from '@subdeck/shared';
import type { ResolvedCompilePlan, ResolvedProxyNode } from '../graph/types';
import { encodeProxyUri } from '../parsers/uri';
import { sanitizeP1NodeName } from '../pipeline/rename';
import type { CompileOutput, CompilerPlugin } from './types';

const SURGE_PROTOCOLS: ReadonlySet<ProxyProtocol> = new Set([
  'ss',
  'vmess',
  'trojan',
  'hysteria2',
  'tuic',
  'socks5',
  'http',
]);

const LOON_PROTOCOLS: ReadonlySet<ProxyProtocol> = new Set([
  'ss',
  'vmess',
  'trojan',
  'vless',
  'hysteria2',
  'tuic',
  'wireguard',
  'socks5',
  'http',
]);

export const SHADOWROCKET_PROTOCOLS: ReadonlySet<ProxyProtocol> = new Set([
  'vless',
  'vmess',
  'trojan',
  'ss',
  'hysteria2',
  'tuic',
  'wireguard',
  'socks5',
  'http',
  'anytls',
]);

const QUANX_PROTOCOLS: ReadonlySet<ProxyProtocol> = new Set([
  'ss',
  'vmess',
  'trojan',
  'socks5',
  'http',
]);

export function maybePortBindingDiagnostics(plan: ResolvedCompilePlan, clientName: string) {
  if (!(plan.ir.portBindings ?? []).some((b) => b.enabled)) return [];
  return [
    {
      code: 'PORT_BINDINGS_UNSUPPORTED' as const,
      severity: 'info' as const,
      stage: 'compile' as const,
      message: `${clientName} does not support multi-port inbound routing; configured portBindings were omitted.`,
    },
  ];
}

export function formatSurgeProxyLine(node: ResolvedProxyNode): string {
  const safeName = sanitizeP1NodeName(node.name);
  const tlsPart = node.tls?.enabled
    ? `, tls=true${node.tls.serverName ? `, sni=${node.tls.serverName}` : ''}${node.tls.skipCertVerify ? ', skip-cert-verify=true' : ''}`
    : '';
  const wsPart =
    node.transport?.type === 'ws'
      ? `, ws=true${node.transport.path ? `, ws-path=${node.transport.path}` : ''}${node.transport.headers?.Host ? `, ws-headers=Host:${node.transport.headers.Host}` : ''}`
      : '';

  switch (node.protocol) {
    case 'ss':
      return `${safeName} = ss, ${node.server}, ${node.port}, encrypt-method=${node.cipher ?? 'aes-256-gcm'}, password=${node.password ?? ''}, udp-relay=true`;
    case 'trojan':
      return `${safeName} = trojan, ${node.server}, ${node.port}, password=${node.password ?? ''}${tlsPart}${wsPart}`;
    case 'vmess':
      return `${safeName} = vmess, ${node.server}, ${node.port}, username=${node.uuid ?? ''}${tlsPart}${wsPart}`;
    case 'hysteria2':
      return `${safeName} = hysteria2, ${node.server}, ${node.port}, password=${node.password ?? ''}${tlsPart}`;
    case 'tuic':
      return `${safeName} = tuic-v5, ${node.server}, ${node.port}, uuid=${node.uuid ?? ''}, password=${node.password ?? ''}${tlsPart}`;
    case 'socks5':
      return `${safeName} = socks5, ${node.server}, ${node.port}${node.username ? `, username=${node.username}` : ''}${node.password ? `, password=${node.password}` : ''}`;
    case 'http':
      return `${safeName} = ${node.tls?.enabled ? 'https' : 'http'}, ${node.server}, ${node.port}${node.username ? `, username=${node.username}` : ''}${node.password ? `, password=${node.password}` : ''}`;
    case 'anytls':
      return `${safeName} = anytls, ${node.server}, ${node.port}, password=${node.password ?? ''}${tlsPart}`;
    default:
      return `${safeName} = custom, ${node.server}, ${node.port}`;
  }
}

export const surgeCompiler: CompilerPlugin = {
  id: 'surge',
  displayName: 'Surge',
  capabilityLevel: 'nodes-and-basic',
  contentType: 'text/plain; charset=utf-8',
  fileExtension: 'conf',
  supportedProtocols: SURGE_PROTOCOLS,
  unsupportedTransports: new Set(['xhttp']),

  compile(plan: ResolvedCompilePlan): CompileOutput {
    const cleanNodes = plan.nodes.filter((n) => !n.isChainedClone);
    const lines = [
      '[General]',
      'loglevel = notify',
      `ipv6 = ${plan.ir.dns.ipv6}`,
      '',
      '[Proxy]',
      'DIRECT = direct',
      ...cleanNodes.map(formatSurgeProxyLine),
      '',
      '[Proxy Group]',
      ...plan.groups.map((g) => {
        const type =
          g.spec.type === 'select'
            ? 'select'
            : g.spec.type === 'fallback'
              ? 'fallback'
              : 'url-test';
        const members = g.members
          .map((m) =>
            m.kind === 'builtin'
              ? m.target === 'REJECT_DROP'
                ? 'REJECT'
                : m.target
              : m.kind === 'group'
                ? plan.groupById.get(m.groupId)?.displayName
                : plan.nodeById.get(m.nodeId)?.name,
          )
          .filter((x): x is string => Boolean(x));
        const safeMembers = members.length > 0 ? members : ['DIRECT'];
        const hc = g.spec.healthCheck;
        const extra =
          type === 'url-test' || type === 'fallback'
            ? `, url=${hc?.url ?? plan.ir.groupDefaults.testUrl}, interval=${hc?.intervalSec ?? plan.ir.groupDefaults.intervalSec}`
            : '';
        return `${g.displayName} = ${type}, ${safeMembers.join(', ')}${extra}`;
      }),
      '',
      '[Rule]',
      'GEOIP,LAN,DIRECT,no-resolve',
      ...(plan.ir.clientBase.blockQuic !== false
        ? ['AND,((PROTOCOL,UDP),(DEST-PORT,443)),REJECT-NO-DROP']
        : []),
      'GEOIP,CN,DIRECT',
      `FINAL,${plan.finalTarget.kind === 'group' ? (plan.groupById.get(plan.finalTarget.groupId)?.displayName ?? 'DIRECT') : 'DIRECT'}`,
    ];

    return {
      content: lines.join('\n'),
      diagnostics: [
        {
          code: 'CAPABILITY_DOWNGRADE',
          severity: 'info',
          stage: 'compile',
          message:
            'Surge target emits basic [Proxy], [Proxy Group], and fallback [Rule] sections; Mihomo/Sing-box anti-leak DNS, remote rule-sets, and chain clones are omitted.',
        },
        ...maybePortBindingDiagnostics(plan, 'Surge'),
      ],
    };
  },
};

export const loonCompiler: CompilerPlugin = {
  id: 'loon',
  displayName: 'Loon',
  capabilityLevel: 'nodes-and-basic',
  contentType: 'text/plain; charset=utf-8',
  fileExtension: 'conf',
  supportedProtocols: LOON_PROTOCOLS,
  unsupportedTransports: new Set(['xhttp']),

  compile(plan: ResolvedCompilePlan): CompileOutput {
    const cleanNodes = plan.nodes.filter((n) => !n.isChainedClone);
    const lines = [
      '[General]',
      `ipv6 = ${plan.ir.dns.ipv6}`,
      '',
      '[Proxy]',
      ...cleanNodes.map((n) => {
        if (n.protocol === 'vless') {
          return `${n.name} = VLESS,${n.server},${n.port},"${n.uuid ?? ''}",fast-open=false`;
        }
        return formatSurgeProxyLine(n);
      }),
      '',
      '[Proxy Group]',
      ...plan.groups.map((g) => {
        const type = g.spec.type === 'select' ? 'select' : 'url-test';
        const members = g.members
          .map((m) =>
            m.kind === 'builtin'
              ? m.target === 'REJECT_DROP'
                ? 'REJECT'
                : m.target
              : m.kind === 'group'
                ? plan.groupById.get(m.groupId)?.displayName
                : plan.nodeById.get(m.nodeId)?.name,
          )
          .filter((x): x is string => Boolean(x));
        return `${g.displayName} = ${type},${(members.length > 0 ? members : ['DIRECT']).join(',')}`;
      }),
      '',
      '[Rule]',
      'GEOIP,CN,DIRECT',
      `FINAL,${plan.finalTarget.kind === 'group' ? (plan.groupById.get(plan.finalTarget.groupId)?.displayName ?? 'DIRECT') : 'DIRECT'}`,
    ];

    return {
      content: lines.join('\n'),
      diagnostics: [
        {
          code: 'CAPABILITY_DOWNGRADE',
          severity: 'info',
          stage: 'compile',
          message:
            'Loon target emits basic [Proxy] and [Proxy Group] sections; full rule-sets, anti-leak DNS, and chain clones are omitted.',
        },
        ...maybePortBindingDiagnostics(plan, 'Loon'),
      ],
    };
  },
};

export const shadowrocketCompiler: CompilerPlugin = {
  id: 'shadowrocket',
  displayName: 'Shadowrocket',
  capabilityLevel: 'nodes-only',
  contentType: 'text/plain; charset=utf-8',
  fileExtension: 'txt',
  supportedProtocols: SHADOWROCKET_PROTOCOLS,

  compile(plan: ResolvedCompilePlan): CompileOutput {
    const uris = plan.nodes
      .filter((n) => !n.isChainedClone)
      .map((n) => encodeProxyUri(n))
      .filter((u): u is string => Boolean(u));

    return {
      content: uris.join('\n'),
      diagnostics: [
        {
          code: 'CAPABILITY_DOWNGRADE',
          severity: 'info',
          stage: 'compile',
          message:
            'Shadowrocket target emits clean node URIs; groups, rules, DNS, and chain-proxy clones are omitted.',
        },
        ...maybePortBindingDiagnostics(plan, 'Shadowrocket'),
      ],
    };
  },
};

export const quanxCompiler: CompilerPlugin = {
  id: 'quanx',
  displayName: 'Quantumult X',
  capabilityLevel: 'nodes-and-basic',
  contentType: 'text/plain; charset=utf-8',
  fileExtension: 'conf',
  supportedProtocols: QUANX_PROTOCOLS,
  unsupportedTransports: new Set(['xhttp', 'grpc', 'httpupgrade']),

  compile(plan: ResolvedCompilePlan): CompileOutput {
    const cleanNodes = plan.nodes.filter((n) => !n.isChainedClone);
    const serverLines = cleanNodes
      .map((n) => {
        switch (n.protocol) {
          case 'ss':
            return `shadowsocks=${n.server}:${n.port}, method=${n.cipher ?? 'aes-256-gcm'}, password=${n.password ?? ''}, tag=${n.name}`;
          case 'vmess':
            return `vmess=${n.server}:${n.port}, method=${n.cipher ?? 'auto'}, password=${n.uuid ?? ''}, ${n.tls?.enabled ? 'obfs=over-tls, ' : ''}tag=${n.name}`;
          case 'trojan':
            return `trojan=${n.server}:${n.port}, password=${n.password ?? ''}, over-tls=true${n.tls?.serverName ? `, tls-host=${n.tls.serverName}` : ''}, tag=${n.name}`;
          case 'http':
            return `http=${n.server}:${n.port}${n.username ? `, username=${n.username}` : ''}${n.password ? `, password=${n.password}` : ''}, tag=${n.name}`;
          case 'socks5':
            return `socks5=${n.server}:${n.port}${n.username ? `, username=${n.username}` : ''}${n.password ? `, password=${n.password}` : ''}, tag=${n.name}`;
          default:
            return '';
        }
      })
      .filter(Boolean);

    const lines = [
      '[server_local]',
      ...serverLines,
      '',
      '[policy]',
      ...plan.groups.map((g) => {
        const type = g.spec.type === 'select' ? 'static' : 'url-latency-benchmark';
        const members = g.members
          .map((m) =>
            m.kind === 'builtin'
              ? m.target === 'DIRECT'
                ? 'direct'
                : 'reject'
              : m.kind === 'group'
                ? plan.groupById.get(m.groupId)?.displayName
                : plan.nodeById.get(m.nodeId)?.name,
          )
          .filter((x): x is string => Boolean(x));
        return `${type}=${g.displayName}, ${(members.length > 0 ? members : ['direct']).join(', ')}`;
      }),
      '',
      '[filter_local]',
      'geoip, cn, direct',
      `final, ${plan.finalTarget.kind === 'group' ? (plan.groupById.get(plan.finalTarget.groupId)?.displayName ?? 'direct') : 'direct'}`,
    ];

    return {
      content: lines.join('\n'),
      diagnostics: [
        {
          code: 'CAPABILITY_DOWNGRADE',
          severity: 'info',
          stage: 'compile',
          message:
            'Quantumult X target emits basic [server_local] and [policy]; VLESS/Hysteria2/TUIC/WireGuard, anti-leak DNS, and chain clones are omitted.',
        },
        ...maybePortBindingDiagnostics(plan, 'Quantumult X'),
      ],
    };
  },
};
