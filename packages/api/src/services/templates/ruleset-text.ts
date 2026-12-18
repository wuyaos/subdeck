import { isSafePublicHttpUrl, rewriteRuleSourceUrl } from '@subdeck/engine';
import type { TemplateIRv1 } from '@subdeck/shared/ir';
import type { RuleMirror } from '@subdeck/shared/models';
import { safeFetch } from '../../utils/outbound-url';

const RULESET_TEXT_CACHE = new Map<string, { text: string; expiresAt: number }>();
const RULESET_CACHE_TTL_MS = 30 * 60_000;
const MAX_RULESET_CACHE_ENTRIES = 120;

function setRuleSetCacheEntry(url: string, text: string, now: number): void {
  if (!RULESET_TEXT_CACHE.has(url) && RULESET_TEXT_CACHE.size >= MAX_RULESET_CACHE_ENTRIES) {
    for (const [key, entry] of RULESET_TEXT_CACHE) {
      if (entry.expiresAt <= now) {
        RULESET_TEXT_CACHE.delete(key);
      }
    }
    while (RULESET_TEXT_CACHE.size >= MAX_RULESET_CACHE_ENTRIES) {
      const oldestKey = RULESET_TEXT_CACHE.keys().next().value;
      if (oldestKey === undefined) break;
      RULESET_TEXT_CACHE.delete(oldestKey);
    }
  }
  RULESET_TEXT_CACHE.set(url, { text, expiresAt: now + RULESET_CACHE_TTL_MS });
}

export async function fetchRuleSetTexts(
  ir: TemplateIRv1,
  ruleMirror: RuleMirror,
  ruleMirrorProxyPrefix: string | null | undefined,
  fetchFn: typeof fetch = fetch,
): Promise<Record<string, string>> {
  const now = Date.now();
  const out: Record<string, string> = {};
  const toFetch: Array<{ id: string; url: string }> = [];

  for (const rs of ir.ruleSets) {
    if (!rs.enabled) continue;
    const m = rs.sources.mihomo;
    if (!m || m.format === 'mrs') continue;
    const url = rewriteRuleSourceUrl(m.url, ruleMirror, ruleMirrorProxyPrefix);
    if (!isSafePublicHttpUrl(url)) continue;
    const cached = RULESET_TEXT_CACHE.get(url);
    if (cached && cached.expiresAt > now) {
      out[rs.id] = cached.text;
    } else {
      toFetch.push({ id: rs.id, url });
    }
  }

  // Fetch uncached text rulesets in small parallel batches (max 8 concurrent, 4s timeout each)
  const batchSize = 8;
  for (let i = 0; i < toFetch.length; i += batchSize) {
    const slice = toFetch.slice(i, i + batchSize);
    await Promise.all(
      slice.map(async ({ id, url }) => {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 4000);
          try {
            const resp = await safeFetch(
              fetchFn,
              url,
              { signal: controller.signal },
              { allowPrivate: false },
            );
            if (resp.ok) {
              const text = await resp.text();
              if (text.length <= 2_500_000) {
                setRuleSetCacheEntry(url, text, now);
                out[id] = text;
              }
            }
          } finally {
            clearTimeout(timer);
          }
        } catch {
          // Best-effort ruleset fetch for simulation
        }
      }),
    );
  }

  return out;
}
