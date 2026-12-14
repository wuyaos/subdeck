import type { DnsConfig, TemplateIRv1 } from '@subdeck/shared';
import { Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  ChipInput,
  FieldLabel,
  Input,
  Select,
  Switch,
} from '@/components/ui/Primitives';

const DNS_PRESETS: Array<{
  id: DnsConfig['preset'];
  title: string;
  desc: string;
  badge: string;
  patch: Partial<DnsConfig>;
}> = [
  {
    id: 'anti-leak-fakeip',
    title: '防泄漏 Fake-IP (推荐)',
    desc: '国内域名走阿里/腾讯 DoH，海外 DoH 强制走代理组，配合 fake-ip-filter 杜绝 DNS 泄漏',
    badge: '默认推荐',
    patch: {
      enabled: true,
      preset: 'anti-leak-fakeip',
      mode: 'fake-ip',
      respectRules: true,
      windowsNcsiBypass: true,
    },
  },
  {
    id: 'anti-leak-redir',
    title: '兼容 Redir-Host 防泄漏',
    desc: '返回真实 IP 给本机/旁路由设备，适合软路由兼容某些不适应 Fake-IP 的设备',
    badge: '旁路由兼容',
    patch: {
      enabled: true,
      preset: 'anti-leak-redir',
      mode: 'redir-host',
      respectRules: true,
    },
  },
  {
    id: 'compatible-domestic',
    title: '国内兼容模式',
    desc: '关闭海外 DoH 强制代理，减少对低配路由器 CPU 的负担',
    badge: '轻量',
    patch: {
      enabled: true,
      preset: 'compatible-domestic',
      mode: 'fake-ip',
      respectRules: false,
    },
  },
  {
    id: 'custom',
    title: '完全自定义',
    desc: '手动调整全部 DNS 服务器、Fake-IP 段与 Hosts 映射',
    badge: '专家',
    patch: {
      preset: 'custom',
    },
  },
];

