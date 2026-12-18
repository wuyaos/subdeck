import type { TlsConfig, TransportConfig } from '@subdeck/shared';

export function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

export function asString(val: unknown): string | undefined {
  return typeof val === 'string' && val.length > 0 ? val : undefined;
}

export function asBool(val: unknown): boolean | undefined {
  return typeof val === 'boolean' ? val : undefined;
}

export function asPort(val: unknown): number | null {
  const n = typeof val === 'number' ? val : typeof val === 'string' ? Number(val) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > 65535) return null;
  return n;
}

export function parseMbps(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  if (typeof val === 'string') {
    const m = val.trim().match(/^(\d+(?:\.\d+)?)\s*(mbps|kbps|gbps)?$/i);
    if (!m) return undefined;
    const num = Number(m[1]);
    const unit = m[2]?.toLowerCase();
    if (unit === 'gbps') return num * 1000;
    if (unit === 'kbps') return Math.max(1, Math.round(num / 1000));
    return num;
  }
  return undefined;
}

export function parseStringArray(val: unknown): string[] | undefined {
  if (Array.isArray(val)) {
    const list = val.map((item) => String(item)).filter(Boolean);
    return list.length > 0 ? list : undefined;
  }
  if (typeof val === 'string' && val.trim()) {
    return val
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return undefined;
}

export function parseClashTransport(raw: Record<string, unknown>): TransportConfig | undefined {
  const network = asString(raw.network)?.toLowerCase();
  if (!network || network === 'tcp') return { type: 'tcp' };

  if (network === 'ws') {
    const opts = asRecord(raw['ws-opts']);
    const path = asString(opts?.path);
    const headersObj = asRecord(opts?.headers);
    const headers: Record<string, string> = {};
    if (headersObj) {
      for (const [k, v] of Object.entries(headersObj)) {
        if (typeof v === 'string') headers[k] = v;
      }
    }
    const maxEarlyData =
      typeof opts?.['max-early-data'] === 'number' ? opts['max-early-data'] : undefined;
    const earlyDataHeaderName = asString(opts?.['early-data-header-name']);
    return {
      type: 'ws',
      ...(path ? { path } : {}),
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
      ...(maxEarlyData !== undefined ? { maxEarlyData } : {}),
      ...(earlyDataHeaderName ? { earlyDataHeaderName } : {}),
    };
  }

  if (network === 'grpc') {
    const opts = asRecord(raw['grpc-opts']);
    const serviceName = asString(opts?.['grpc-service-name']) ?? '';
    return { type: 'grpc', serviceName };
  }

  if (network === 'h2' || network === 'http') {
    const opts = asRecord(raw['h2-opts']) ?? asRecord(raw['http-opts']);
    const host = parseStringArray(opts?.host);
    const path = asString(Array.isArray(opts?.path) ? opts?.path[0] : opts?.path);
    const method = asString(opts?.method);
    return {
      type: 'http',
      ...(host ? { host } : {}),
      ...(path ? { path } : {}),
      ...(method ? { method } : {}),
    };
  }

  if (network === 'httpupgrade') {
    const opts = asRecord(raw['httpupgrade-opts']) ?? asRecord(raw['ws-opts']);
    const path = asString(opts?.path);
    const host = asString(opts?.host);
    return {
      type: 'httpupgrade',
      ...(host ? { host } : {}),
      ...(path ? { path } : {}),
    };
  }

  if (network === 'xhttp' || network === 'splithttp') {
    const opts = asRecord(raw['xhttp-opts']) ?? asRecord(raw['splithttp-opts']);
    const path = asString(opts?.path);
    const host = asString(opts?.host);
    const rawMode = asString(opts?.mode);
    const mode =
      rawMode === 'auto' ||
      rawMode === 'packet-up' ||
      rawMode === 'stream-up' ||
      rawMode === 'stream-one'
        ? rawMode
        : undefined;
    const extra = asRecord(opts?.extra) ?? undefined;
    return {
      type: 'xhttp',
      ...(host ? { host } : {}),
      ...(path ? { path } : {}),
      ...(mode ? { mode } : {}),
      ...(extra ? { extra } : {}),
    };
  }

  return { type: 'tcp' };
}

export function parseClashTls(
  raw: Record<string, unknown>,
  defaultEnabled: boolean,
): TlsConfig | undefined {
  const enabled = asBool(raw.tls) ?? defaultEnabled;
  const serverName = asString(raw.servername) ?? asString(raw.sni);
  const alpn = parseStringArray(raw.alpn);
  const rawClientFp = asString(raw['client-fingerprint']);
  const rawFp = asString(raw.fingerprint);
  const UTLS_BROWSER_FP_RE = /^(chrome|firefox|safari|ios|android|edge|360|qq|random|randomized)$/i;
  const fingerprint = rawClientFp ?? (rawFp && UTLS_BROWSER_FP_RE.test(rawFp) ? rawFp : undefined);
  const certFingerprint = rawFp && !UTLS_BROWSER_FP_RE.test(rawFp) ? rawFp : undefined;
  const skipCertVerify = asBool(raw['skip-cert-verify']);
  const realityOpts = asRecord(raw['reality-opts']);
  const pbk = asString(realityOpts?.['public-key']);
  const sid = asString(realityOpts?.['short-id']);
  const reality = pbk ? { publicKey: pbk, ...(sid ? { shortId: sid } : {}) } : undefined;

  if (
    !enabled &&
    !serverName &&
    !alpn &&
    !fingerprint &&
    !certFingerprint &&
    skipCertVerify === undefined &&
    !reality
  ) {
    return undefined;
  }

  return {
    enabled: enabled || Boolean(reality),
    ...(serverName ? { serverName } : {}),
    ...(alpn ? { alpn } : {}),
    ...(fingerprint ? { fingerprint } : {}),
    ...(certFingerprint ? { certFingerprint } : {}),
    ...(skipCertVerify !== undefined ? { skipCertVerify } : {}),
    ...(reality ? { reality } : {}),
  };
}
