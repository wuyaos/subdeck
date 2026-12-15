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
import {
  buildInitialState,
  type NodeFormState,
  ProtocolFieldsForm,
} from './components/ProtocolFieldsForm';
import { TlsTransportFields } from './components/TlsTransportFields';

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

        <ProtocolFieldsForm form={form} set={set} />

        <TlsTransportFields form={form} set={set} />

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
