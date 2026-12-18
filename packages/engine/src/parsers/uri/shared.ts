import type { TlsConfig, TransportConfig } from '@subdeck/shared';

export function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

export function safeDecodeStrict(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function getParamCI(params: URLSearchParams, ...names: string[]): string | undefined {
  for (const name of names) {
    const direct = params.get(name);
    if (direct !== null) return direct;
  }
  const wanted = new Set(names.map((n) => n.toLowerCase()));
  let matched: string | undefined;
  params.forEach((val, key) => {
    if (matched === undefined && wanted.has(key.toLowerCase())) {
      matched = val;
    }
  });
  return matched;
}

export function parseBoolParam(val: string | undefined): boolean | undefined {
  if (val === undefined) return undefined;
  const lower = val.trim().toLowerCase();
  if (lower === '1' || lower === 'true' || lower === 'yes') return true;
  if (lower === '0' || lower === 'false' || lower === 'no') return false;
  return undefined;
}

export function parseBandwidthMbps(val: string | undefined): number | undefined {
  if (!val) return undefined;
  const match = val.trim().match(/^(\d+(?:\.\d+)?)\s*(mbps|kbps|gbps)?$/i);
  if (!match) return undefined;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  const unit = match[2]?.toLowerCase();
  if (unit === 'gbps') return num * 1000;
  if (unit === 'kbps') return Math.max(1, Math.round(num / 1000));
  return num;
}

export function parseHostPort(authorityRest: string): { server: string; port: number } | null {
  const trimmed = authorityRest.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('[')) {
    const endBracket = trimmed.indexOf(']');
    if (endBracket <= 1) return null;
    const server = trimmed.slice(1, endBracket);
    const portPart = trimmed.slice(endBracket + 1);
    if (!portPart.startsWith(':')) return null;
    const port = Number(portPart.slice(1));
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    return { server, port };
  }

  const lastColon = trimmed.lastIndexOf(':');
  if (lastColon <= 0) return null;
  const server = trimmed.slice(0, lastColon);
  const port = Number(trimmed.slice(lastColon + 1));
  if (!server || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { server, port };
}

export interface ParsedUrlParts {
  scheme: string;
  userinfo: string;
  server: string;
  port: number;
  params: URLSearchParams;
  name: string;
}

export function splitStandardUri(rawLine: string): ParsedUrlParts | null {
  const schemeIdx = rawLine.indexOf('://');
  if (schemeIdx <= 0) return null;
  const scheme = rawLine.slice(0, schemeIdx).toLowerCase();
  let rest = rawLine.slice(schemeIdx + 3);

  let name = '';
  const hashIdx = rest.indexOf('#');
  if (hashIdx >= 0) {
    name = safeDecodeStrict(rest.slice(hashIdx + 1)).trim();
    rest = rest.slice(0, hashIdx);
  }

  let queryStr = '';
  const qIdx = rest.indexOf('?');
  if (qIdx >= 0) {
    queryStr = rest.slice(qIdx + 1);
    rest = rest.slice(0, qIdx);
  }

  // Strip optional trailing slash before query (e.g., ss://...@host:port/?plugin=...)
  if (rest.endsWith('/')) {
    rest = rest.slice(0, -1);
  }

  const atIdx = rest.lastIndexOf('@');
  let userinfo = '';
  let hostPortPart = rest;
  if (atIdx >= 0) {
    userinfo = rest.slice(0, atIdx);
    hostPortPart = rest.slice(atIdx + 1);
  }

  const hp = parseHostPort(hostPortPart);
  if (!hp) return null;

  return {
    scheme,
    userinfo,
    server: hp.server,
    port: hp.port,
    params: new URLSearchParams(queryStr),
    name: name || `${hp.server}:${hp.port}`,
  };
}

export function parseTransportFromParams(params: URLSearchParams): TransportConfig | undefined {
  const rawType = (params.get('type') || params.get('net') || 'tcp').trim().toLowerCase();
  const hostParam = params.get('host') ?? undefined;
  const pathParam = params.get('path') ?? undefined;

  if (rawType === 'ws' || rawType === 'websocket') {
    const headers: Record<string, string> | undefined = hostParam ? { Host: hostParam } : undefined;
    return {
      type: 'ws',
      ...(pathParam ? { path: pathParam } : {}),
      ...(headers ? { headers } : {}),
    };
  }
  if (rawType === 'grpc') {
    const serviceName = params.get('serviceName') || params.get('servicename') || pathParam || '';
    return {
      type: 'grpc',
      serviceName,
    };
  }
  if (rawType === 'http' || rawType === 'h2') {
    const hosts = hostParam
      ? hostParam
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;
    return {
      type: 'http',
      ...(hosts && hosts.length > 0 ? { host: hosts } : {}),
      ...(pathParam ? { path: pathParam } : {}),
    };
  }
  if (rawType === 'httpupgrade') {
    return {
      type: 'httpupgrade',
      ...(hostParam ? { host: hostParam } : {}),
      ...(pathParam ? { path: pathParam } : {}),
    };
  }
  if (rawType === 'xhttp' || rawType === 'splithttp') {
    const rawMode = params.get('mode')?.trim();
    const mode =
      rawMode === 'auto' ||
      rawMode === 'packet-up' ||
      rawMode === 'stream-up' ||
      rawMode === 'stream-one'
        ? rawMode
        : undefined;
    let extra: Record<string, unknown> | undefined;
    const rawExtra = params.get('extra');
    if (rawExtra) {
      try {
        const parsed = JSON.parse(rawExtra) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          extra = parsed as Record<string, unknown>;
        }
      } catch {
        // Ignore malformed xhttp extra JSON
      }
    }
    return {
      type: 'xhttp',
      ...(hostParam ? { host: hostParam } : {}),
      ...(pathParam ? { path: pathParam } : {}),
      ...(mode ? { mode } : {}),
      ...(extra ? { extra } : {}),
    };
  }
  return { type: 'tcp' };
}

