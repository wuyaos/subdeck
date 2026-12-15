import type { PlatformFilter, SimulateRouteResponse, TemplateIRv1 } from '@subdeck/shared';
import { ArrowRight, CheckCircle2, Play, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { Badge, Button, Input, Select } from '@/components/ui/Primitives';

export function InlineRouteSimulator({
  ir,
  onSimulated,
}: {
  ir: TemplateIRv1;
  onSimulated?: (res: SimulateRouteResponse | null) => void;
}) {
  const [input, setInput] = useState('');
  const [portId, setPortId] = useState('main');
  const [platform, setPlatform] = useState<PlatformFilter>('desktop');
  const [result, setResult] = useState<SimulateRouteResponse | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [isRecomputing, setIsRecomputing] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const reqSeqRef = useRef(0);
  const hasSimulatedRef = useRef(false);
  const inputRef = useRef(input);
  const onSimulatedRef = useRef(onSimulated);
  inputRef.current = input;
  onSimulatedRef.current = onSimulated;

  const executeSimulate = (trimmedInput: string, seq: number, isAuto: boolean) => {
    setIsPending(true);
    setIsRecomputing(isAuto);
    setSimError(null);
    void api
      .simulateRoute({ ir, input: trimmedInput, portId, platform })
      .then((res) => {
        if (seq !== reqSeqRef.current) return;
        hasSimulatedRef.current = true;
        setResult(res);
        onSimulatedRef.current?.(res);
      })
      .catch((err) => {
        if (seq !== reqSeqRef.current) return;
        setSimError(err instanceof Error ? err.message : '未知错误');
      })
      .finally(() => {
        if (seq !== reqSeqRef.current) return;
        setIsPending(false);
        setIsRecomputing(false);
      });
  };

  const handleRun = () => {
    const trimmed = input.trim();
    if (!trimmed) return;
    const seq = ++reqSeqRef.current;
    executeSimulate(trimmed, seq, false);
  };

  useEffect(() => {
    const trimmed = inputRef.current.trim();
    if (!hasSimulatedRef.current || trimmed.length === 0) return;
    const seq = ++reqSeqRef.current;
    setIsRecomputing(true);
    const timer = window.setTimeout(() => {
      executeSimulate(trimmed, seq, true);
    }, 250);
    return () => window.clearTimeout(timer);
    // 仅在模板 IR / 端口 / 平台变更时自动防抖重算已模拟的输入
    // biome-ignore lint/correctness/useExhaustiveDependencies: executeSimulate reads latest props directly per render
  }, [ir, portId, platform]);

  const activePorts = (ir.portBindings ?? []).filter((b) => b.enabled);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
          <Search className="h-3.5 w-3.5 text-indigo-500" />
          分流模拟
        </div>
        <div className="min-w-[200px] flex-1">
          <Input
            value={input}
            onChange={(e) => {
              const next = e.target.value;
              if (!next.trim()) {
                hasSimulatedRef.current = false;
                reqSeqRef.current += 1;
                setIsPending(false);
                setIsRecomputing(false);
              }
              setInput(next);
            }}
            onKeyDown={(e) => e.key === 'Enter' && handleRun()}
            placeholder="输入域名 / IP / 进程名，如 open.bigmodel.cn、192.168.1.1、node.exe"
            className="h-8 text-xs"
          />
        </div>
        <Select
          value={portId}
          onChange={(e) => setPortId(e.target.value)}
          className="h-8 w-auto min-w-[120px] text-xs"
        >
          <option value="main">主端口 ({ir.clientBase.mixedPort})</option>
          {activePorts.map((b) => (
            <option key={b.id} value={b.id}>
              {b.port} · {b.name}
            </option>
          ))}
        </Select>
        <Select
          value={platform}
          onChange={(e) => setPlatform(e.target.value as PlatformFilter)}
          className="h-8 w-auto text-xs"
        >
          <option value="desktop">桌面端</option>
          <option value="router">软路由</option>
          <option value="mobile">移动端</option>
          <option value="all">全端</option>
        </Select>
        <Button size="sm" onClick={handleRun} loading={isPending} disabled={!input.trim()}>
          <Play className="h-3.5 w-3.5" />
          检测命中
        </Button>
        {isRecomputing && (
          <span className="text-[11px] text-indigo-500 dark:text-indigo-400">重算中…</span>
        )}
        {result && (
          <button
            type="button"
            onClick={() => {
              hasSimulatedRef.current = false;
              reqSeqRef.current += 1;
              setIsPending(false);
              setIsRecomputing(false);
              setSimError(null);
              setResult(null);
              onSimulated?.(null);
            }}
            className="cursor-pointer rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
            title="清除模拟结果"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {simError && (
        <div className="mt-2 text-xs text-rose-600 dark:text-rose-400">模拟失败：{simError}</div>
      )}

      {result && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs dark:border-emerald-800/60 dark:bg-emerald-950/30">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <Badge tone="indigo">
            {result.matchSource === 'custom-rule'
              ? '自定义规则'
              : result.matchSource === 'ruleset'
                ? `规则集 ${result.ruleSetName ?? result.ruleSetId ?? ''}`
                : result.matchSource === 'port-direct-proxy'
                  ? '纯代理端口直通'
                  : result.matchSource === 'port-bypass'
                    ? '端口本地/国内直连'
                    : '兜底 MATCH'}
          </Badge>
          <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-slate-900 dark:text-slate-200">
            {result.matchedLine}
          </code>
          <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
          <Badge
            tone={
              result.targetName === 'DIRECT'
                ? 'emerald'
                : result.targetName.includes('REJECT')
                  ? 'rose'
                  : 'indigo'
            }
          >
            {result.targetName}
          </Badge>
        </div>
      )}
    </div>
  );
}
