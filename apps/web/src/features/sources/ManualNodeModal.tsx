import type {
  ManualNodeDto,
  ProxyNode,
  ProxyProtocol,
  SourceSummaryDto,
  TransportConfig,
} from '@subdeck/shared';
import type React from 'react';
import { useEffect, useState } from 'react';
import { Button, FieldLabel, Input, Modal, Select, Switch } from '@/components/ui/Primitives';

const PROTOCOLS: Array<{ value: ProxyProtocol; label: string }> = [
  { value: 'vless', label: 'VLESS' },
  { value: 'vmess', label: 'VMess' },
  { value: 'trojan', label: 'Trojan' },
  { value: 'ss', label: 'Shadowsocks (SS)' },
  { value: 'hysteria2', label: 'Hysteria2' },
  { value: 'tuic', label: 'TUIC v5' },
  { value: 'wireguard', label: 'WireGuard' },
  { value: 'socks5', label: 'SOCKS5' },
  { value: 'http', label: 'HTTP / HTTPS' },
  { value: 'anytls', label: 'AnyTLS' },
];

type TransportType = TransportConfig['type'];

interface NodeFormState {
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
  transportType: TransportType;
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

function buildInitialState(editing?: ManualNodeDto | null): NodeFormState {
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

export function ManualNodeModal({
  open,
  onClose,
  editing,
  sources,
  saving,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  editing: ManualNodeDto | null;
  sources: SourceSummaryDto[];
  saving: boolean;
  onSubmit: (payload: {
    id?: string;
    sourceId: string | null;
    tags: string[];
    enabled: boolean;
    config: ProxyNode;
  }) => void;
}) {
  const [form, setForm] = useState<NodeFormState>(() => buildInitialState(editing));

  useEffect(() => {
    if (open) {
      setForm(buildInitialState(editing));
    }
  }, [open, editing]);

  const set = <K extends keyof NodeFormState>(key: K, val: NodeFormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: val }));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();

    let transport: TransportConfig | undefined;
    if (form.transportType === 'tcp') {
      transport = { type: 'tcp' };
    } else if (form.transportType === 'ws') {
      transport = {
        type: 'ws',
        path: form.transportPath || '/',
        ...(form.transportHost ? { headers: { Host: form.transportHost } } : {}),
      };
    } else if (form.transportType === 'grpc') {
      transport = {
        type: 'grpc',
        serviceName: form.grpcServiceName || 'grpc',
      };
    } else if (form.transportType === 'http') {
      transport = {
        type: 'http',
        path: form.transportPath || '/',
        ...(form.transportHost
          ? {
              host: form.transportHost
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
            }
          : {}),
      };
    } else if (form.transportType === 'httpupgrade') {
      transport = {
        type: 'httpupgrade',
        path: form.transportPath || '/',
        ...(form.transportHost ? { host: form.transportHost } : {}),
      };
    } else if (form.transportType === 'xhttp') {
      transport = {
        type: 'xhttp',
        path: form.transportPath || '/',
        mode: form.xhttpMode,
        ...(form.transportHost ? { host: form.transportHost } : {}),
      };
    }

