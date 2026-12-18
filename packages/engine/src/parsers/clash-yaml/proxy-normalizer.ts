import type { ProxyNode } from '@subdeck/shared';
import yaml from 'yaml';
import {
  asBool,
  asPort,
  asRecord,
  asString,
  parseClashTls,
  parseClashTransport,
  parseMbps,
} from './protocol-mappers';

export function parseClashYamlProxies(
  input: string,
  idPrefix: string,
): { nodes: ProxyNode[]; warnings: string[] } | null {
  let doc: unknown;
  try {
    doc = yaml.parse(input);
  } catch {
    return null;
  }

  const root = asRecord(doc);
  if (!root || !Array.isArray(root.proxies)) {
    return null;
  }

  const nodes: ProxyNode[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < root.proxies.length; i += 1) {
    const item = asRecord(root.proxies[i]);
    if (!item) {
      warnings.push(`Skipped non-object Clash proxy at index ${i}`);
      continue;
    }

    const name = asString(item.name);
    const server = asString(item.server);
    const port = asPort(item.port);
    const rawType = asString(item.type)?.toLowerCase();

    if (!name || !server || port === null || !rawType) {
      warnings.push(`Skipped invalid Clash proxy at index ${i} (missing name/server/port/type)`);
      continue;
    }

    const nodeId = `${idPrefix}:${i}`;
    const udp = asBool(item.udp);
    const tfo = asBool(item.tfo);
    const transport = parseClashTransport(item);

    if (rawType === 'vless') {
      const uuid = asString(item.uuid);
      if (!uuid) {
        warnings.push(`Skipped VLESS proxy "${name}": missing uuid`);
        continue;
      }
      const tls = parseClashTls(item, false);
      const flow = asString(item.flow);
      nodes.push({
        id: nodeId,
        name,
        protocol: 'vless',
        server,
        port,
        uuid,
        encryption: asString(item.encryption) ?? 'none',
        ...(flow ? { flow } : {}),
        ...(udp !== undefined ? { udp } : {}),
        ...(tfo !== undefined ? { tfo } : {}),
        ...(transport ? { transport } : {}),
        ...(tls ? { tls } : {}),
      });
    } else if (rawType === 'vmess') {
      const uuid = asString(item.uuid);
      if (!uuid) {
        warnings.push(`Skipped VMess proxy "${name}": missing uuid`);
        continue;
      }
      const tls = parseClashTls(item, false);
      const alterId = typeof item.alterId === 'number' ? item.alterId : 0;
      nodes.push({
        id: nodeId,
        name,
        protocol: 'vmess',
        server,
        port,
        uuid,
        alterId,
        cipher: asString(item.cipher) ?? 'auto',
        ...(udp !== undefined ? { udp } : {}),
        ...(tfo !== undefined ? { tfo } : {}),
        ...(transport ? { transport } : {}),
        ...(tls ? { tls } : {}),
      });
    } else if (rawType === 'trojan') {
      const password = asString(item.password);
      if (!password) {
        warnings.push(`Skipped Trojan proxy "${name}": missing password`);
        continue;
      }
      const tls = parseClashTls(item, true);
      nodes.push({
        id: nodeId,
        name,
        protocol: 'trojan',
        server,
        port,
        password,
        ...(udp !== undefined ? { udp } : {}),
        ...(tfo !== undefined ? { tfo } : {}),
        ...(transport ? { transport } : {}),
        ...(tls ? { tls } : {}),
      });
    } else if (rawType === 'ss') {
      const cipher = asString(item.cipher);
      const password = asString(item.password);
      if (!cipher || password === undefined) {
        warnings.push(`Skipped SS proxy "${name}": missing cipher/password`);
        continue;
      }
      const plugin = asString(item.plugin);
      const pluginOpts = asRecord(item['plugin-opts']) ?? undefined;
      nodes.push({
        id: nodeId,
        name,
        protocol: 'ss',
        server,
        port,
        cipher,
        password,
        ...(udp !== undefined ? { udp } : {}),
        ...(tfo !== undefined ? { tfo } : {}),
        ...(plugin ? { plugin } : {}),
        ...(pluginOpts ? { pluginOpts } : {}),
      });
    } else if (rawType === 'hysteria2') {
      const password = asString(item.password) ?? '';
      const obfsType = asString(item.obfs);
      const obfsPassword = asString(item['obfs-password']);
      const upMbps = parseMbps(item.up);
      const downMbps = parseMbps(item.down);
      const ports =
        asString(item.ports) ?? (typeof item.ports === 'number' ? String(item.ports) : undefined);
      const rawHop = item['hop-interval'];
      const hopInterval =
        typeof rawHop === 'number' && Number.isInteger(rawHop) && rawHop > 0
          ? rawHop
          : typeof rawHop === 'string' && /^\d+$/.test(rawHop.trim()) && Number(rawHop.trim()) > 0
            ? Number(rawHop.trim())
            : undefined;
      const tls = parseClashTls(item, true);
      nodes.push({
        id: nodeId,
        name,
        protocol: 'hysteria2',
        server,
        port,
        password,
        ...(udp !== undefined ? { udp } : {}),
        ...(tfo !== undefined ? { tfo } : {}),
        ...(obfsType
          ? { obfs: { type: obfsType, ...(obfsPassword ? { password: obfsPassword } : {}) } }
          : {}),
        ...(upMbps !== undefined ? { upMbps } : {}),
        ...(downMbps !== undefined ? { downMbps } : {}),
        ...(ports ? { ports } : {}),
        ...(hopInterval !== undefined ? { hopInterval } : {}),
        ...(tls ? { tls } : {}),
      });
    } else if (rawType === 'tuic') {
      const uuid = asString(item.uuid);
      if (!uuid) {
        warnings.push(`Skipped TUIC proxy "${name}": missing uuid`);
        continue;
      }
      const password = asString(item.password);
      const ccRaw = asString(item['congestion-controller'])?.toLowerCase();
      const congestionControl =
        ccRaw === 'cubic' || ccRaw === 'new_reno' || ccRaw === 'bbr' ? ccRaw : 'bbr';
      const urmRaw = asString(item['udp-relay-mode'])?.toLowerCase();
      const udpRelayMode = urmRaw === 'quic' ? 'quic' : 'native';
      const tls = parseClashTls(item, true);
      nodes.push({
        id: nodeId,
        name,
        protocol: 'tuic',
        server,
        port,
        uuid,
        ...(password ? { password } : {}),
        congestionControl,
        udpRelayMode,
        ...(udp !== undefined ? { udp } : {}),
        ...(tfo !== undefined ? { tfo } : {}),
        ...(tls ? { tls } : {}),
      });
    } else if (rawType === 'wireguard') {
      const privateKey = asString(item['private-key']);
      const publicKey = asString(item['public-key']);
      const ip = asString(item.ip);
      if (!privateKey || !publicKey || !ip) {
        warnings.push(`Skipped WireGuard proxy "${name}": missing key or ip`);
        continue;
      }
      const preSharedKey = asString(item['pre-shared-key']);
      const ipv6 = asString(item.ipv6);
      const reservedRaw = item.reserved;
      const reserved =
        Array.isArray(reservedRaw) &&
        reservedRaw.length === 3 &&
        reservedRaw.every((x): x is number => typeof x === 'number' && Number.isInteger(x))
          ? ([reservedRaw[0] ?? 0, reservedRaw[1] ?? 0, reservedRaw[2] ?? 0] as [
              number,
              number,
              number,
            ])
          : undefined;
      const mtu = typeof item.mtu === 'number' && item.mtu > 0 ? Math.floor(item.mtu) : undefined;
      nodes.push({
        id: nodeId,
        name,
        protocol: 'wireguard',
        server,
        port,
        ...(udp !== undefined ? { udp } : {}),
        wg: {
          privateKey,
          publicKey,
          ip,
          ...(preSharedKey ? { preSharedKey } : {}),
          ...(ipv6 ? { ipv6 } : {}),
          ...(reserved ? { reserved } : {}),
          ...(mtu ? { mtu } : {}),
        },
      });
    } else if (rawType === 'socks5') {
      const username = asString(item.username);
      const password = asString(item.password);
      const tls = parseClashTls(item, false);
      nodes.push({
        id: nodeId,
        name,
        protocol: 'socks5',
        server,
        port,
        ...(username ? { username } : {}),
        ...(password ? { password } : {}),
        ...(udp !== undefined ? { udp } : {}),
        ...(tls ? { tls } : {}),
      });
    } else if (rawType === 'http') {
      const username = asString(item.username);
      const password = asString(item.password);
      const tls = parseClashTls(item, false);
      nodes.push({
        id: nodeId,
        name,
        protocol: 'http',
        server,
        port,
        ...(username ? { username } : {}),
        ...(password ? { password } : {}),
        ...(tls ? { tls } : {}),
      });
    } else if (rawType === 'anytls') {
      const password = asString(item.password);
      if (!password) {
        warnings.push(`Skipped AnyTLS proxy "${name}": missing password`);
        continue;
      }
      const tls = parseClashTls(item, true);
      nodes.push({
        id: nodeId,
        name,
        protocol: 'anytls',
        server,
        port,
        password,
        ...(udp !== undefined ? { udp } : { udp: true }),
        ...(tfo !== undefined ? { tfo } : {}),
        ...(tls ? { tls } : {}),
      });
    } else {
      warnings.push(`Skipped unsupported Clash proxy type "${rawType}" ("${name}")`);
    }
  }

  return { nodes, warnings };
}
