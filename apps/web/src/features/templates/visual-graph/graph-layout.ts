import type { ClientViewGroup } from '@subdeck/shared';

export type ResolvedCardStyle = {
  border: string;
  bg: string;
  badgeTone: 'indigo' | 'emerald' | 'amber' | 'sky';
  label: string;
};

export const TYPE_STYLE: Record<string, ResolvedCardStyle> = {
  select: {
    border: 'border-l-indigo-500',
    bg: 'bg-indigo-50/35 dark:bg-indigo-950/20',
    badgeTone: 'indigo',
    label: '手动选择',
  },
  selector: {
    border: 'border-l-indigo-500',
    bg: 'bg-indigo-50/35 dark:bg-indigo-950/20',
    badgeTone: 'indigo',
    label: 'selector 手动',
  },
  'url-test': {
    border: 'border-l-emerald-500',
    bg: 'bg-emerald-50/35 dark:bg-emerald-950/20',
    badgeTone: 'emerald',
    label: '自动测速',
  },
  urltest: {
    border: 'border-l-emerald-500',
    bg: 'bg-emerald-50/35 dark:bg-emerald-950/20',
    badgeTone: 'emerald',
    label: 'urltest 测速',
  },
  fallback: {
    border: 'border-l-amber-500',
    bg: 'bg-amber-50/35 dark:bg-amber-950/20',
    badgeTone: 'amber',
    label: '故障转移',
  },
  'load-balance': {
    border: 'border-l-sky-500',
    bg: 'bg-sky-50/35 dark:bg-sky-950/20',
    badgeTone: 'sky',
    label: '负载均衡',
  },
};

export function resolveGroupCardStyle(compiledType: string, type: string): ResolvedCardStyle {
  return TYPE_STYLE[compiledType] ?? TYPE_STYLE[type] ?? TYPE_STYLE.select!;
}

export function buildEditorKey(
  editorKind: ClientViewGroup['editorKind'],
  editorId: string,
): string {
  return `${editorKind === 'group' ? 'group' : 'relay'}:${editorId}`;
}
