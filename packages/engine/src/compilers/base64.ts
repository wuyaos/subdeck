import type { ProxyProtocol } from '@subdeck/shared';
import type { ResolvedCompilePlan } from '../graph/types';
import { encodeBase64Utf8 } from '../parsers/base64';
import { encodeProxyUri } from '../parsers/uri';
import type { CompileOutput, CompilerPlugin } from './types';

const BASE64_PROTOCOLS: ReadonlySet<ProxyProtocol> = new Set([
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

export const base64Compiler: CompilerPlugin = {
  id: 'base64',
  displayName: 'Base64 URI List',
  capabilityLevel: 'nodes-only',
  contentType: 'text/plain; charset=utf-8',
  fileExtension: 'txt',
  supportedProtocols: BASE64_PROTOCOLS,

  compile(plan: ResolvedCompilePlan): CompileOutput {
    const uris = plan.nodes
      .filter((n) => !n.isChainedClone)
      .map((n) => encodeProxyUri(n))
      .filter((u): u is string => Boolean(u));

    return {
      content: encodeBase64Utf8(uris.join('\n')),
      diagnostics: [
        {
          code: 'CAPABILITY_DOWNGRADE',
          severity: 'info',
          stage: 'compile',
          message:
            'Base64 target emits clean node URIs only; proxy groups, rules, DNS, and chain-proxy clones are omitted.',
        },
      ],
    };
  },
};
