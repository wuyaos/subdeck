import { ArrowDown, ArrowUp, Check, Copy, Download, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn, copyToClipboard } from '@/lib/format';

export function V3CodeViewer({
  content,
  label,
  filename,
  loading = false,
  maxHeightClass = 'max-h-[540px]',
}: {
  content: string;
  label: string;
  filename?: string;
  loading?: boolean;
  maxHeightClass?: string;
}) {
  const [keyword, setKeyword] = useState('');
  const [onlyMatched, setOnlyMatched] = useState(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [copied, setCopied] = useState(false);
  const activeRowRef = useRef<HTMLTableRowElement | null>(null);

  const lines = useMemo(() => (content ? content.split('\n') : []), [content]);
  const q = keyword.trim().toLowerCase();

  const matchedLineNumbers = useMemo(() => {
    if (!q) return [] as number[];
    const out: number[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      if ((lines[i] ?? '').toLowerCase().includes(q)) out.push(i + 1);
    }
    return out;
  }, [lines, q]);

  const matchedSet = useMemo(() => new Set(matchedLineNumbers), [matchedLineNumbers]);
  const safeMatchIdx =
    matchedLineNumbers.length > 0 ? activeMatchIdx % matchedLineNumbers.length : 0;
  const activeLine = matchedLineNumbers[safeMatchIdx] ?? null;

  useEffect(() => {
    if (!q || activeLine === null || onlyMatched) return;
    activeRowRef.current?.scrollIntoView({ block: 'center' });
  }, [q, activeLine, onlyMatched]);

  const visibleLines = useMemo(() => {
    if (!q || !onlyMatched) {
      return lines.map((text, idx) => ({ num: idx + 1, text }));
    }
    return matchedLineNumbers.map((num) => ({ num, text: lines[num - 1] ?? '' }));
  }, [lines, q, onlyMatched, matchedLineNumbers]);

  const handleCopy = async () => {
    if (!content) return;
    const ok = await copyToClipboard(content);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }
  };

  const handleDownload = () => {
    if (!content || !filename) return;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="relative min-w-[160px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value);
              setActiveMatchIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matchedLineNumbers.length > 0) {
                e.preventDefault();
                setActiveMatchIdx((i) =>
                  e.shiftKey
                    ? (i - 1 + matchedLineNumbers.length) % matchedLineNumbers.length
                    : (i + 1) % matchedLineNumbers.length,
                );
              }
            }}
            placeholder={`检索 ${label}（回车跳下一处）...`}
            className="v3-input w-full pl-8"
          />
        </div>

        {q && (
          <>
            <span className="font-mono text-[11px] text-slate-500">
              {matchedLineNumbers.length > 0
                ? `${safeMatchIdx + 1}/${matchedLineNumbers.length}`
                : '0 匹配'}
            </span>
            <button
              type="button"
              disabled={matchedLineNumbers.length === 0}
              onClick={() =>
                setActiveMatchIdx((i) =>
                  matchedLineNumbers.length > 0
                    ? (i - 1 + matchedLineNumbers.length) % matchedLineNumbers.length
                    : 0,
                )
              }
              aria-label="上一匹配"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300"
            >
              <ArrowUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={matchedLineNumbers.length === 0}
              onClick={() =>
                setActiveMatchIdx((i) =>
                  matchedLineNumbers.length > 0 ? (i + 1) % matchedLineNumbers.length : 0,
                )
              }
              aria-label="下一匹配"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300"
            >
              <ArrowDown className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => setOnlyMatched((v) => !v)}
              className={cn(
                'h-7 cursor-pointer rounded-md border px-2 text-[11px] font-medium',
                onlyMatched
                  ? 'border-indigo-500 bg-indigo-600 text-white'
                  : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300',
              )}
            >
              仅看匹配
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => void handleCopy()}
          disabled={!content}
          className={cn(
            'inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px] font-medium disabled:opacity-40',
            copied
              ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
              : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800',
          )}
        >
          {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? '已复制' : '复制'}</span>
        </button>

        {filename && (
          <button
            type="button"
            onClick={handleDownload}
            disabled={!content}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-200 px-2 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Download className="h-3 w-3" />
            <span>下载</span>
          </button>
        )}
      </div>

      <div
        className={cn(
          'overflow-auto rounded-lg border border-slate-200 bg-slate-950 font-mono text-[11px] leading-5 text-slate-200 dark:border-slate-800',
          maxHeightClass,
        )}
      >
        {loading && !content ? (
          <div className="p-6 text-center text-xs text-slate-400">正在实时编译...</div>
        ) : visibleLines.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">暂无内容</div>
        ) : (
          <table className="w-full border-collapse">
            <tbody>
              {visibleLines.map((line) => {
                const isActive = activeLine === line.num;
                const isHit = matchedSet.has(line.num);
                return (
                  <tr
                    key={line.num}
                    ref={isActive ? activeRowRef : undefined}
                    className={
                      isActive
                        ? 'bg-amber-500/25'
                        : isHit
                          ? 'bg-indigo-500/15'
                          : 'hover:bg-slate-900/80'
                    }
                  >
                    <td className="w-10 select-none border-r border-slate-800 px-2 text-right text-[10px] text-slate-500">
                      {line.num}
                    </td>
                    <td className="px-2.5 whitespace-pre">{line.text}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
