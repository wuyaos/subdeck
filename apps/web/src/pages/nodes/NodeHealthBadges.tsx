import {
  AlertTriangle,
  ArrowRightLeft,
  Building2,
  CloudOff,
  Globe,
  Home,
  Radio,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Smartphone,
  Sparkles,
  Tv,
  Wrench,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { InspectedNodeItemDto } from '@/api/endpoints/v3.api';
import { SemanticBadge, type SemanticTone } from '@/components/v3/Primitives';

interface BadgeSpec {
  key: string;
  label: string;
  tone: SemanticTone;
  icon: ReactNode;
  title?: string;
  monoValue?: string;
}

const ICON_CLS = 'h-3 w-3 shrink-0';

function OpenAiMark() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={ICON_CLS} aria-hidden="true">
      <circle cx="8" cy="8" r="2.2" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M8 1.8v2.6M8 11.6v2.6M2.6 4.9l2.3 1.3M11.1 9.8l2.3 1.3M13.4 4.9l-2.3 1.3M4.9 9.8l-2.3 1.3"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ClaudeMark() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={ICON_CLS} aria-hidden="true">
      <path
        d="M8 1.5v13M2.4 4.75l11.2 6.5M13.6 4.75l-11.2 6.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function GeminiMark() {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" className={ICON_CLS} aria-hidden="true">
      <path d="M8 1.2c.6 3.5 3.3 6.2 6.8 6.8-3.5.6-6.2 3.3-6.8 6.8-.6-3.5-3.3-6.2-6.8-6.8 3.5-.6 6.2-3.3 6.8-6.8Z" />
    </svg>
  );
}

function CopilotMark() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={ICON_CLS} aria-hidden="true">
      <rect x="2" y="4.5" width="12" height="7" rx="3" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="6" cy="8" r="1.1" fill="currentColor" />
      <circle cx="10" cy="8" r="1.1" fill="currentColor" />
    </svg>
  );
}

function NetflixMark() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={ICON_CLS} aria-hidden="true">
      <path
        d="M4.2 13.5V2.5l7.6 11V2.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function DisneyMark() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={ICON_CLS} aria-hidden="true">
      <path
        d="M2.2 6.4c2.8-2.6 8.8-2.6 11.6 0"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path d="M8 7.5v5M5.5 10h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function YouTubeMark() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={ICON_CLS} aria-hidden="true">
      <rect
        x="1.5"
        y="3.3"
        width="13"
        height="9.4"
        rx="2.4"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path d="M6.7 6.1 10.6 8l-3.9 1.9V6.1Z" fill="currentColor" />
    </svg>
  );
}

function TikTokMark() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={ICON_CLS} aria-hidden="true">
      <path
        d="M9.5 2.5v7.8a2.5 2.5 0 1 1-2-2.45M9.5 2.5c.6 1.6 1.9 2.5 3.6 2.7"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function BiliMark() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={ICON_CLS} aria-hidden="true">
      <path
        d="M5.2 2.4 7 4.4M10.8 2.4 9 4.4"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <rect
        x="2.2"
        y="4.5"
        width="11.6"
        height="8.5"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d="M5.8 7.8v1.8M10.2 7.8v1.8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

const ISP_BADGE_META: Record<
  'residential' | 'business' | 'mobile' | 'hosting',
  { label: string; tone: SemanticTone; icon: ReactNode; desc: string }
> = {
  residential: {
    label: '家宽',
    tone: 'emerald',
    icon: <Home className={ICON_CLS} />,
    desc: '住宅宽带 IP（Residential）',
  },
  business: {
    label: '商宽',
    tone: 'sky',
    icon: <Building2 className={ICON_CLS} />,
    desc: '商业宽带 IP（Business）',
  },
  mobile: {
    label: '移动',
    tone: 'sky',
    icon: <Smartphone className={ICON_CLS} />,
    desc: '蜂窝移动网络 IP（Mobile）',
  },
  hosting: {
    label: '机房',
    tone: 'neutral',
    icon: <Server className={ICON_CLS} />,
    desc: '数据中心/云机房 IP（Hosting）',
  },
};

function getRiskBadgeMeta(score: number): {
  label: string;
  tone: SemanticTone;
  icon: ReactNode;
  desc: string;
} {
  if (score <= 15) {
    return {
      label: '极净',
      tone: 'emerald',
      icon: <ShieldCheck className={ICON_CLS} />,
      desc: `IP 风险评分 ${score}/100（极纯净 · 推荐 AI/高频使用）`,
    };
  }
  if (score <= 35) {
    return {
      label: '低险',
      tone: 'sky',
      icon: <Shield className={ICON_CLS} />,
      desc: `IP 风险评分 ${score}/100（低风险 · 常规机房/干净 IP）`,
    };
  }
  if (score <= 60) {
    return {
      label: '中险',
      tone: 'amber',
      icon: <ShieldAlert className={ICON_CLS} />,
      desc: `IP 风险评分 ${score}/100（中等风险 · 谨慎用于敏感服务）`,
    };
  }
  return {
    label: '高危',
    tone: 'rose',
    icon: <ShieldX className={ICON_CLS} />,
    desc: `IP 风险评分 ${score}/100（高风控风险 · 易触发验证或封禁）`,
  };
}