    const alpn = form.alpnText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const config: ProxyNode = {
      id: editing?.config?.id ?? editing?.id ?? `manual-${Date.now()}`,
      name: form.name.trim(),
      protocol: form.protocol,
      server: form.server.trim(),
      port: Number(form.port) || 443,
      udp: form.udp,
      tfo: form.tfo || undefined,
      ...(form.protocol !== 'wireguard' && form.protocol !== 'ss'
        ? {
            tls: {
              enabled: form.tlsEnabled,
              ...(form.serverName.trim() ? { serverName: form.serverName.trim() } : {}),
              ...(form.fingerprint.trim() ? { fingerprint: form.fingerprint.trim() } : {}),
              ...(alpn.length > 0 ? { alpn } : {}),
              ...(form.skipCertVerify ? { skipCertVerify: true } : {}),
              ...(form.realityPublicKey.trim()
                ? {
                    reality: {
                      publicKey: form.realityPublicKey.trim(),
                      ...(form.realityShortId.trim()
                        ? { shortId: form.realityShortId.trim() }
                        : {}),
                    },
                  }
                : {}),
            },
          }
        : {}),
      ...(form.protocol === 'vless' || form.protocol === 'vmess' || form.protocol === 'trojan'
        ? { transport }
        : {}),
      ...(form.protocol === 'vless' || form.protocol === 'vmess' || form.protocol === 'tuic'
        ? { uuid: form.uuid.trim() || undefined }
        : {}),
      ...(form.protocol === 'vless' && form.flow.trim() ? { flow: form.flow.trim() } : {}),
      ...(form.protocol === 'vmess'
        ? { alterId: Number(form.alterId) || 0, cipher: form.cipher || 'auto' }
        : {}),
      ...(form.protocol === 'ss'
        ? { cipher: form.cipher || 'aes-256-gcm', password: form.password }
        : {}),
      ...(form.protocol === 'trojan' ||
      form.protocol === 'hysteria2' ||
      form.protocol === 'tuic' ||
      form.protocol === 'socks5' ||
      form.protocol === 'http' ||
      form.protocol === 'anytls'
        ? { password: form.password || undefined }
        : {}),
      ...(form.protocol === 'socks5' || form.protocol === 'http'
        ? { username: form.username.trim() || undefined }
        : {}),
      ...(form.protocol === 'hysteria2'
        ? {
            ports: form.ports.trim() || undefined,
            upMbps: form.upMbps ? Number(form.upMbps) : undefined,
            downMbps: form.downMbps ? Number(form.downMbps) : undefined,
            ...(form.obfsType.trim()
              ? { obfs: { type: form.obfsType.trim(), password: form.obfsPassword || undefined } }
              : {}),
          }
        : {}),
      ...(form.protocol === 'tuic'
        ? {
            congestionControl: form.congestionControl,
            udpRelayMode: form.udpRelayMode,
          }
        : {}),
      ...(form.protocol === 'wireguard'
        ? {
            wg: {
              privateKey: form.wgPrivateKey.trim(),
              publicKey: form.wgPublicKey.trim(),
              ...(form.wgPreSharedKey.trim() ? { preSharedKey: form.wgPreSharedKey.trim() } : {}),
              ip: form.wgIp.trim() || '10.0.0.2/32',
              ...(form.wgIpv6.trim() ? { ipv6: form.wgIpv6.trim() } : {}),
              ...(form.wgMtu ? { mtu: Number(form.wgMtu) } : {}),
            },
          }
        : {}),
    };

