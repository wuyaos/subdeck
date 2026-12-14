import { useState } from 'react';
import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import type {
  PortBinding,
  PortBindingProtocol,
  PortBindingRoutingMode,
  TargetRef,
  TemplateIRv1,
} from '@subdeck/shared';
import { Badge, Button, Input, Select } from '@/components/ui/Primitives';
import { parseTargetRef, serializeTargetRef } from '../strategy-utils';

interface TargetOption {
  value: string;
  label: string;
}

export function PortBindingsSection({
  ir,
  readOnly,
  targetOptions,
  onChange,
}: {
  ir: TemplateIRv1;
  readOnly: boolean;
  targetOptions: readonly TargetOption[];
  onChange: (next: TemplateIRv1) => void;
}) {
  const portBindings = ir.portBindings ?? [];
  const [portBindingsOpen, setPortBindingsOpen] = useState(portBindings.length > 0);

  const handleAddPortBinding = (mode: PortBindingRoutingMode = 'direct-proxy') => {
    const usedPorts = new Set<number>([
      ir.clientBase.mixedPort,
      ...portBindings.map((b) => b.port),
    ]);
    let nextPort = mode === 'sub-rules' ? 17890 : 27890;
    while (usedPorts.has(nextPort) && nextPort < 65535) nextPort += 1;

    const defaultGroup = ir.groups.find((g) => g.id === 'ai') ?? ir.groups[0];
    const defaultTarget: TargetRef = defaultGroup
      ? { kind: 'group', groupId: defaultGroup.id }
      : { kind: 'builtin', target: 'DIRECT' };

    const newBinding: PortBinding = {
      id: `pb-${Date.now().toString(36)}`,
      name: mode === 'sub-rules' ? `${nextPort} 独立分流` : `${nextPort} 直通节点`,
      enabled: true,
      protocol: 'mixed',
      port: nextPort,
      routingMode: mode,
      target: defaultTarget,
      bypassLanAndCn: mode === 'sub-rules',
      ruleMappings: [],
    };
    onChange({ ...ir, portBindings: [...portBindings, newBinding] });
    setPortBindingsOpen(true);
  };

  const handleUpdatePortBinding = (id: string, patch: Partial<PortBinding>) => {
    onChange({
      ...ir,
      portBindings: portBindings.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    });
  };

  const handleRemovePortBinding = (id: string) => {
    onChange({
      ...ir,
      portBindings: portBindings.filter((b) => b.id !== id),
    });
  };

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <button
          type="button"
          className="flex items-center gap-2 text-left text-sm font-semibold text-slate-900 dark:text-slate-100"
          onClick={() => setPortBindingsOpen((v) => !v)}
        >
          {portBindingsOpen ? (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronRight className="h-4 w-4 text-slate-400" />
          )}
          <span>多端口分流（Port Bindings）</span>
          <Badge tone={portBindings.length > 0 ? 'emerald' : 'neutral'}>
            {portBindings.length}
          </Badge>
        </button>
        {!readOnly && (
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleAddPortBinding('sub-rules')}
            >
              <Plus className="h-3.5 w-3.5" /> 独立分流端口
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleAddPortBinding('direct-proxy')}
            >
              <Plus className="h-3.5 w-3.5" /> 纯直通端口
            </Button>
          </div>
        )}
      </div>

      {portBindingsOpen && (
        <div className="space-y-3 border-t border-slate-100 px-4 py-3 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            支持 Mihomo（<code className="font-mono">listeners</code> +{' '}
            <code className="font-mono">sub-rules</code>）与 Sing-box（
            <code className="font-mono">inbounds</code>）。主端口（
            {ir.clientBase.mixedPort}）保持原有规则不变；新增端口可设为「独立子规则」或「纯直通节点」。
          </p>

          {portBindings.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400 dark:border-slate-800">
              暂未配置额外监听端口，点击右上角添加（如 17890 AI 分流 / 27890 纯直通）。
            </div>
          ) : (
            <div className="space-y-2.5">
              {portBindings.map((binding) => (
                <div
                  key={binding.id}
                  className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/40"
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <div className="sm:col-span-3">
                      <Input
                        value={binding.name}
                        disabled={readOnly}
                        placeholder="端口名称"
                        onChange={(e) =>
                          handleUpdatePortBinding(binding.id, { name: e.target.value })
                        }
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Input
                        type="number"
                        min={1}
                        max={65535}
                        value={binding.port}
                        disabled={readOnly}
                        onChange={(e) => {
                          const parsed = Number.parseInt(e.target.value, 10);
                          if (!Number.isNaN(parsed)) {
                            handleUpdatePortBinding(binding.id, { port: parsed });
                          }
                        }}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Select
                        value={binding.protocol}
                        disabled={readOnly}
                        onChange={(e) =>
                          handleUpdatePortBinding(binding.id, {
                            protocol: e.target.value as PortBindingProtocol,
                          })
                        }
                      >
                        <option value="mixed">mixed</option>
                        <option value="http">http</option>
                        <option value="socks">socks</option>
                      </Select>
                    </div>
                    <div className="sm:col-span-2">
                      <Select
                        value={binding.routingMode}
                        disabled={readOnly}
                        onChange={(e) =>
                          handleUpdatePortBinding(binding.id, {
                            routingMode: e.target.value as PortBindingRoutingMode,
                          })
                        }
                      >
                        <option value="direct-proxy">纯直通节点</option>
                        <option value="sub-rules">独立子规则</option>
                      </Select>
                    </div>
                    <div className="sm:col-span-3">
                      <Select
                        value={serializeTargetRef(binding.target)}
                        disabled={readOnly}
                        onChange={(e) =>
                          handleUpdatePortBinding(binding.id, {
                            target: parseTargetRef(e.target.value),
                          })
                        }
                      >
                        {targetOptions.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <div className="flex items-center gap-4">
                      <label className="inline-flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={binding.enabled}
                          disabled={readOnly}
                          onChange={(e) =>
                            handleUpdatePortBinding(binding.id, { enabled: e.target.checked })
                          }
                        />
                        <span>启用</span>
                      </label>
                      {binding.routingMode === 'sub-rules' && (
                        <label className="inline-flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={binding.bypassLanAndCn}
                            disabled={readOnly}
                            onChange={(e) =>
                              handleUpdatePortBinding(binding.id, {
                                bypassLanAndCn: e.target.checked,
                              })
                            }
                          />
                          <span>内网及国内直连</span>
                        </label>
                      )}
                    </div>
                    {!readOnly && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleRemovePortBinding(binding.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
