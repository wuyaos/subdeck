import { type PlatformFilter, PlatformFilterSchema } from '@subdeck/shared/ir';
import { type RuleMirror, RuleMirrorSchema } from '@subdeck/shared/models';

export function toBase64Utf8Web(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let bin = '';
  for (const byte of bytes) {
    bin += String.fromCharCode(byte);
  }
  return btoa(bin);
}

export function parseBoolQuery(val: string | undefined): boolean | undefined {
  if (val === undefined) return undefined;
  const lower = val.trim().toLowerCase();
  if (lower === '1' || lower === 'true' || lower === 'yes') return true;
  if (lower === '0' || lower === 'false' || lower === 'no') return false;
  return undefined;
}

export function parseIntQuery(val: string | undefined): number | undefined {
  if (val === undefined || val === '') return undefined;
  const parsed = Number(val);
  if (!Number.isInteger(parsed) || parsed < 0) return undefined;
  return parsed;
}

export function parseMirrorQuery(val: string | undefined): RuleMirror | undefined {
  if (val === undefined || val === '') return undefined;
  const parsed = RuleMirrorSchema.safeParse(val.trim().toLowerCase());
  return parsed.success ? parsed.data : undefined;
}

export function parsePlatformQuery(val: string | undefined): PlatformFilter | undefined {
  if (val === undefined || val === '') return undefined;
  const parsed = PlatformFilterSchema.safeParse(val.trim().toLowerCase());
  return parsed.success ? parsed.data : undefined;
}

export function matchesIfNoneMatch(headerVal: string | undefined, etagHex: string): boolean {
  if (!headerVal) return false;
  const quoted = `"${etagHex}"`;
  return headerVal
    .split(',')
    .map((part) => part.trim())
    .some((part) => part === '*' || part === quoted || part === `W/${quoted}` || part === etagHex);
}
