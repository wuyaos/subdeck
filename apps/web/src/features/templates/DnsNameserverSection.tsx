import type { DnsConfig } from '@subdeck/shared';
import { Card, ChipInput, FieldLabel, Input } from '@/components/ui/Primitives';

export function DnsNameserverSection({
  dns,
  readOnly,
  updateDns,
}: {
  dns: DnsConfig;
  readOnly: boolean;
  updateDns: (patch: Partial<DnsConfig>) => void;
}) {
  return (
    <Card className="space-y-4 p-5">
      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
        上游 DNS 服务器组
      </h3>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <FieldLabel label="Bootstrap DNS (引导 IP，用于解析 DoH 域名)">
          <ChipInput
            disabled={readOnly}
            values={dns.bootstrapDns}
            onChange={(next) => updateDns({ bootstrapDns: next, preset: 'custom' })}
          />
        </FieldLabel>
        <FieldLabel label="国内直连 DNS (Domestic)">
          <ChipInput
            disabled={readOnly}
            values={dns.domesticDns}
            onChange={(next) => updateDns({ domesticDns: next, preset: 'custom' })}
          />
        </FieldLabel>
        <FieldLabel label="节点域名解析 DNS (Proxy Server Nameserver)">
          <ChipInput
            disabled={readOnly}
            values={dns.proxyServerDns}
            onChange={(next) => updateDns({ proxyServerDns: next, preset: 'custom' })}
          />
        </FieldLabel>
        <FieldLabel label="海外防泄漏 DNS (Overseas / Fallback)">
          <ChipInput
            disabled={readOnly}
            values={dns.overseasDns}
            onChange={(next) => updateDns({ overseasDns: next, preset: 'custom' })}
          />
        </FieldLabel>
      </div>

      <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 dark:border-slate-800 sm:grid-cols-2">
        <FieldLabel label="Fake-IP IPv4 网段">
          <Input
            disabled={readOnly}
            value={dns.fakeIpRangeV4}
            onChange={(e) => updateDns({ fakeIpRangeV4: e.target.value })}
            className="font-mono text-xs"
          />
        </FieldLabel>
        <FieldLabel label="Fake-IP IPv6 网段">
          <Input
            disabled={readOnly}
            value={dns.fakeIpRangeV6}
            onChange={(e) => updateDns({ fakeIpRangeV6: e.target.value })}
            className="font-mono text-xs"
          />
        </FieldLabel>
      </div>
    </Card>
  );
}
