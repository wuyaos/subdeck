import type { TemplateIRv1 } from '@subdeck/shared';
import { ChevronDown, ChevronRight, Code2 } from 'lucide-react';
import { useState } from 'react';
import { Card, FieldLabel, Input, Select, Switch, Textarea } from '@/components/ui/Primitives';

export function OverridesTab({
  ir,
  readOnly,
  onChange,
}: {
  ir: TemplateIRv1;
  readOnly: boolean;
  onChange: (next: TemplateIRv1) => void;
}) {
  const [mihomoOpen, setMihomoOpen] = useState(Boolean(ir.advancedOverrides.mihomoYaml));
  const [singboxOpen, setSingboxOpen] = useState(Boolean(ir.advancedOverrides.singboxJson));

  const cb = ir.clientBase;
  const ov = ir.advancedOverrides;

  return (
    <div className="space-y-5">
      {/* Client Base Settings */}
      <Card className="space-y-4 p-5">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            客户端基础运行参数
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            控制生成的 Clash Meta / Mihomo 与 Sing-box 端口、局域网共享与 TUN 行为
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <FieldLabel label="混合代理端口 (mixed-port)">
            <Input
              type="number"
              min={1024}
              max={65535}
              disabled={readOnly}
              value={cb.mixedPort}
              onChange={(e) =>
                onChange({
                  ...ir,
                  clientBase: { ...cb, mixedPort: Number(e.target.value) || 7890 },
                })
              }
            />
          </FieldLabel>

          <FieldLabel label="高级覆写合并策略">
            <Select
              disabled={readOnly}
              value={ov.mergeMode}
              onChange={(e) =>
                onChange({
                  ...ir,
                  advancedOverrides: { ...ov, mergeMode: e.target.value as 'deep' | 'shallow' },
                })
              }
            >
              <option value="deep">深度递归合并 (deep)</option>
              <option value="shallow">浅层顶层覆盖 (shallow)</option>
            </Select>
          </FieldLabel>
        </div>

        <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 dark:border-slate-800 sm:grid-cols-2 lg:grid-cols-3">
          <Switch
            disabled={readOnly}
            checked={cb.fullConfig}
            onChange={(v) => onChange({ ...ir, clientBase: { ...cb, fullConfig: v } })}
            label="输出完整配置文件 (fullConfig)"
          />
          <Switch
            disabled={readOnly}
            checked={cb.allowLan}
            onChange={(v) => onChange({ ...ir, clientBase: { ...cb, allowLan: v } })}
            label="允许局域网连接 (allow-lan)"
          />
          <Switch
            disabled={readOnly}
            checked={cb.unifiedDelay}
            onChange={(v) => onChange({ ...ir, clientBase: { ...cb, unifiedDelay: v } })}
            label="统一测速延迟 (unified-delay)"
          />
          <Switch
            disabled={readOnly}
            checked={cb.tcpConcurrent}
            onChange={(v) => onChange({ ...ir, clientBase: { ...cb, tcpConcurrent: v } })}
            label="TCP 并发连接 (tcp-concurrent)"
          />
          <Switch
            disabled={readOnly}
            checked={cb.singboxTun}
            onChange={(v) => onChange({ ...ir, clientBase: { ...cb, singboxTun: v } })}
            label="Sing-box 启用 TUN 入站"
          />
          <Switch
            disabled={readOnly}
            checked={cb.singboxClashApi}
            onChange={(v) => onChange({ ...ir, clientBase: { ...cb, singboxClashApi: v } })}
            label="Sing-box 启用 Clash API 面板"
          />
        </div>
      </Card>

      {/* Collapsible Mihomo YAML Override */}
      <Card className="overflow-hidden">
        <button
          type="button"
          onClick={() => setMihomoOpen((v) => !v)}
          className="flex w-full cursor-pointer items-center justify-between px-5 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
        >
          <div className="flex items-center gap-2">
            <Code2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Mihomo / Clash Meta YAML 逃生舱覆写
            </span>
            {ov.mihomoYaml && (
              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                已配置
              </span>
            )}
          </div>
          {mihomoOpen ? (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronRight className="h-4 w-4 text-slate-400" />
          )}
        </button>

        {mihomoOpen && (
          <div className="border-t border-slate-100 p-5 dark:border-slate-800">
            <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
              编译 Mihomo 配置后将按{' '}
              <code className="rounded bg-slate-100 px-1 dark:bg-slate-800 dark:text-slate-200">
                {ov.mergeMode}
              </code>{' '}
              模式合并此 YAML（如{' '}
              <code className="rounded bg-slate-100 px-1 dark:bg-slate-800 dark:text-slate-200">
                sniffer
              </code>
              、
              <code className="rounded bg-slate-100 px-1 dark:bg-slate-800 dark:text-slate-200">
                tun
              </code>{' '}
              等自定义字段）。
            </p>
            <Textarea
              rows={9}
              disabled={readOnly}
              value={ov.mihomoYaml ?? ''}
              onChange={(e) =>
                onChange({
                  ...ir,
                  advancedOverrides: { ...ov, mihomoYaml: e.target.value || undefined },
                })
              }
              placeholder={`# 示例:\nsniffer:\n  enable: true\n  sniff:\n    TLS:\n      ports: [443, 8443]`}
              className="font-mono text-xs"
            />
          </div>
        )}
      </Card>

      {/* Collapsible Sing-box JSON Override */}
      <Card className="overflow-hidden">
        <button
          type="button"
          onClick={() => setSingboxOpen((v) => !v)}
          className="flex w-full cursor-pointer items-center justify-between px-5 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
        >
          <div className="flex items-center gap-2">
            <Code2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Sing-box 1.12+ JSON 逃生舱覆写
            </span>
            {ov.singboxJson && (
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                已配置
              </span>
            )}
          </div>
          {singboxOpen ? (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronRight className="h-4 w-4 text-slate-400" />
          )}
        </button>

        {singboxOpen && (
          <div className="border-t border-slate-100 p-5 dark:border-slate-800">
            <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
              编译 Sing-box 1.12+ JSON 后将按{' '}
              <code className="rounded bg-slate-100 px-1 dark:bg-slate-800 dark:text-slate-200">
                {ov.mergeMode}
              </code>{' '}
              模式合并此 JSON 对象。
            </p>
            <Textarea
              rows={9}
              disabled={readOnly}
              value={ov.singboxJson ?? ''}
              onChange={(e) =>
                onChange({
                  ...ir,
                  advancedOverrides: { ...ov, singboxJson: e.target.value || undefined },
                })
              }
              placeholder={`{\n  "log": {\n    "level": "warn"\n  }\n}`}
              className="font-mono text-xs"
            />
          </div>
        )}
      </Card>
    </div>
  );
}
