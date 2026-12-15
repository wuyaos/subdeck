import type { TransportConfig } from '@subdeck/shared';
import { FieldLabel, Input, Select, Switch } from '@/components/ui/Primitives';
import type { NodeFormState } from './ProtocolFieldsForm';

type TransportType = TransportConfig['type'];

interface TlsTransportFieldsProps {
  form: NodeFormState;
  set: <K extends keyof NodeFormState>(key: K, val: NodeFormState[K]) => void;
}

export function TlsTransportFields({ form, set }: TlsTransportFieldsProps) {
  return (
    <>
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
    </>
  );
}
