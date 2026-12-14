import type { SourceNameOrigin, SubscriptionUserinfo } from '@subdeck/shared';

function decodeBase64Utf8Web(raw: string): string | null {
  try {
    let normalized = raw.trim().replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4;
    if (pad === 2) normalized += '==';
    else if (pad === 3) normalized += '=';
    else if (pad === 1) return null;
    const bin = atob(normalized);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return null;
  }
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function stripSubscriptionExt(name: string): string {
  return name
    .trim()
    .replace(/\.(?:ya?ml|txt|json|conf)$/i, '')
    .trim();
}

function getHeader(
  headers: Headers | Record<string, string | null | undefined>,
  name: string,
): string | null {
  if (typeof (headers as Headers).get === 'function') {
    return (headers as Headers).get(name);
  }
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers as Record<string, string | null | undefined>)) {
    if (k.toLowerCase() === target && v != null) {
      return v;
    }
  }
  return null;
}

/**
 * Parse a `Subscription-Userinfo` HTTP header into canonical traffic/expiry integers.
 * Example: `upload=12345; download=67890; total=1099511627776; expire=1767225600`
 */
export function parseUserinfoHeader(headerValue: string | null | undefined): SubscriptionUserinfo {
  const result: SubscriptionUserinfo = {
    upload: null,
    download: null,
    total: null,
    expire: null,
  };

  if (!headerValue) {
    return result;
  }

  const parts = headerValue.split(/[;,\s]+/);
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim().toLowerCase();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!rawVal) continue;

    const num = Number(rawVal);
    if (!Number.isFinite(num) || num < 0) continue;
    const intVal = Math.floor(num);

    if (key === 'upload') result.upload = intVal;
    else if (key === 'download') result.download = intVal;
    else if (key === 'total') result.total = intVal;
    else if (key === 'expire') result.expire = intVal;
  }

  return result;
}

/**
 * Resolve a human-readable subscription name from upstream HTTP headers and URL.
 * Priority: Profile-Title > Content-Disposition (RFC 5987 filename* > filename) > URL #fragment > URL query params > hostname.
 */
export function parseSubscriptionName(
  headers: Headers | Record<string, string | null | undefined>,
  url?: string,
): { name: string | null; source: SourceNameOrigin | null } {
  const profileTitle = getHeader(headers, 'profile-title')?.trim();
  if (profileTitle) {
    if (/^base64:/i.test(profileTitle)) {
      const decoded = decodeBase64Utf8Web(profileTitle.slice('base64:'.length))?.trim();
      if (decoded) {
        return { name: decoded.slice(0, 120), source: 'profile-title' };
      }
    } else {
      return { name: profileTitle.slice(0, 120), source: 'profile-title' };
    }
  }

  const contentDisposition = getHeader(headers, 'content-disposition');
  if (contentDisposition) {
    const extMatch = contentDisposition.match(/filename\*\s*=\s*(?:utf-8)?'[^']*'([^;\r\n]+)/i);
    if (extMatch?.[1]) {
      const cleaned = stripSubscriptionExt(
        safeDecodeURIComponent(extMatch[1].replace(/^"|"$/g, '')),
      );
      if (cleaned) {
        return { name: cleaned.slice(0, 120), source: 'content-disposition' };
      }
    }
    const quotedMatch = contentDisposition.match(/filename\s*=\s*"([^"]+)"/i);
    const bareMatch = !quotedMatch
      ? contentDisposition.match(/filename\s*=\s*([^;\r\n\s]+)/i)
      : null;
    const rawFilename = quotedMatch?.[1] ?? bareMatch?.[1];
    if (rawFilename) {
      const cleaned = stripSubscriptionExt(safeDecodeURIComponent(rawFilename));
      if (cleaned) {
        return { name: cleaned.slice(0, 120), source: 'content-disposition' };
      }
    }
  }

  if (url) {
    try {
      const parsedUrl = new URL(url);
      if (parsedUrl.hash && parsedUrl.hash.length > 1) {
        const frag = safeDecodeURIComponent(parsedUrl.hash.slice(1)).trim();
        if (frag && !frag.includes('=')) {
          return { name: frag.slice(0, 120), source: 'url-fragment' };
        }
      }
      for (const paramKey of ['name', 'remarks', 'flag', 'filename']) {
        const val = parsedUrl.searchParams.get(paramKey)?.trim();
        if (val) {
          const cleaned = stripSubscriptionExt(val);
          if (cleaned) {
            return { name: cleaned.slice(0, 120), source: 'url-param' };
          }
        }
      }
      if (parsedUrl.hostname) {
        return { name: parsedUrl.hostname.slice(0, 120), source: 'hostname' };
      }
    } catch {
      // ignore invalid URL
    }
  }

  return { name: null, source: null };
}

/**
 * Parse `Profile-Update-Interval` HTTP header (hours).
 */
export function parseUpdateIntervalHeader(headerValue: string | null | undefined): number | null {
  if (!headerValue) return null;
  const num = Number(headerValue.trim());
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.max(1, Math.floor(num));
}
