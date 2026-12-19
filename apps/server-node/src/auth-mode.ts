const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

export interface ResolvedBindConfig {
  hostname: string;
  testNoAuth: boolean;
}

/**
 * 解析 Node 服务监听地址与免密测试模式开关。
 *
 * 安全护栏：
 * - `TEST_NO_AUTH=true` 仅允许用于本地环回测试；
 * - 未显式指定 `HOST` 时自动收窄到 `127.0.0.1`（绝不监听 `0.0.0.0`）；
 * - 若显式指定了非环回 `HOST`（如 `0.0.0.0` 或局域网 IP），直接拒绝启动。
 */
export function resolveBindConfig(env: Record<string, string | undefined>): ResolvedBindConfig {
  const testNoAuth = env.TEST_NO_AUTH === 'true';
  const rawHost = env.HOST?.trim();

  if (testNoAuth) {
    const hostname = rawHost || '127.0.0.1';
    if (!LOOPBACK_HOSTS.has(hostname.toLowerCase())) {
      throw new Error(
        `[subdeck] Refusing to start with TEST_NO_AUTH=true on non-loopback HOST="${hostname}". Only 127.0.0.1, localhost, or ::1 are permitted.`,
      );
    }
    return { hostname, testNoAuth: true };
  }

  return {
    hostname: rawHost || '0.0.0.0',
    testNoAuth: false,
  };
}
