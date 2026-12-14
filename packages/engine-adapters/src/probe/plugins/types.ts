import type { PROBE_PLUGIN_CATALOG } from '@subdeck/shared';
import type { CfStatus, ProbeCheckResult, ProbePluginInfo } from '@subdeck/shared/models';

/** catalog 中声明的插件 id 字面量联合；注册表实例的 `id` 必须落在此集合内。 */
export type CatalogPluginId = (typeof PROBE_PLUGIN_CATALOG)[number]['id'];

export interface ProbePluginContext {
  proxyFetch: (url: string, init?: RequestInit) => Promise<Response>;
  timeoutMs: number;
  exitIp?: string | null;
  exitRegion?: string | null;
  cfRegion?: string | null;
}

export interface ProbePluginExecutionResult {
  check?: ProbeCheckResult;
  exitIp?: string | null;
  exitRegion?: string | null;
  cfStatus?: CfStatus | null;
  cfRegion?: string | null;
  cnRedirect?: boolean;
}

export interface ProbePlugin extends ProbePluginInfo {
  run(ctx: ProbePluginContext): Promise<ProbePluginExecutionResult>;
}

/**
 * Declare a plugin while narrowing its `id` to the catalog literal
 * (`ProbePluginInfo.id` is a plain `string`, which would otherwise widen).
 */
export function definePlugin<ID extends CatalogPluginId>(
  plugin: ProbePlugin & { id: ID },
): ProbePlugin & { id: ID } {
  return plugin;
}
