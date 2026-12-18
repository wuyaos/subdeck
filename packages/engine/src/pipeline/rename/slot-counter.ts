const FLAG_SEQ_RE = /[\u{1F1E6}-\u{1F1FF}]{2}/gu;

export function disambiguateNodeNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  const out: string[] = [];

  for (const raw of names) {
    const base = raw.trim() || 'Node';
    if (!used.has(base)) {
      used.add(base);
      out.push(base);
      continue;
    }
    let counter = 2;
    while (true) {
      const suffix = counter < 10 ? `0${counter}` : `${counter}`;
      const candidate = `${base} ${suffix}`;
      if (!used.has(candidate)) {
        used.add(candidate);
        out.push(candidate);
        break;
      }
      counter += 1;
    }
  }

  return out;
}

export function hasRegionalFlag(name: string): boolean {
  FLAG_SEQ_RE.lastIndex = 0;
  return FLAG_SEQ_RE.test(name);
}

const REGION_ZH_LABELS: Record<string, string> = {
  HK: '香港',
  TW: '台湾',
  JP: '日本',
  SG: '新加坡',
  US: '美国',
  CN: '中国',
  MO: '澳门',
  KR: '韩国',
  GB: '英国',
  DE: '德国',
  FR: '法国',
  NL: '荷兰',
  CA: '加拿大',
  AU: '澳大利亚',
  RU: '俄罗斯',
  IN: '印度',
  TR: '土耳其',
  AR: '阿根廷',
  BR: '巴西',
  MY: '马来',
  TH: '泰国',
  VN: '越南',
  PH: '菲律宾',
  ID: '印尼',
  IT: '意大利',
  ES: '西班牙',
  CH: '瑞士',
  SE: '瑞典',
  NO: '挪威',
  FI: '芬兰',
  PL: '波兰',
  AE: '阿联酋',
  ZA: '南非',
};

const LINE_TAG_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\bIEPL\b/i, label: 'IEPL' },
  { re: /\bIPLC\b/i, label: 'IPLC' },
  { re: /\bCN2\b/i, label: 'CN2' },
  { re: /\bGIA\b/i, label: 'GIA' },
  { re: /\bBGP\b/i, label: 'BGP' },
  { re: /专线/, label: '专线' },
  { re: /优化/, label: '优化' },
  { re: /游戏|GAME/i, label: '游戏' },
  { re: /直连/, label: '直连' },
];

/**
 * Extract line-craft tags (`IEPL`, `IPLC`, `GIA`, `CN2`, `BGP`, `专线`, `优化`, `游戏`, `直连`)
 * from the raw node name. Does NOT extract airport marketing IP words (`家宽`/`原生`/`住宅`),
 * which must come exclusively from probed `node_health`.
 */
export function extractLineTags(rawName: string): string[] {
  const tags: string[] = [];
  for (const { re, label } of LINE_TAG_PATTERNS) {
    if (re.test(rawName) && !tags.includes(label)) {
      tags.push(label);
    }
  }
  return tags;
}

/**
 * Convert an ISO-3166 alpha-2 code (e.g. `JP`) to its regional flag emoji (`🇯🇵`).
 */
export function iso2ToFlagEmoji(iso2: string | undefined): string {
  if (iso2?.length !== 2) return '🌐';
  const upper = iso2.toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper)) return '🌐';
  const base = 0x1f1e6;
  return String.fromCodePoint(base + (upper.charCodeAt(0) - 65), base + (upper.charCodeAt(1) - 65));
}

export function regionCodeToLabel(iso2: string | undefined): string {
  if (!iso2) return '其他';
  const upper = iso2.toUpperCase();
  return REGION_ZH_LABELS[upper] ?? upper;
}

const PROTOCOL_SHORT_MAP: Record<string, string> = {
  hysteria2: 'HY2',
  ss: 'SS',
  shadowsocks: 'SS',
  ssr: 'SSR',
  shadowsocksr: 'SSR',
  wireguard: 'WG',
  anytls: 'ANYTLS',
  vless: 'VLESS',
  vmess: 'VMESS',
  trojan: 'TROJAN',
  tuic: 'TUIC',
  socks5: 'SOCKS5',
  http: 'HTTP',
};

export function formatProtocolShort(protocol: string | undefined): string {
  if (!protocol) return '';
  const lower = protocol.trim().toLowerCase();
  if (!lower) return '';
  return PROTOCOL_SHORT_MAP[lower] ?? lower.toUpperCase();
}