export function parseTlsFromParams(
  params: URLSearchParams,
  defaultEnabled: boolean,
): TlsConfig | undefined {
  const security = params.get('security')?.trim().toLowerCase();
  const enabled =
    security === 'none'
      ? false
      : security === 'tls' || security === 'reality'
        ? true
        : defaultEnabled;

  const serverName = getParamCI(params, 'sni', 'peer') || undefined;
  const alpnRaw = getParamCI(params, 'alpn');
  const alpn = alpnRaw
    ? alpnRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;
  const fingerprint = getParamCI(params, 'fp', 'fingerprint') || undefined;
  const certFingerprint = getParamCI(params, 'pinSHA256', 'pin-sha256', 'pinsha256') || undefined;
  const insecureCandidates = [
    parseBoolParam(getParamCI(params, 'allowInsecure')),
    parseBoolParam(getParamCI(params, 'insecure')),
    parseBoolParam(getParamCI(params, 'allow_insecure')),
    parseBoolParam(getParamCI(params, 'skip-cert-verify')),
  ].filter((v): v is boolean => v !== undefined);
  const skipCertVerify =
    insecureCandidates.length === 0 ? undefined : insecureCandidates.some(Boolean);

  const pbk = getParamCI(params, 'pbk') || undefined;
  const sid = getParamCI(params, 'sid') || undefined;
  const reality =
    security === 'reality' || pbk
      ? { publicKey: pbk ?? '', ...(sid ? { shortId: sid } : {}) }
      : undefined;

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
    enabled,
    ...(serverName ? { serverName } : {}),
    ...(alpn && alpn.length > 0 ? { alpn } : {}),
    ...(fingerprint ? { fingerprint } : {}),
    ...(certFingerprint ? { certFingerprint } : {}),
    ...(skipCertVerify !== undefined ? { skipCertVerify } : {}),
    ...(reality ? { reality } : {}),
  };
}
