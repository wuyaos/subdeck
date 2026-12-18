import type { AlertEvent, TestWebhookResponse } from '../../types';
import { assertSafeOutboundUrl, safeFetch } from '../../utils/outbound-url';

/** 告警通道识别结果；`none` 表示未配置或无法识别协议。 */
export type AlertProvider = 'telegram' | 'bark' | 'generic' | 'none';

const HTTP_TIMEOUT_MS = 10_000;

/**
 * 按 Webhook URL 自适应识别通道：
 * - Telegram：`api.telegram.org` 的 `/sendMessage` 端点；
 * - Bark：host 含 `day.app`（官方与自建默认域名约定）；
 * - 其余合法 URL 一律按通用 Webhook（POST JSON）处理。
 */
export function resolveAlertProvider(url: string | null | undefined): AlertProvider {
  if (!url) return 'none';
  let host: string;
  let pathname: string;
  try {
    const parsed = new URL(url);
    host = parsed.host.toLowerCase();
    pathname = parsed.pathname.toLowerCase();
  } catch {
    return 'none';
  }
  if (
    host === 'api.telegram.org' ||
    (host.endsWith('.telegram.org') && pathname.includes('/sendmessage'))
  ) {
    return 'telegram';
  }
  if (host.includes('day.app')) return 'bark';
  return 'generic';
}

/** 通知正文：`标题\n正文`，通道内再按各自格式包装。 */
export function buildAlertText(event: AlertEvent): string {
  return `${event.title}\n${event.message}`;
}

function is2xx(status: number): boolean {
  return status >= 200 && status < 300;
}

/**
 * 将一条告警发送到指定 URL（通道自适应）。永不 reject —— 网络/协议失败
 * 一律以 `{ ok: false, error }` 返回，由调用方决定是否更新冷却状态。
 * SSRF 防护：发请求前用 `assertSafeOutboundUrl(url, opts)` 校验（`safeFetch`
 * 内部同样逐跳校验重定向目标），违规同样
 * 以 `{ ok: false, provider, error }` 返回，且绝不发起 fetch。
 */
export async function sendAlertToProvider(
  fetchFn: typeof fetch,
  url: string,
  event: AlertEvent,
  opts?: { allowPrivate?: boolean },
): Promise<TestWebhookResponse> {
  const provider = resolveAlertProvider(url);
  if (provider === 'none') {
    return { ok: false, provider, error: '未配置或无法识别的 Webhook URL' };
  }

  try {
    assertSafeOutboundUrl(url, opts);
    let response: Response;
    if (provider === 'telegram') {
      const target = new URL(url);
      const chatId = target.searchParams.get('chat_id');
      if (!chatId) {
        return { ok: false, provider, error: 'Telegram sendMessage URL 缺少 chat_id 查询参数' };
      }
      response = await safeFetch(
        fetchFn,
        target.toString(),
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text: buildAlertText(event) }),
          signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
        },
        { allowPrivate: opts?.allowPrivate },
      );
    } else if (provider === 'bark') {
      const base = url.replace(/\/+$/, '');
      response = await safeFetch(
        fetchFn,
        `${base}/${encodeURIComponent(event.title)}/${encodeURIComponent(event.message)}`,
        { method: 'POST', signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) },
        { allowPrivate: opts?.allowPrivate },
      );
    } else {
      response = await safeFetch(
        fetchFn,
        url,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(event),
          signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
        },
        { allowPrivate: opts?.allowPrivate },
      );
    }

    if (is2xx(response.status)) {
      return { ok: true, provider, status: response.status };
    }
    return { ok: false, provider, status: response.status, error: `HTTP ${response.status}` };
  } catch (err) {
    return { ok: false, provider, error: err instanceof Error ? err.message : String(err) };
  }
}
