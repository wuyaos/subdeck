import type { RuleMirror } from '@subdeck/shared';

export const DEFAULT_GHPROXY_PREFIX = 'https://ghfast.top/';

const JSDELIVR_HOSTS: Record<'jsdelivr' | 'jsdelivr-testingcf' | 'jsdelivr-fastly', string> = {
  jsdelivr: 'cdn.jsdelivr.net',
  'jsdelivr-testingcf': 'testingcf.jsdelivr.net',
  'jsdelivr-fastly': 'fastly.jsdelivr.net',
};

const RAW_GITHUB_RE =
  /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/(?:refs\/heads\/)?([^/]+)\/(.+)$/;

const GITHUB_RAW_RE =
  /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/raw\/(?:refs\/heads\/)?([^/]+)\/(.+)$/;

function isGitHubUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'raw.githubusercontent.com' || host === 'github.com';
  } catch {
    return false;
  }
}

function normalizeProxyPrefix(proxyPrefix?: string | null): string {
  const trimmed = proxyPrefix?.trim();
  if (!trimmed) return DEFAULT_GHPROXY_PREFIX;
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

/**
 * Rewrite GitHub rule-source URLs to a CDN mirror or gh-proxy prefix at compile time.
 * Non-GitHub URLs (including SubDeck's own live `/ruleset/...` converter) and `off` are
 * returned unchanged.
 */
export function rewriteRuleSourceUrl(
  url: string,
  mirror?: RuleMirror,
  proxyPrefix?: string | null,
): string {
  if (!mirror || mirror === 'off') return url;

  if (mirror === 'ghproxy') {
    if (!isGitHubUrl(url)) return url;
    return `${normalizeProxyPrefix(proxyPrefix)}${url}`;
  }

  const host = JSDELIVR_HOSTS[mirror];
  const rawMatch = RAW_GITHUB_RE.exec(url) ?? GITHUB_RAW_RE.exec(url);
  if (!rawMatch) return url;

  const [, owner, repo, branch, path] = rawMatch;
  return `https://${host}/gh/${owner}/${repo}@${branch}/${path}`;
}
