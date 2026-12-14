import { Copy, Download, Zap } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { getClientSchemeUrl, launchClient } from '@/lib/client-launcher';
import { copyToClipboard } from '@/lib/format';
import { Button, Modal } from './ui/Primitives';
import { useToast } from './ui/Toast';

export function QrModal({
  open,
  onClose,
  title,
  url,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  url: string;
}) {
  const toast = useToast();
  const [dataUrl, setDataUrl] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !url) return;
    let cancelled = false;
    QRCode.toDataURL(url, {
      width: 320,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((res) => {
        if (!cancelled) {
          setDataUrl(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '生成二维码失败');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, url]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`订阅二维码 | ${title}`}
      subtitle="使用手机端代理客户端扫码导入"
      maxWidth="max-w-sm"
    >
      <div className="flex flex-col items-center gap-4">
        {error ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </div>
        ) : dataUrl ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs dark:border-slate-700">
            <img src={dataUrl} alt={title} className="h-56 w-56 rounded-lg" />
          </div>
        ) : (
          <div className="flex h-56 w-56 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-xs text-slate-400 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-500">
            正在生成二维码...
          </div>
        )}

        <div className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-700 dark:bg-slate-950/60">
          <p className="break-all font-mono text-[11px] text-slate-600 dark:text-slate-300">
            {url}
          </p>
        </div>

        <div className="flex w-full flex-col gap-2">
          <Button
            variant="primary"
            className="w-full gap-1.5 shadow-xs"
            onClick={() => {
              const clashScheme = getClientSchemeUrl('clash', url, title);
              launchClient(clashScheme);
              toast.success('正在唤起 Clash 客户端', '若未自动唤醒，请确认本地已安装客户端');
            }}
          >
            <Zap className="h-3.5 w-3.5 fill-current" />
            立即调起 Clash
          </Button>
          <div className="flex w-full gap-2">
            <Button
              variant="outline"
              className="flex-1"
              onClick={async () => {
                const ok = await copyToClipboard(url);
                if (ok) toast.success('订阅链接已复制');
              }}
            >
              <Copy className="h-3.5 w-3.5" />
              复制链接
            </Button>
            {dataUrl && (
              <a
                href={dataUrl}
                download={`${title.replace(/[^a-zA-Z0-9_-]/g, '_')}-qr.png`}
                className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                保存图片
              </a>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
