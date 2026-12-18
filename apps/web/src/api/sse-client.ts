import { type ProbeStreamEvent, ProbeStreamEventSchema } from '@subdeck/shared';

/**
 * 一帧 SSE 消息（以空行 `\n\n` 分隔）。
 *
 * 后端（Hono `streamSSE`）把帧类型写在 `event:` 行；`data:` 内是否带 `type`
 * 取决于发射方：进度帧由 `JSON.stringify(ev)` 携带 `type`，而 `start` / `done` /
 * `error` 帧的 `data` 不含 `type`。因此消费方必须用 `data.type ?? event` 判型。
 */
export interface SseFrame {
  /** `event:` 字段的值；服务端未发送时为 `undefined`。 */
  event?: string;
  /** `data:` 字段原文（已去除前缀与首尾空白）。 */
  raw: string;
  /** `raw` 经 `JSON.parse` 得到的值；解析失败为 `undefined`。 */
  data: unknown;
}

export interface SseStreamOptions {
  method?: 'GET' | 'POST';
  /** 请求体；非 `FormData` 时自动 `JSON.stringify` 并设置 `application/json`。 */
  body?: unknown;
  headers?: Record<string, string>;
  /** 默认 `include`，与 `api/client.ts` 的 cookie 会话保持一致。 */
  credentials?: RequestCredentials;
  /** 中止后 `fetch` / `reader.read()` 抛出 `AbortError`，由调用方决定是否吞掉。 */
  signal?: AbortSignal;
}

/**
 * 基于 `fetch` + `ReadableStream` 的 POST SSE 读取器。
 *
 * 非 2xx 或无响应体时抛出 `Error(bodyText || 'HTTP <status>')`，与既有
 * `NodeQualityExplorer` 内联实现一致；帧内 JSON 解析失败静默跳过。
 */
export async function streamSse(
  path: string,
  opts: SseStreamOptions,
  onFrame: (frame: SseFrame) => void,
): Promise<void> {
  const headers = new Headers(opts.headers);
  let body: BodyInit | undefined;
  if (opts.body !== undefined) {
    if (opts.body instanceof FormData) {
      body = opts.body;
    } else {
      body = JSON.stringify(opts.body);
      if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    }
  }

  const resp = await fetch(path, {
    method: opts.method ?? 'POST',
    headers,
    body,
    credentials: opts.credentials ?? 'include',
    signal: opts.signal,
  });
  if (!resp.ok || !resp.body) {
    const errText = await resp.text().catch(() => '');
    throw new Error(errText || `HTTP ${resp.status}`);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        buf += decoder.decode();
        if (buf.trim()) {
          const frame = parseSseChunk(buf);
          if (frame) onFrame(frame);
        }
        break;
      }
      buf += decoder.decode(value, { stream: true });
      const chunks = buf.split(/\r?\n\r?\n/);
      buf = chunks.pop() ?? '';
      for (const chunk of chunks) {
        const frame = parseSseChunk(chunk);
        if (frame) onFrame(frame);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

function parseSseChunk(chunk: string): SseFrame | null {
  const lines = chunk.split(/\r?\n/);
  let event: string | undefined;
  const dataLines: string[] = [];
  for (const line of lines) {
    if (line.startsWith('event:')) {
      event = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart());
    }
  }
  if (dataLines.length === 0) return null;
  const raw = dataLines.join('\n').trim();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    data = undefined;
  }
  return { event, raw, data };
}

const PROBE_STREAM_EVENT_TYPES = new Set<ProbeStreamEvent['type']>([
  'start',
  'liveness',
  'progress',
  'done',
  'error',
]);

/**
 * 把一帧解析为强类型 `ProbeStreamEvent`；`data` 不符合 `ProbeStreamEventSchema`
 * 或不是 JSON 时返回 `null`（调用方按「畸形帧」跳过）。
 *
 * 帧类型取值 `data.type ?? event`：修复既有实现只读 `data:` 导致服务端
 * `error` / `done` 帧永远无法判型的问题。
 */
export function parseProbeStreamEvent(frame: SseFrame): ProbeStreamEvent | null {
  const parsed = ProbeStreamEventSchema.safeParse(frame.data);
  if (!parsed.success) return null;
  if (parsed.data.type !== undefined) return parsed.data;
  const event = frame.event;
  if (event !== undefined && PROBE_STREAM_EVENT_TYPES.has(event as ProbeStreamEvent['type'])) {
    return { ...parsed.data, type: event as ProbeStreamEvent['type'] };
  }
  return parsed.data;
}
