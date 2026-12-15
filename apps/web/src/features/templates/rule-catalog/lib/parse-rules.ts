/**
 * 自定义规则集导入的纯解析函数（自 RuleCatalogModal 原样抽离，无 React 依赖）。
 */

export function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Parse Clash `.list` / `.yaml` (`payload:` lines) or plain domain/CIDR lines into normalized
 * inline rules compatible with both Mihomo and Sing-box rule compilation.
 */
export function parseInlineRuleText(raw: string): string[] {
  const lines = raw.split(/\r?\n/);
  const result: string[] = [];

  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//') || line === 'payload:') {
      continue;
    }
    if (line.startsWith('- ')) {
      line = line.slice(2).trim();
    }
    line = line.replace(/^['"]|['"]$/g, '').trim();
    if (!line) continue;

    // Strip inline comments only outside commas if present cleanly
    const hashIdx = line.indexOf(' #');
    if (hashIdx > 0) line = line.slice(0, hashIdx).trim();

    if (line.includes(',')) {
      // Already standard Clash rule line such as DOMAIN-SUFFIX,example.com or IP-CIDR,1.2.3.0/24,no-resolve
      result.push(line);
      continue;
    }

    if (/^\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2}$/.test(line)) {
      result.push(`IP-CIDR,${line},no-resolve`);
    } else if (/^[0-9a-fA-F:]+\/\d{1,3}$/.test(line) && line.includes(':')) {
      result.push(`IP-CIDR6,${line},no-resolve`);
    } else if (line.startsWith('+.') || line.startsWith('*.')) {
      result.push(`DOMAIN-SUFFIX,${line.slice(2)}`);
    } else if (line.startsWith('.')) {
      result.push(`DOMAIN-SUFFIX,${line.slice(1)}`);
    } else if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(line)) {
      result.push(`DOMAIN-SUFFIX,${line}`);
    }
  }

  return result;
}
