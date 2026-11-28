import { useState } from 'react';
import { Copy, ExternalLink, Zap, Check, Share2, Info } from 'lucide-react';
import { Badge, Button, Modal } from './ui/Primitives';
import { copyToClipboard } from '@/lib/format';
import { useToast } from './ui/Toast';
import { CLIENT_REGISTRY, launchClient, type SupportedClient } from '@/lib/client-launcher';

export function ClientLaunchModal({
  open,
  onClose,
  title,
  url,
  defaultClient = 'clash',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  url: string;
  defaultClient?: SupportedClient;
}) {
  const toast = useToast();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!open || !url) return null;

  const clashMeta = CLIENT_REGISTRY.find((c) => c.id === 'clash')!;
  const clashScheme = clashMeta.buildSchemeUrl(url, title);

  const handleLaunch = (schemeUrl: string, clientName: string) => {
    launchClient(schemeUrl);
    toast.success(`正在唤起 ${clientName}`, '若未自动弹出，请确认系统已安装该客户端软件');
  };

  const handleCopyScheme = async (id: string, schemeUrl: string, clientName: string) => {
    const ok = await copyToClipboard(schemeUrl);
    if (ok) {
      setCopiedId(id);
      toast.success(`已复制 ${clientName} 调起链接`);
      setTimeout(() => setCopiedId(null), 2000);
    }
  };

  const handleCopyRawUrl = async () => {
    const ok = await copyToClipboard(url);
    if (ok) toast.success('已复制原始订阅链接');
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`一键调起客户端 | ${title}`}
      subtitle="直接唤起本地已安装的 Clash、小火箭、Sing-box 等代理客户端"
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        {/* Quick Clash Launch Card */}
        <div className="relative overflow-hidden rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50/90 via-white to-indigo-50/50 p-4 shadow-xs dark:border-indigo-900/60 dark:from-indigo-950/40 dark:via-slate-900 dark:to-indigo-950/20">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-indigo-950 dark:text-indigo-100">
                  {clashMeta.name}
                </span>
                <Badge tone="indigo">{clashMeta.badge ?? '推荐'}</Badge>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {clashMeta.description}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                className="gap-1.5 shadow-sm"
                onClick={() => handleLaunch(clashScheme, clashMeta.name)}
              >
                <Zap className="h-4 w-4 fill-current" />
                立即调起 Clash
              </Button>
              <Button
                variant="outline"
                size="sm"
                title="复制 Clash 调起协议"
                onClick={() => handleCopyScheme('clash-top', clashScheme, clashMeta.name)}
              >
                {copiedId === 'clash-top' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                复制 Scheme
              </Button>
            </div>
          </div>
        </div>

        {/* Other Clients List */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            全部支持客户端 (点击直接唤起或复制 Scheme 协议)
          </p>
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/50">
            {CLIENT_REGISTRY.map((client) => {
              const schemeUrl = client.buildSchemeUrl(url, title);
              const isCopied = copiedId === client.id;
              return (
                <div
                  key={client.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-3 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {client.name}
                      </span>
                      {client.badge && (
                        <Badge tone={client.id === 'clash' ? 'indigo' : 'neutral'}>
                          {client.badge}
                        </Badge>
                      )}
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">
                        {client.platform}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {client.description}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      size="xs"
                      variant="primary"
                      className="gap-1 px-2.5"
                      onClick={() => handleLaunch(schemeUrl, client.name)}
                    >
                      <ExternalLink className="h-3 w-3" /> 立即调起
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      className="px-2"
                      title="复制 Scheme 协议链接"
                      onClick={() => handleCopyScheme(client.id, schemeUrl, client.name)}
                    >
                      {isCopied ? (
                        <Check className="h-3 w-3 text-emerald-500" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      Scheme
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Raw URL Preview Box */}
        <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              原始订阅直链 (可在客户端中手动粘贴)
            </span>
            <Button size="xs" variant="ghost" className="h-6 px-2 text-xs" onClick={handleCopyRawUrl}>
              <Copy className="mr-1 h-3 w-3" /> 复制原始链接
            </Button>
          </div>
          <p className="break-all font-mono text-[11px] text-slate-700 dark:text-slate-300">
            {url}
          </p>
        </div>

        {/* Tip Notice */}
        <div className="flex items-start gap-2 rounded-lg bg-slate-100/70 p-2.5 text-xs text-slate-500 dark:bg-slate-800/40 dark:text-slate-400">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
          <span>
            提示: 点击“立即调起”后，浏览器会弹出打开本地应用的提示框。若本地未安装对应客户端，可直接复制上方原始订阅链接手动添加。
          </span>
        </div>
      </div>
    </Modal>
  );
}
