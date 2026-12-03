import yaml from 'yaml';

export interface ConvertedRuleSetResult {
  json: { version: 3; rules: Record<string, unknown>[] };
  totalRules: number;
  droppedByType: Record<string, number>;
  warnings: string[];
}

const ANDROID_PKG_RE =
  /^(?:com|cn|org|net|io|me|tv|app|im|edu|gov|mil|biz|info|xyz|top)\.[a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+$/i;
const EXECUTABLE_EXT_RE = /\.(?:exe|dll|so|bin|dmg|msi|bat|cmd|ps1|sh)$/i;
const IPV4_OR_CIDR_RE = /^\d{1,3}(?:\.\d{1,3}){3}(?:\/\d{1,2})?$/;
const IPV6_OR_CIDR_RE = /^[0-9a-fA-F:]+(?:\/\d{1,3})?$/;

function isAndroidPackageName(processName: string): boolean {
  const trimmed = processName.trim();
  if (!trimmed || EXECUTABLE_EXT_RE.test(trimmed)) {
    return false;
  }
  return ANDROID_PKG_RE.test(trimmed);
}

function extractRuleLines(rawText: string, format: 'text' | 'yaml'): string[] {
  if (format === 'yaml') {
    const parsed = yaml.parse(rawText) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.map((x) => String(x).trim()).filter(Boolean);
    }
    if (parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).payload)) {
      return ((parsed as Record<string, unknown>).payload as unknown[])
        .map((x) => String(x).trim())
        .filter(Boolean);
    }
    return [];
  }

  return rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !line.startsWith('#') &&
        !line.startsWith(';') &&
        !line.startsWith('//'),
    );
}

/**
 * Convert a Clash `.list` (`text`) or Clash `.yaml` rule-provider payload into
 * Sing-box headless rule-set JSON (`version: 3`).
 */
export function convertClashRulesetToSingbox(
  rawText: string,
  format: 'text' | 'yaml',
): ConvertedRuleSetResult {
  const lines = extractRuleLines(rawText, format);
  const droppedByType: Record<string, number> = {};
  const warnings: string[] = [];

  const domain: string[] = [];
  const domainSuffix: string[] = [];
  const domainKeyword: string[] = [];
  const domainRegex: string[] = [];
  const ipCidr: string[] = [];
  const processName: string[] = [];
  const packageName: string[] = [];
  const port: number[] = [];
  const portRange: string[] = [];

  let totalRules = 0;

  for (const rawLine of lines) {
    // Strip trailing inline comments if any (rare in .list, safe for whitespace)
    const line = rawLine.trim();
    if (!line) continue;

    // Handle bare domain/ipcidr entries (often in Clash domain/ipcidr YAML payloads)
    if (!line.includes(',')) {
      if (IPV4_OR_CIDR_RE.test(line) || (line.includes(':') && IPV6_OR_CIDR_RE.test(line))) {
        ipCidr.push(line.includes('/') ? line : line.includes(':') ? `${line}/128` : `${line}/32`);
        totalRules += 1;
      } else if (line.startsWith('+.')) {
        domainSuffix.push(line.slice(2));
        totalRules += 1;
      } else if (line.startsWith('.')) {
        domainSuffix.push(line.slice(1));
        totalRules += 1;
      } else if (line.startsWith('*.')) {
        domainSuffix.push(line.slice(2));
        totalRules += 1;
      } else {
        domain.push(line);
        totalRules += 1;
      }
      continue;
    }

    const parts = line.split(',').map((p) => p.trim());
    const type = (parts[0] ?? '').toUpperCase();
    const value = parts[1] ?? '';
    if (!type || !value) continue;

    switch (type) {
      case 'DOMAIN':
        domain.push(value);
        totalRules += 1;
        break;
      case 'DOMAIN-SUFFIX':
        domainSuffix.push(value.startsWith('.') ? value.slice(1) : value);
        totalRules += 1;
        break;
      case 'DOMAIN-KEYWORD':
        domainKeyword.push(value);
        totalRules += 1;
        break;
      case 'DOMAIN-REGEX':
        domainRegex.push(value);
        totalRules += 1;
        break;
      case 'IP-CIDR':
      case 'IP-CIDR6':
        ipCidr.push(value);
        totalRules += 1;
        break;
      case 'PROCESS-NAME':
        if (isAndroidPackageName(value)) {
          packageName.push(value);
        } else {
          processName.push(value);
        }
        totalRules += 1;
        break;
      case 'DST-PORT': {
        if (value.includes('-') || value.includes(':')) {
          portRange.push(value.replace('-', ':'));
        } else {
          const p = Number(value);
          if (Number.isInteger(p) && p > 0 && p <= 65535) {
            port.push(p);
          }
        }
        totalRules += 1;
        break;
      }
      default: {
        droppedByType[type] = (droppedByType[type] ?? 0) + 1;
        break;
      }
    }
  }

  for (const [type, count] of Object.entries(droppedByType)) {
    warnings.push(`Dropped ${count} unsupported ${type} rule(s) during Sing-box conversion.`);
  }

  // Clash provider entries are alternatives. Sing-box combines independent
  // condition families within a headless rule with AND, so keep each matcher
  // in a separate top-level rule (OR), rather than narrowing mixed providers.
  const rules: Record<string, unknown>[] = [];
  if (domain.length > 0) rules.push({ domain });
  if (domainSuffix.length > 0) rules.push({ domain_suffix: domainSuffix });
  if (domainKeyword.length > 0) rules.push({ domain_keyword: domainKeyword });
  if (domainRegex.length > 0) rules.push({ domain_regex: domainRegex });
  if (ipCidr.length > 0) rules.push({ ip_cidr: ipCidr });
  if (processName.length > 0) rules.push({ process_name: processName });
  if (packageName.length > 0) rules.push({ package_name: packageName });
  if (port.length > 0) rules.push({ port });
  if (portRange.length > 0) rules.push({ port_range: portRange });

  return {
    json: {
      version: 3,
      rules,
    },
    totalRules,
    droppedByType,
    warnings,
  };
}
