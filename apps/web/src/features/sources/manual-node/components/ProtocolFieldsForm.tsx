import type { ManualNodeDto, ProxyProtocol, TransportConfig } from '@subdeck/shared';
import { FieldLabel, Input, Select } from '@/components/ui/Primitives';

export interface NodeFormState {
  name: string;
  protocol: ProxyProtocol;
  server: string;
  port: number;
  udp: boolean;
  tfo: boolean;
  uuid: string;
  flow: string;
  cipher: string;
  alterId: number;
  password: string;
  username: string;
  ports: string;
  upMbps: string;
  downMbps: string;
  obfsType: string;
  obfsPassword: string;
  congestionControl: 'cubic' | 'new_reno' | 'bbr';
  udpRelayMode: 'native' | 'quic';
  tlsEnabled: boolean;
  serverName: string;
  fingerprint: string;
  alpnText: string;
  skipCertVerify: boolean;
  realityPublicKey: string;
  realityShortId: string;
  transportType: TransportConfigType;
  transportPath: string;
  transportHost: string;
  grpcServiceName: string;
  xhttpMode: 'auto' | 'packet-up' | 'stream-up' | 'stream-one';
  wgPrivateKey: string;
  wgPublicKey: string;
  wgPreSharedKey: string;
  wgIp: string;
  wgIpv6: string;
  wgMtu: string;
  sourceId: string;
  tagsText: string;
  enabled: boolean;
}

type TransportConfigType = TransportConfig['type'];

export function buildInitialState(editing?: ManualNodeDto | null): NodeFormState {
  const cfg = editing?.config;
  const tr = cfg?.transport;
  const tls = cfg?.tls;
  const wg = cfg?.wg;

  return {
    name: cfg?.name ?? editing?.name ?? '',
    protocol: cfg?.protocol ?? editing?.protocol ?? 'vless',
    server: cfg?.server ?? editing?.server ?? '',
    port: cfg?.port ?? editing?.port ?? 443,
    udp: cfg?.udp ?? true,
    tfo: cfg?.tfo ?? false,
    uuid: cfg?.uuid ?? '',
    flow: cfg?.flow ?? '',
    cipher: cfg?.cipher ?? 'auto',
    alterId: cfg?.alterId ?? 0,
    password: cfg?.password ?? '',
    username: cfg?.username ?? '',
    ports: cfg?.ports ?? '',
    upMbps: cfg?.upMbps ? String(cfg.upMbps) : '',
    downMbps: cfg?.downMbps ? String(cfg.downMbps) : '',
    obfsType: cfg?.obfs?.type ?? '',
    obfsPassword: cfg?.obfs?.password ?? '',
    congestionControl: cfg?.congestionControl ?? 'bbr',
    udpRelayMode: cfg?.udpRelayMode ?? 'native',
    tlsEnabled: tls?.enabled ?? true,
    serverName: tls?.serverName ?? '',
    fingerprint: tls?.fingerprint ?? 'chrome',
    alpnText: tls?.alpn?.join(',') ?? '',
    skipCertVerify: tls?.skipCertVerify ?? false,
    realityPublicKey: tls?.reality?.publicKey ?? '',
    realityShortId: tls?.reality?.shortId ?? '',
    transportType: tr?.type ?? 'tcp',
    transportPath: tr && 'path' in tr && tr.path ? tr.path : '/',
    transportHost:
      tr && 'host' in tr ? (Array.isArray(tr.host) ? tr.host.join(',') : (tr.host ?? '')) : '',
    grpcServiceName: tr?.type === 'grpc' ? tr.serviceName : '',
    xhttpMode: tr?.type === 'xhttp' ? (tr.mode ?? 'auto') : 'auto',
    wgPrivateKey: wg?.privateKey ?? '',
    wgPublicKey: wg?.publicKey ?? '',
    wgPreSharedKey: wg?.preSharedKey ?? '',
    wgIp: wg?.ip ?? '10.0.0.2/32',
    wgIpv6: wg?.ipv6 ?? '',
    wgMtu: wg?.mtu ? String(wg.mtu) : '1280',
    sourceId: editing?.sourceId ?? '',
    tagsText: editing?.tags.join(', ') ?? '',
    enabled: editing?.enabled ?? true,
  };
}

interface ProtocolFieldsFormProps {
  form: NodeFormState;
  set: <K extends keyof NodeFormState>(key: K, val: NodeFormState[K]) => void;
}

