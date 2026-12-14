/**
 * 跨运行时结构化日志（Node 容器 / Cloudflare Workers / 浏览器沙盒通用，零 `node:*` 依赖）。
 *
 * 输出形如：`2025-01-01T00:00:00.000Z INFO [probe:pass1] mihomo started {"pid":123,"batch":1}`
 * 默认写入 `console`，宿主可通过 `setLoggerSink` 重定向到 Docker 日志驱动或 Workers 的 observability。
 */

export type LoggerLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';
export type LoggerEntryLevel = Exclude<LoggerLevel, 'silent'>;

export interface LoggerEntry {
  /** ISO 8601 时间戳。 */
  ts: string;
  level: LoggerEntryLevel;
  scope: string;
  message: string;
  context?: Record<string, unknown>;
}

export type LoggerSink = (entry: LoggerEntry) => void;

export interface Logger {
  debug(message: string, context?: Record<string, unknown>): void;
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
  /** 派生子作用域日志，例如 `createLogger('probe').child('pass1')` → `[probe:pass1]`。 */
  child(subScope: string): Logger;
}

const LEVEL_ORDER: Record<LoggerLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 99,
};

let currentLevel: LoggerLevel = 'info';
let currentSink: LoggerSink = consoleSink;

function hasConsole(): boolean {
  return typeof console !== 'undefined';
}

function consoleSink(entry: LoggerEntry): void {
  if (!hasConsole()) return;
  const line = formatLoggerEntry(entry);
  switch (entry.level) {
    case 'debug':
      console.debug(line);
      break;
    case 'info':
      console.info(line);
      break;
    case 'warn':
      console.warn(line);
      break;
    case 'error':
      console.error(line);
      break;
  }
}

function safeStringify(value: unknown): string {
  const seen = new WeakSet<object>();
  try {
    return JSON.stringify(value, (_key, inner: unknown) => {
      if (inner instanceof Error) {
        return { name: inner.name, message: inner.message, stack: inner.stack };
      }
      if (typeof inner === 'object' && inner !== null) {
        if (seen.has(inner)) return '[Circular]';
        seen.add(inner);
      }
      return inner;
    });
  } catch {
    return String(value);
  }
}

export function formatLoggerEntry(entry: LoggerEntry): string {
  const base = `${entry.ts} ${entry.level.toUpperCase()} [${entry.scope}] ${entry.message}`;
  if (!entry.context) return base;
  const serialized = safeStringify(entry.context);
  return serialized && serialized !== '{}' ? `${base} ${serialized}` : base;
}

export function setLoggerLevel(level: LoggerLevel): void {
  currentLevel = level;
}

export function getLoggerLevel(): LoggerLevel {
  return currentLevel;
}

/** 传入 `null` 恢复默认 console sink。 */
export function setLoggerSink(sink: LoggerSink | null): void {
  currentSink = sink ?? consoleSink;
}

export function createLogger(scope: string): Logger {
  const emit = (level: LoggerEntryLevel, message: string, context?: Record<string, unknown>) => {
    if (LEVEL_ORDER[level] < LEVEL_ORDER[currentLevel]) return;
    currentSink({ ts: new Date().toISOString(), level, scope, message, context });
  };
  return {
    debug: (message, context) => emit('debug', message, context),
    info: (message, context) => emit('info', message, context),
    warn: (message, context) => emit('warn', message, context),
    error: (message, context) => emit('error', message, context),
    child: (subScope) => createLogger(`${scope}:${subScope}`),
  };
}

/** 测试与性能排查用：测量异步函数耗时并以 `durationMs` 记录。 */
export async function withTimedLog<T>(
  logger: Logger,
  message: string,
  fn: () => Promise<T>,
  context: Record<string, unknown> = {},
): Promise<T> {
  const startedAt = Date.now();
  try {
    const result = await fn();
    logger.info(`${message} done`, { ...context, durationMs: Date.now() - startedAt });
    return result;
  } catch (err) {
    logger.error(`${message} failed`, {
      ...context,
      durationMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}
