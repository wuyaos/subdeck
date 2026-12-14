import type { PlatformFilter, SimulateRouteResponse, TemplateIRv1 } from '@subdeck/shared';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, Play, Search, X } from 'lucide-react';
import { useState } from 'react';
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

  const simMutation = useMutation({
    mutationFn: () =>
      api.simulateRoute({
        ir,
        input: input.trim(),
        portId,
        platform,
      }),
    onSuccess: (res) => {
      setResult(res);
      onSimulated?.(res);
    },
  });

  const handleRun = () => {
    if (!input.trim()) return;
    simMutation.mutate();
  };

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
            onChange={(e) => setInput(e.target.value)}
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
        <Button
          size="sm"
          onClick={handleRun}
          loading={simMutation.isPending}
          disabled={!input.trim()}
        >
          <Play className="h-3.5 w-3.5" />
          检测命中
        </Button>
        {result && (
          <button
            type="button"
            onClick={() => {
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

      {simMutation.isError && (
        <div className="mt-2 text-xs text-rose-600 dark:text-rose-400">
          模拟失败：{simMutation.error instanceof Error ? simMutation.error.message : '未知错误'}
        </div>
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
