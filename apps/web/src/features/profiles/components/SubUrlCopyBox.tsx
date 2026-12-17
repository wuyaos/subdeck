import type { ProfileDetailDto, TargetFormat } from '@subdeck/shared';
import { Copy, ExternalLink, QrCode, RefreshCw, Zap } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { Button } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { getClientSchemeUrl, launchClient, type SupportedClient } from '@/lib/client-launcher';
import { copyToClipboard, TARGET_FORMAT_META } from '@/lib/format';

export const TARGET_FORMATS: TargetFormat[] = [
  'mihomo',
  'mihomo-js',
  'singbox',
  'surge',
  'loon',
  'shadowrocket-conf',
  'shadowrocket',
  'quanx',
  'base64',
];

const TARGET_TO_CLIENT: Record<TargetFormat, SupportedClient> = {
  mihomo: 'clash',
  'mihomo-js': 'clash',
  singbox: 'singbox',
  surge: 'surge',
  loon: 'loon',
  shadowrocket: 'shadowrocket',
  'shadowrocket-conf': 'shadowrocket',
  quanx: 'quanx',
  base64: 'shadowrocket',
};

/** 订阅链接 Modal 的内容区（通用链接 + 各客户端直链 + Token 轮换），JSX 与复制/调起逻辑自 ProfilesPage 原样抽离。 */
export function SubUrlCopyBox({
  linksModalProfile,
  getUrlForTarget,
  setQrState,
  setLaunchState,
  rotateLoading,
  onRotate,
}: {
  linksModalProfile: ProfileDetailDto;
  getUrlForTarget: (detail: ProfileDetailDto, target: 'auto' | TargetFormat) => string;
  setQrState: Dispatch<SetStateAction<{ open: boolean; title: string; url: string }>>;
  setLaunchState: Dispatch<SetStateAction<{ open: boolean; title: string; url: string } | null>>;
  rotateLoading: boolean;
  onRotate: () => void;
}) {
  const toast = useToast();
  return (
    <div className="space-y-4">
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        链接不带 platform 参数时按此处默认值下发
      </p>
      {/* Auto UA link */}
      <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/40">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-indigo-900 dark:text-indigo-200">
            通用智能链接 (根据客户端 User-Agent 自动匹配格式)
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="xs"
              variant="primary"
              className="gap-1 shadow-xs"
              onClick={() => {
                const url = getUrlForTarget(linksModalProfile, 'auto');
                setLaunchState({ open: true, title: linksModalProfile.name, url });
              }}
              title="调起本地 Clash / 小火箭等客户端"
            >
              <Zap className="h-3 w-3 fill-current" /> 调起客户端
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={async () => {
                const url = getUrlForTarget(linksModalProfile, 'auto');
                if (await copyToClipboard(url)) toast.success('已复制通用链接');
              }}
            >
              <Copy className="h-3 w-3" /> 复制
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() =>
                setQrState({
                  open: true,
                  title: `${linksModalProfile.name} (自动识别)`,
                  url: getUrlForTarget(linksModalProfile, 'auto'),
                })
              }
            >
              <QrCode className="h-3 w-3" /> 二维码
            </Button>
          </div>
        </div>
        <p className="mt-2 break-all font-mono text-xs text-indigo-950 dark:text-indigo-100">
          {getUrlForTarget(linksModalProfile, 'auto')}
        </p>
      </div>

      {/* Client-specific links */}
      <div className="space-y-2">
        <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
          指定客户端专用链接
        </p>
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
          {TARGET_FORMATS.map((fmt) => {
            const url = getUrlForTarget(linksModalProfile, fmt);
            const meta = TARGET_FORMAT_META[fmt];
            return (
              <div key={fmt} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {meta.label}
                    </span>
                    <span className="text-[11px] text-slate-400">{meta.capability}</span>
                  </div>
                  <p className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {url}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    size="xs"
                    variant="outline"
                    className="gap-1 text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/50"
                    onClick={() => {
                      const clientKey = TARGET_TO_CLIENT[fmt];
                      const schemeUrl = getClientSchemeUrl(clientKey, url, linksModalProfile.name);
                      launchClient(schemeUrl);
                      toast.success(
                        `正在唤起 ${meta.shortLabel}`,
                        '若未自动唤醒，请确认本地已安装对应客户端',
                      );
                    }}
                    title={`直接调起 ${meta.shortLabel} 客户端`}
                  >
                    <ExternalLink className="h-3 w-3" /> 调起
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={async () => {
                      if (await copyToClipboard(url))
                        toast.success(`已复制 ${meta.shortLabel} 链接`);
                    }}
                    title="复制订阅链接"
                  >
                    <Copy className="h-3 w-3" />
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      setQrState({
                        open: true,
                        title: `${linksModalProfile.name} (${meta.shortLabel})`,
                        url,
                      })
                    }
                    title="显示二维码"
                  >
                    <QrCode className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Rotate Token */}
      <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50/50 px-4 py-3 dark:border-rose-900/60 dark:bg-rose-950/40">
        <div>
          <p className="text-xs font-semibold text-rose-900 dark:text-rose-200">重置订阅 Token</p>
          <p className="text-[11px] text-rose-700 dark:text-rose-300">
            若订阅链接泄露，重置后旧链接将立即返回 404
          </p>
        </div>
        <Button size="xs" variant="danger" loading={rotateLoading} onClick={onRotate}>
          <RefreshCw className="h-3 w-3" /> 轮换 Token
        </Button>
      </div>
    </div>
  );
}