function buildNodeHealthTooltip(node: InspectedNodeItemDto): string | undefined {
  const health = node.health;
  if (!health) return node.isManual ? '自建节点（暂无体检数据）' : undefined;
  const lines: string[] = [];
  if (health.exitIp) lines.push(`出口 IP: ${health.exitIp}`);
  if (health.exitRegion) lines.push(`落地地区: ${health.exitRegion}`);
  if (health.cfRegion || health.cfStatus) {
    lines.push(`CF: ${health.cfRegion ?? '-'} (${health.cfStatus ?? '-'})`);
  }
  if (health.fraudScore != null) {
    const risk = getRiskBadgeMeta(health.fraudScore);
    lines.push(`IP 纯净度: ${risk.label}（风险值 ${health.fraudScore}/100，越低越纯净）`);
  }
  if (health.ispType) lines.push(`ISP 类型: ${health.ispType}`);
  if (health.isNativeIp != null) lines.push(`IP 归属: ${health.isNativeIp ? '原生' : '广播'}`);
  if (health.cnRedirect) lines.push('Google/YT 疑似送中或被拦');
  const checkEntries = Object.entries(health.checks ?? {});
  if (checkEntries.length > 0) {
    lines.push('--- 解锁探测 ---');
    for (const [id, result] of checkEntries) {
      const detail = result.detail ? ` (${result.detail})` : '';
      const region = result.region ? ` [${result.region}]` : '';
      lines.push(`${id}: ${result.ok ? '✓' : '✗'}${region}${detail}`);
    }
  }
  return lines.length > 0 ? lines.join('\n') : undefined;
}

