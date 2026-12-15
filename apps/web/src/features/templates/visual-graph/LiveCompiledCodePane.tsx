import { ArrowDown, ArrowUp, Check, Copy, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Input } from '@/components/ui/Primitives';

/** 实时编译源码检视器：支持行号、关键字即时检索、仅看匹配行/上下跳转与一键复制。 */
export function LiveCompiledCodePane({
  content,
  targetClient,
  isFetching,
}: {
  content: string;
  targetClient: 'mihomo' | 'mihomo-js' | 'singbox';
  isFetching: boolean;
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
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-2 p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="relative min-w-[140px] flex-1">
          <Search className="pointer-events-none absolute top-2 left-2 h-3.5 w-3.5 text-slate-400" />
          <Input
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
            placeholder={`检索 ${targetClient} 源码 (回车跳下一处)...`}
            className="h-7 pl-7 text-[11px]"
          />
        </div>
        {q && (
          <>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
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
              className="cursor-pointer rounded border border-slate-200 p-1 text-slate-500 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700"
              title="上一匹配"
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
              className="cursor-pointer rounded border border-slate-200 p-1 text-slate-500 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700"
              title="下一匹配"
            >
              <ArrowDown className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => setOnlyMatched((v) => !v)}
              className={`cursor-pointer rounded border px-1.5 py-0.5 text-[11px] ${
                onlyMatched
                  ? 'border-indigo-500 bg-indigo-600 text-white'
                  : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
              }`}
            >
              仅看匹配
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => void handleCopy()}
          disabled={!content}
          className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
          {copied ? '已复制' : '复制'}
        </button>
      </div>

      <div className="max-h-[calc(100vh-16rem)] overflow-auto rounded-xl border border-slate-200 bg-slate-950 font-mono text-[11px] leading-5 text-slate-200 dark:border-slate-800">
        {!content && isFetching ? (
          <div className="p-6 text-center text-xs text-slate-400">正在编译源码…</div>
        ) : visibleLines.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">暂无匹配源码</div>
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