export function DnsTab({
  ir,
  readOnly,
  onChange,
}: {
  ir: TemplateIRv1;
  readOnly: boolean;
  onChange: (next: TemplateIRv1) => void;
}) {
  const dns = ir.dns;
  const [newHostDomain, setNewHostDomain] = useState('');
  const [newHostIp, setNewHostIp] = useState('');

  const updateDns = (patch: Partial<DnsConfig>) => {
    if (readOnly) return;
    onChange({ ...ir, dns: { ...ir.dns, ...patch } });
  };

  return (
    <div className="space-y-5">
      {/* Preset Cards */}
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                DNS 防泄漏预设模式
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                同时自动编译为 Mihomo Anti-Leak DNS 与 Sing-box 1.12+ Typed DNS
              </p>
            </div>
          </div>
          <Switch
            disabled={readOnly}
            checked={dns.enabled}
            onChange={(v) => updateDns({ enabled: v })}
            label="启用托管 DNS"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {DNS_PRESETS.map((preset) => {
            const active = dns.preset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={readOnly}
                onClick={() => updateDns(preset.patch)}
                className={`flex cursor-pointer flex-col justify-between rounded-xl border p-3.5 text-left transition-all ${
                  active
                    ? 'border-indigo-500 bg-indigo-50/50 ring-2 ring-indigo-500/10 dark:border-indigo-500 dark:bg-indigo-950/40 dark:ring-indigo-500/20'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {preset.title}
                    </span>
                    <Badge tone={active ? 'indigo' : 'neutral'}>{preset.badge}</Badge>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                    {preset.desc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Core Switches */}
      <Card className="space-y-4 p-5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          防泄漏与兼容开关
        </h3>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <FieldLabel label="DNS 增强模式">
            <Select
              disabled={readOnly}
              value={dns.mode}
              onChange={(e) =>
                updateDns({ mode: e.target.value as 'fake-ip' | 'redir-host', preset: 'custom' })
              }
            >
              <option value="fake-ip">Fake-IP (防泄漏最佳)</option>
              <option value="redir-host">Redir-Host (传统真实 IP)</option>
            </Select>
          </FieldLabel>

          <FieldLabel
            label="海外 DoH 代理策略组 (respectRules)"
            hint="Sing-box detour 与 Mihomo respect-rules"
          >
            <Select
              disabled={readOnly || !dns.respectRules}
              value={dns.dnsProxyGroupId ?? ''}
              onChange={(e) => updateDns({ dnsProxyGroupId: e.target.value || null })}
            >
              <option value="">自动选择主代理组</option>
              {ir.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
          </FieldLabel>

          <div className="flex flex-col justify-end gap-2 pb-1">
            <Switch
              disabled={readOnly}
              checked={dns.respectRules}
              onChange={(v) => updateDns({ respectRules: v, preset: 'custom' })}
              label="海外 DoH 强制经由代理 (respectRules)"
            />
            <Switch
              disabled={readOnly}
              checked={dns.ipv6}
              onChange={(v) => updateDns({ ipv6: v })}
              label="启用 IPv6 DNS 解析"
            />
            <Switch
              disabled={readOnly}
              checked={dns.windowsNcsiBypass}
              onChange={(v) => updateDns({ windowsNcsiBypass: v })}
              label="绕过 Windows NCSI 联网检测 (msftconnecttest)"
            />
          </div>
        </div>

        <FieldLabel label="额外 Fake-IP 绕过域名 (fake-ip-filter)" hint="回车添加域名或通配符">
          <ChipInput
            disabled={readOnly}
            values={dns.extraFakeIpBypass}
            placeholder="如 +.stun.l.google.com, +.xboxlive.com..."
            onChange={(next) => updateDns({ extraFakeIpBypass: next })}
          />
        </FieldLabel>
      </Card>

      {/* DNS Server Lists */}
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

      {/* Custom Hosts */}
      <Card className="space-y-3 p-5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          自定义 Hosts 静态映射
        </h3>
        {!readOnly && (
          <div className="flex flex-wrap gap-2">
            <Input
              value={newHostDomain}
              onChange={(e) => setNewHostDomain(e.target.value)}
              placeholder="域名，如 nas.local"
              className="w-56 font-mono text-xs"
            />
            <Input
              value={newHostIp}
              onChange={(e) => setNewHostIp(e.target.value)}
              placeholder="IP，如 192.168.1.10"
              className="w-56 font-mono text-xs"
            />
            <Button
              size="sm"
              variant="outline"
              disabled={!newHostDomain.trim() || !newHostIp.trim()}
              onClick={() => {
                updateDns({
                  hosts: { ...dns.hosts, [newHostDomain.trim()]: newHostIp.trim() },
                });
                setNewHostDomain('');
                setNewHostIp('');
              }}
            >
              <Plus className="h-3.5 w-3.5" /> 添加 Host
            </Button>
          </div>
        )}

        {Object.keys(dns.hosts).length === 0 ? (
          <p className="text-xs text-slate-400">暂无自定义 Hosts</p>
        ) : (
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
            {Object.entries(dns.hosts).map(([domain, target]) => (
              <div key={domain} className="flex items-center justify-between px-3.5 py-2 text-xs">
                <div className="font-mono">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{domain}</span>
                  <span className="mx-2 text-slate-400">→</span>
                  <span className="text-slate-600 dark:text-slate-400">
                    {Array.isArray(target) ? target.join(', ') : target}
                  </span>
                </div>
                {!readOnly && (
                  <Button
                    size="xs"
                    variant="outline"
                    className="text-rose-600 hover:border-rose-300 hover:text-rose-700 dark:text-rose-400"
                    onClick={() => {
                      const nextHosts = { ...dns.hosts };
                      delete nextHosts[domain];
                      updateDns({ hosts: nextHosts });
                    }}
                  >
                    <Trash2 className="h-3 w-3 text-rose-500" /> 删除
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
