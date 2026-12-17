import type { Diagnostic, DiagnosticCode } from '@subdeck/shared';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { Badge } from './ui/Primitives';

const STAGE_LABELS: Record<Diagnostic['stage'], string> = {
  parse: '解析',
  pipeline: '节点清洗',
  graph: '策略拓扑',
  compile: '目标编译',
  override: '高级覆写',
};

const CODE_COPY: Record<DiagnosticCode, { title: string; explanation: string }> = {
  SNAPSHOT_FALLBACK: {
    title: '已降级使用历史快照',
    explanation: '最新订阅拉取失败，系统已自动回退到最近一次有效快照以保证配置可用。',
  },
  PARSE_NODE_SKIPPED: {
    title: '部分节点解析跳过',
    explanation: '订阅中存在格式异常或缺少关键字段的节点条目，已跳过该条目继续处理其余节点。',
  },
  PIPELINE_ALL_NODES_FILTERED: {
    title: '节点被清洗规则全部过滤',
    explanation: '当前订阅源节点在清洗流水线中被全部排除，请检查包含/排除正则或地区筛选条件。',
  },
  BROKEN_GROUP_REF: {
    title: '策略组引用目标缺失',
    explanation: '策略组引用了不存在的组或内置策略，可能导致路由指向失效，请检查组成员配置。',
  },
  CHAIN_CYCLE_DETECTED: {
    title: '检测到链式代理环路',
    explanation: '策略组或节点的 dialer 链路存在循环依赖，可能引起死循环转发。',
  },
  CHAIN_CYCLE_BROKEN: {
    title: '链式代理环路已自动断开',
    explanation: '编译器检测到链式代理依赖环路并已安全断环，请检查前置代理设置。',
  },
  WEAK_GROUP_FOLDED: {
    title: '弱地区策略组已自动折叠',
    explanation: '该地区策略组存活节点数量低于阈值，已自动折叠并合并到兜底地区组。',
  },
  EMPTY_GROUP_PRUNED: {
    title: '空策略组已自动裁剪',
    explanation: '当前订阅源中没有匹配该策略组的节点，已安全裁剪该空组以避免客户端报错。',
  },
  EMPTY_GROUP_FALLBACK_DIRECT: {
    title: '空策略组已回退为直连',
    explanation: '策略组过滤后没有可用成员，已自动填充 DIRECT 兜底确保规则可正常匹配。',
  },
  NODE_PROTOCOL_UNSUPPORTED: {
    title: '节点协议不被目标端支持',
    explanation: '部分节点使用的传输协议或加密参数在当前目标客户端中不受支持，已自动忽略。',
  },
  DIALER_PROTOCOL_CAVEAT: {
    title: '链式代理协议兼容提醒',
    explanation: '当前链式前置代理在目标客户端上存在协议兼容限制，建议验证实际连通性。',
  },
  SINGBOX_GROUP_TYPE_DEGRADED: {
    title: '策略组类型兼容降级',
    explanation: 'Sing-box 原生不支持该策略组类型（如负载均衡），已自动降级为兼容模式。',
  },
  SINGBOX_RULE_UNSUPPORTED: {
    title: '规则类型不被 Sing-box 支持',
    explanation: '部分自定义规则类型无法直接映射到 Sing-box 规则格式，已在编译产物中跳过。',
  },
  SINGBOX_RULESET_MISSING: {
    title: 'Sing-box 规则集映射缺失',
    explanation: '该规则集尚未配置 Sing-box 对应的 .srs/.json 地址，已跳过或需手动补充。',
  },
  CAPABILITY_DOWNGRADE: {
    title: '客户端能力降级',
    explanation: '目标客户端不支持高级链式代理、Anti-Leak DNS 或部分规则集特性，已自动简化输出。',
  },
  OVERRIDE_PARSE_ERROR: {
    title: '高级覆写解析失败',
    explanation: '高级 YAML/JSON 覆写片段语法存在错误，未能应用覆写内容，请检查格式。',
  },
  PORT_BINDING_CONFLICT: {
    title: '多端口绑定冲突',
    explanation: '新增监听端口与主端口或其他已启用端口重复，已自动跳过冲突条目。',
  },
  PORT_BINDINGS_UNSUPPORTED: {
    title: '客户端不支持多端口分流',
    explanation: '当前目标客户端不支持多入站端口绑定，已忽略 portBindings 配置。',
  },
  QUALITY_FILTER_DEGRADED: {
    title: '质量过滤已自动软降级防空组',
    explanation:
      '严格质量条件（如家宽/风险分/解锁）命中节点数低于保底阈值，编译器已逐级放宽条件以确保策略组不断网。',
  },
  POOL_QUALITY_MISSING_HEALTH: {
    title: '高纯净节点池缺少体检数据',
    explanation:
      '订阅节点缺少探测写入的 ISP 属性（ispType），高纯净池已严格剔除这些节点（自建节点仍保留）；请运行测活或通过 /api/probes/ingest 上报采集结果。',
  },
};