export function ProtocolFieldsForm({ form, set }: ProtocolFieldsFormProps) {
  return (
    <>
      {/* Protocol-specific credentials */}
      {(form.protocol === 'vless' || form.protocol === 'vmess' || form.protocol === 'tuic') && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label="UUID">
            <Input
              value={form.uuid}
              onChange={(e) => set('uuid', e.target.value)}
              placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
              className="font-mono text-xs"
            />
          </FieldLabel>
          {form.protocol === 'vless' && (
            <FieldLabel label="Flow (如 xtls-rprx-vision)">
              <Input
                value={form.flow}
                onChange={(e) => set('flow', e.target.value)}
                placeholder="xtls-rprx-vision"
              />
            </FieldLabel>
          )}
          {form.protocol === 'vmess' && (
            <FieldLabel label="加密方式 (Cipher)">
              <Input
                value={form.cipher}
                onChange={(e) => set('cipher', e.target.value)}
                placeholder="auto / aes-128-gcm / chacha20-poly1305"
              />
            </FieldLabel>
          )}
          {form.protocol === 'tuic' && (
            <FieldLabel label="密码 (TUIC Password)">
              <Input value={form.password} onChange={(e) => set('password', e.target.value)} />
            </FieldLabel>
          )}
        </div>
      )}

      {(form.protocol === 'trojan' ||
        form.protocol === 'ss' ||
        form.protocol === 'hysteria2' ||
        form.protocol === 'socks5' ||
        form.protocol === 'http' ||
        form.protocol === 'anytls') && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {form.protocol === 'ss' && (
            <FieldLabel label="加密算法 (Cipher)">
              <Input
                value={form.cipher}
                onChange={(e) => set('cipher', e.target.value)}
                placeholder="2022-blake3-aes-128-gcm / aes-256-gcm"
              />
            </FieldLabel>
          )}
          {(form.protocol === 'socks5' || form.protocol === 'http') && (
            <FieldLabel label="用户名 (可选)">
              <Input value={form.username} onChange={(e) => set('username', e.target.value)} />
            </FieldLabel>
          )}
          <FieldLabel label="密码">
            <Input
              value={form.password}
              onChange={(e) => set('password', e.target.value)}
              placeholder="节点密码"
            />
          </FieldLabel>
        </div>
      )}

      {form.protocol === 'hysteria2' && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <FieldLabel label="端口跳跃">
            <Input
              value={form.ports}
              onChange={(e) => set('ports', e.target.value)}
              placeholder="20000-30000"
            />
          </FieldLabel>
          <FieldLabel label="上行 Mbps">
            <Input
              value={form.upMbps}
              onChange={(e) => set('upMbps', e.target.value)}
              placeholder="100"
            />
          </FieldLabel>
          <FieldLabel label="下行 Mbps">
            <Input
              value={form.downMbps}
              onChange={(e) => set('downMbps', e.target.value)}
              placeholder="200"
            />
          </FieldLabel>
          <FieldLabel label="Obfs 类型">
            <Input
              value={form.obfsType}
              onChange={(e) => set('obfsType', e.target.value)}
              placeholder="salamander"
            />
          </FieldLabel>
        </div>
      )}

      {form.protocol === 'tuic' && (
        <div className="grid grid-cols-2 gap-3">
          <FieldLabel label="拥塞控制">
            <Select
              value={form.congestionControl}
              onChange={(e) =>
                set('congestionControl', e.target.value as 'cubic' | 'new_reno' | 'bbr')
              }
            >
              <option value="bbr">BBR</option>
              <option value="cubic">Cubic</option>
              <option value="new_reno">New Reno</option>
            </Select>
          </FieldLabel>
          <FieldLabel label="UDP 中继模式">
            <Select
              value={form.udpRelayMode}
              onChange={(e) => set('udpRelayMode', e.target.value as 'native' | 'quic')}
            >
              <option value="native">native</option>
              <option value="quic">quic</option>
            </Select>
          </FieldLabel>
        </div>
      )}

      {form.protocol === 'wireguard' && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldLabel label="Private Key">
              <Input
                value={form.wgPrivateKey}
                onChange={(e) => set('wgPrivateKey', e.target.value)}
                className="font-mono text-xs"
              />
            </FieldLabel>
            <FieldLabel label="Peer Public Key">
              <Input
                value={form.wgPublicKey}
                onChange={(e) => set('wgPublicKey', e.target.value)}
                className="font-mono text-xs"
              />
            </FieldLabel>
            <FieldLabel label="Local IP">
              <Input
                value={form.wgIp}
                onChange={(e) => set('wgIp', e.target.value)}
                placeholder="10.0.0.2/32"
              />
            </FieldLabel>
            <FieldLabel label="MTU">
              <Input
                value={form.wgMtu}
                onChange={(e) => set('wgMtu', e.target.value)}
                placeholder="1280"
              />
            </FieldLabel>
          </div>
        </div>
      )}
    </>
  );
}