    const tags = form.tagsText
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);

    onSubmit({
      id: editing?.id,
      sourceId: form.sourceId || null,
      tags,
      enabled: form.enabled,
      config,
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? `编辑自建节点 / ${editing.name}` : '新建自建节点'}
      subtitle="支持 VLESS / Reality / XHTTP / VMess / Trojan / SS / Hy2 / TUIC / WireGuard / SOCKS5 / HTTP"
      maxWidth="max-w-2xl"
    >
      <form id="manual-node-form" onSubmit={handleSave} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <FieldLabel label="节点名称">
            <Input
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder="例如: 🇯🇵 日本家宽"
              required
            />
          </FieldLabel>
          <FieldLabel label="协议类型">
            <Select
              value={form.protocol}
              onChange={(e) => set('protocol', e.target.value as ProxyProtocol)}
            >
              {PROTOCOLS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </Select>
          </FieldLabel>
          <FieldLabel label="所属合集 / 来源 (可选)">
            <Select value={form.sourceId} onChange={(e) => set('sourceId', e.target.value)}>
              <option value="">默认自建池</option>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </FieldLabel>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <FieldLabel label="服务器地址 (IP / 域名)">
              <Input
                value={form.server}
                onChange={(e) => set('server', e.target.value)}
                placeholder="jp.example.com"
                required
              />
            </FieldLabel>
          </div>
          <FieldLabel label="端口">
            <Input
              type="number"
              min={1}
              max={65535}
              value={form.port}
              onChange={(e) => set('port', Number(e.target.value))}
              required
            />
          </FieldLabel>
        </div>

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

        {/* Transport */}
        {(form.protocol === 'vless' || form.protocol === 'vmess' || form.protocol === 'trojan') && (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/60">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              传输层 (Transport)
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <FieldLabel label="传输协议">
                <Select
                  value={form.transportType}
                  onChange={(e) => set('transportType', e.target.value as TransportType)}
                >
                  <option value="tcp">TCP</option>
                  <option value="ws">WebSocket (ws)</option>
                  <option value="grpc">gRPC</option>
                  <option value="http">HTTP/2</option>
                  <option value="httpupgrade">HTTPUpgrade</option>
                  <option value="xhttp">XHTTP / SplitHTTP</option>
                </Select>
              </FieldLabel>
              {form.transportType === 'grpc' ? (
                <FieldLabel label="Service Name">
                  <Input
                    value={form.grpcServiceName}
                    onChange={(e) => set('grpcServiceName', e.target.value)}
                    placeholder="grpc"
                  />
                </FieldLabel>
              ) : form.transportType !== 'tcp' ? (
                <>
                  <FieldLabel label="Path">
                    <Input
                      value={form.transportPath}
                      onChange={(e) => set('transportPath', e.target.value)}
                      placeholder="/ws"
                    />
                  </FieldLabel>
                  <FieldLabel label="Host Header">
                    <Input
                      value={form.transportHost}
                      onChange={(e) => set('transportHost', e.target.value)}
                      placeholder="cdn.example.com"
                    />
                  </FieldLabel>
                </>
              ) : null}
              {form.transportType === 'xhttp' && (
                <FieldLabel label="XHTTP Mode">
                  <Select
                    value={form.xhttpMode}
                    onChange={(e) => set('xhttpMode', e.target.value as NodeFormState['xhttpMode'])}
                  >
                    <option value="auto">auto</option>
                    <option value="packet-up">packet-up</option>
                    <option value="stream-up">stream-up</option>
                    <option value="stream-one">stream-one</option>
                  </Select>
                </FieldLabel>
              )}
            </div>
          </div>
        )}

        {/* TLS & Reality */}
        {form.protocol !== 'wireguard' && form.protocol !== 'ss' && (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/60">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                TLS / Reality 安全设置
              </p>
              <Switch
                checked={form.tlsEnabled}
                onChange={(v) => set('tlsEnabled', v)}
                label="启用 TLS"
              />
            </div>
            {form.tlsEnabled && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <FieldLabel label="SNI (Server Name)">
                  <Input
                    value={form.serverName}
                    onChange={(e) => set('serverName', e.target.value)}
                    placeholder="example.com"
                  />
                </FieldLabel>
                <FieldLabel label="uTLS Fingerprint">
                  <Input
                    value={form.fingerprint}
                    onChange={(e) => set('fingerprint', e.target.value)}
                    placeholder="chrome"
                  />
                </FieldLabel>
                <FieldLabel label="ALPN (逗号分隔)">
                  <Input
                    value={form.alpnText}
                    onChange={(e) => set('alpnText', e.target.value)}
                    placeholder="h2,http/1.1"
                  />
                </FieldLabel>
                <FieldLabel label="Reality Public Key">
                  <Input
                    value={form.realityPublicKey}
                    onChange={(e) => set('realityPublicKey', e.target.value)}
                    placeholder="仅 Reality 填写"
                    className="font-mono text-xs"
                  />
                </FieldLabel>
                <FieldLabel label="Reality Short ID">
                  <Input
                    value={form.realityShortId}
                    onChange={(e) => set('realityShortId', e.target.value)}
                    placeholder="如 a1b2c3d4"
                    className="font-mono text-xs"
                  />
                </FieldLabel>
                <div className="flex items-end pb-1.5">
                  <Switch
                    checked={form.skipCertVerify}
                    onChange={(v) => set('skipCertVerify', v)}
                    label="跳过证书验证"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label="标签 (逗号分隔)">
            <Input
              value={form.tagsText}
              onChange={(e) => set('tagsText', e.target.value)}
              placeholder="家宽, 落地, IPv6"
            />
          </FieldLabel>
          <div className="flex items-end gap-5 pb-1.5">
            <Switch checked={form.udp} onChange={(v) => set('udp', v)} label="UDP 转发" />
            <Switch checked={form.enabled} onChange={(v) => set('enabled', v)} label="启用节点" />
          </div>
        </div>
      </form>

      <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
        <Button variant="outline" onClick={onClose}>
          取消
        </Button>
        <Button type="submit" form="manual-node-form" loading={saving}>
          {editing ? '保存节点' : '创建节点'}
        </Button>
      </div>
    </Modal>
  );
}