export function NodeHealthBadges({ node }: { node: InspectedNodeItemDto }) {
  const health = node.health;
  const row1: BadgeSpec[] = [];
  const row2: BadgeSpec[] = [];

  if (node.isManual) {
    row1.push({
      key: 'manual',
      label: '自建',
      tone: 'indigo',
      icon: <Wrench className={ICON_CLS} />,
      title: '手工导入的自建节点',
    });
  }
  if (health?.ispType) {
    const meta = ISP_BADGE_META[health.ispType];
    row1.push({
      key: 'isp',
      label: meta.label,
      tone: meta.tone,
      icon: meta.icon,
      title: meta.desc,
    });
  }
  if (health?.isNativeIp === true) {
    row1.push({
      key: 'native',
      label: '原生',
      tone: 'emerald',
      icon: <Globe className={ICON_CLS} />,
      title: '原生 IP（注册国与物理落地国一致）',
    });
  } else if (health?.isNativeIp === false) {
    row1.push({
      key: 'broadcast',
      label: '广播',
      tone: 'neutral',
      icon: <Radio className={ICON_CLS} />,
      title: '广播 IP（注册国与实际落地国不同）',
    });
  }
  if (health?.fraudScore != null) {
    const risk = getRiskBadgeMeta(health.fraudScore);
    row1.push({
      key: 'fraud',
      label: risk.label,
      monoValue: `${health.fraudScore}`,
      tone: risk.tone,
      icon: risk.icon,
      title: risk.desc,
    });
  }
  if (health?.cnRedirect === true) {
    const isGoogleSorry = health.checks?.cn_redirect?.badge === 'G拦';
    row1.push({
      key: 'cn',
      label: isGoogleSorry ? 'G拦' : '送中',
      tone: 'rose',
      icon: <AlertTriangle className={ICON_CLS} />,
      title: isGoogleSorry
        ? 'Google 触发人机验证 (/sorry/)'
        : 'Google/YouTube 重定向至中国大陆/香港',
    });
  }
  if (health?.cfStatus === 'blocked') {
    row1.push({
      key: 'cf-blocked',
      label: 'CF拦',
      tone: 'rose',
      icon: <CloudOff className={ICON_CLS} />,
      title: 'Cloudflare 403/质询拦截',
    });
  }
  const declaredRegion = node.region?.trim().toUpperCase();
  const exitRegion = health?.exitRegion?.trim().toUpperCase();
  if (declaredRegion && exitRegion && declaredRegion !== exitRegion) {
    row1.push({
      key: 'drift',
      label: `${declaredRegion}→${exitRegion}`,
      tone: 'amber',
      icon: <ArrowRightLeft className={ICON_CLS} />,
      title: `标称地区 ${declaredRegion} 与实测出口 ${exitRegion} 不一致`,
    });
  }

  const checks = health?.checks ?? {};
  const gptFull = Boolean(checks.openai?.ok && checks.openai?.detail !== 'API only');
  const gptApi = Boolean(checks.openai?.ok && checks.openai?.detail === 'API only');
  const claudeOk = Boolean(checks.claude?.ok);
  const gmOk = Boolean(checks.gemini?.ok);
  const cpOk = Boolean(checks.copilot?.ok);

  if (gptFull && claudeOk && gmOk) {
    row2.push({
      key: 'ai-all',
      label: 'AI全',
      tone: 'violet',
      icon: <Sparkles className={ICON_CLS} />,
      title: `ChatGPT${checks.openai?.region ? `[${checks.openai.region}]` : ''} · Claude${checks.claude?.region ? `[${checks.claude.region}]` : ''} · Gemini 全通`,
    });
  } else {
    if (gptFull) {
      row2.push({
        key: 'gpt',
        label: 'GPT',
        tone: 'emerald',
        icon: <OpenAiMark />,
        title: `OpenAI / ChatGPT 全解锁${checks.openai?.region ? ` (${checks.openai.region})` : ''}`,
      });
    }
    if (gptApi) {
      row2.push({
        key: 'gpt-api',
        label: 'GPT-API',
        tone: 'violet',
        icon: <OpenAiMark />,
        title: '仅 OpenAI API 可达（Web 受限）',
      });
    }
    if (claudeOk) {
      row2.push({
        key: 'claude',
        label: 'Claude',
        tone: 'amber',
        icon: <ClaudeMark />,
        title: `Anthropic Claude 解锁${checks.claude?.region ? ` (${checks.claude.region})` : ''}`,
      });
    }
    if (gmOk) {
      row2.push({
        key: 'gm',
        label: 'GM',
        tone: 'sky',
        icon: <GeminiMark />,
        title: 'Google Gemini 解锁',
      });
    }
  }
  if (cpOk) {
    row2.push({
      key: 'cp',
      label: 'CP',
      tone: 'indigo',
      icon: <CopilotMark />,
      title: 'GitHub Copilot 可达',
    });
  }

  if (checks.netflix?.ok) {
    const originalsOnly = checks.netflix.detail === 'Originals only';
    row2.push({
      key: 'nf',
      label: originalsOnly ? 'NF*' : 'NF',
      tone: 'rose',
      icon: <NetflixMark />,
      title: originalsOnly ? 'Netflix 仅自制剧' : 'Netflix 全区解锁',
    });
  }
  if (checks.disney?.ok) {
    row2.push({
      key: 'd+',
      label: 'D+',
      tone: 'indigo',
      icon: <DisneyMark />,
      title: 'Disney+ 解锁',
    });
  }
  if (checks.youtube?.ok) {
    row2.push({
      key: 'yt',
      label: 'YT',
      tone: 'rose',
      icon: <YouTubeMark />,
      title: 'YouTube Premium 解锁',
    });
  }
  if (checks.tiktok?.ok) {
    row2.push({
      key: 'tk',
      label: 'TK',
      tone: 'neutral',
      icon: <TikTokMark />,
      title: 'TikTok 解锁',
    });
  }
  if (checks.bilibili_hmt?.ok || checks.bilibili?.ok) {
    row2.push({
      key: 'bili',
      label: 'Bili',
      tone: 'sky',
      icon: <BiliMark />,
      title: 'Bilibili 港澳台解锁',
    });
  }
  if (checks.bahamut?.ok) {
    row2.push({
      key: 'baha',
      label: 'Baha',
      tone: 'sky',
      icon: <Tv className={ICON_CLS} />,
      title: '巴哈姆特动画疯解锁',
    });
  }
  if (checks.abema?.ok) {
    row2.push({
      key: 'abema',
      label: 'Abema',
      tone: 'sky',
      icon: <Tv className={ICON_CLS} />,
      title: 'AbemaTV 解锁',
    });
  }
  if (checks.dmm?.ok) {
    row2.push({
      key: 'dmm',
      label: 'DMM',
      tone: 'sky',
      icon: <Tv className={ICON_CLS} />,
      title: 'DMM 解锁',
    });
  }

  if (row1.length === 0 && row2.length === 0) {
    return <span className="text-[11px] text-slate-400">—</span>;
  }

  const detail = buildNodeHealthTooltip(node);
  const renderBadge = (b: BadgeSpec) => (
    <SemanticBadge
      key={b.key}
      tone={b.tone}
      title={b.title}
      className="gap-1 px-1.5 py-0.5 text-[10px]"
    >
      {b.icon}
      <span>{b.label}</span>
      {b.monoValue !== undefined && (
        <span className="font-mono text-[9.5px] opacity-80 tabular-nums">{b.monoValue}</span>
      )}
    </SemanticBadge>
  );

  return (
    <div className="min-w-0 max-w-full space-y-1" title={detail}>
      {row1.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">{row1.map(renderBadge)}</div>
      )}
      {row2.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          {row2.slice(0, 3).map(renderBadge)}
          {row2.length > 3 && <SemanticBadge tone="neutral">+{row2.length - 3}</SemanticBadge>}
        </div>
      )}
      {health && detail && (
        <details className="text-[11px] text-slate-500 dark:text-slate-400">
          <summary className="cursor-pointer">体检详情</summary>
          <div className="w-full max-w-72 whitespace-pre-wrap break-all rounded-lg bg-slate-500/5 p-2">
            {detail}
          </div>
        </details>
      )}
    </div>
  );
}