export function DiagnosticPanel({
  diagnostics,
  emptyLabel = '校验通过，无错误或告警',
  compact = false,
}: {
  diagnostics: Diagnostic[];
  emptyLabel?: string;
  compact?: boolean;
}) {
  if (diagnostics.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <span>{emptyLabel}</span>
      </div>
    );
  }

  const errors = diagnostics.filter((d) => d.severity === 'error');
  const warns = diagnostics.filter((d) => d.severity === 'warn');
  const infos = diagnostics.filter((d) => d.severity === 'info');

  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
        <span>编译与校验诊断 ({diagnostics.length})</span>
        {errors.length > 0 && <Badge tone="rose">错误 {errors.length}</Badge>}
        {warns.length > 0 && <Badge tone="amber">警告 {warns.length}</Badge>}
        {infos.length > 0 && <Badge tone="sky">提示 {infos.length}</Badge>}
      </div>

      <div className={`space-y-1.5 ${compact ? 'max-h-52 overflow-y-auto pr-1' : ''}`}>
        {diagnostics.map((d, idx) => {
          const isErr = d.severity === 'error';
          const isWarn = d.severity === 'warn';
          const Icon = isErr ? AlertCircle : isWarn ? AlertTriangle : Info;
          const rowCls = isErr
            ? 'border-rose-200 bg-rose-50/70 text-rose-950 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-200'
            : isWarn
              ? 'border-amber-200 bg-amber-50/70 text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200'
              : 'border-sky-200 bg-sky-50/60 text-sky-950 dark:border-sky-800/60 dark:bg-sky-950/40 dark:text-sky-200';
          const iconCls = isErr
            ? 'text-rose-600 dark:text-rose-400'
            : isWarn
              ? 'text-amber-600 dark:text-amber-400'
              : 'text-sky-600 dark:text-sky-400';

          const meta = CODE_COPY[d.code];

          return (
            <div
              key={`${d.code}-${idx}`}
              className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 text-xs ${rowCls}`}
            >
              <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${iconCls}`} />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold">{meta?.title ?? d.code}</span>
                  <span className="rounded bg-black/5 px-1.5 py-0.5 text-[10px] dark:bg-white/10">
                    {STAGE_LABELS[d.stage] ?? d.stage}
                  </span>
                  <span className="rounded border border-black/10 px-1.5 py-0.5 font-mono text-[10px] opacity-70 dark:border-white/15">
                    {d.code}
                  </span>
                  {d.entityId && (
                    <span className="font-mono text-[10px] opacity-75">#{d.entityId}</span>
                  )}
                </div>
                {meta?.explanation && (
                  <p className="text-[11px] leading-relaxed opacity-85">{meta.explanation}</p>
                )}
                {d.message && (
                  <p className="rounded bg-black/4 px-2 py-1 font-mono text-[11px] leading-relaxed opacity-90 dark:bg-black/25">
                    {d.message}
                  </p>
                )}
                {d.hint && <p className="text-[11px] opacity-80">建议: {d.hint}</p>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
