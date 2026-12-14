import type { ProbePluginInfo } from '@subdeck/shared/models';
import { claudePlugin } from './ai/claude';
import { copilotPlugin } from './ai/copilot';
import { geminiPlugin } from './ai/gemini';
import { openaiPlugin } from './ai/openai';
import { cfTracePlugin } from './cf/cf-trace';
import { cnRedirectPlugin } from './cf/cn-redirect';
import { tmdbPlugin } from './scrape/tmdb';
import { xTwitterPlugin } from './scrape/x-twitter';
import { disneyPlugin } from './streaming-global/disney';
import { netflixPlugin } from './streaming-global/netflix';
import { tiktokPlugin } from './streaming-global/tiktok';
import { youtubePlugin } from './streaming-global/youtube';
import { abemaPlugin } from './streaming-regional/abema';
import { bahamutPlugin } from './streaming-regional/bahamut';
import { bilibiliHmtPlugin } from './streaming-regional/bilibili-hmt';
import { dmmPlugin } from './streaming-regional/dmm';
import type { CatalogPluginId, ProbePlugin } from './types';

/**
 * 插件实例注册表（按原 PROBE_PLUGINS 顺序）。
 * 元数据（id / name / category / badge / defaultEnabled / onlyRegions）必须与
 * `@subdeck/shared` 的 `PROBE_PLUGIN_CATALOG` 逐项一致，由 test/architecture.test.ts 守卫。
 */
export const PROBE_PLUGINS = [
  // 1. CF Geo & Exit IP
  cfTracePlugin,
  cnRedirectPlugin,

  // 2. AI Unlock
  openaiPlugin,
  claudePlugin,
  geminiPlugin,
  copilotPlugin,

  // 3. International Streaming
  netflixPlugin,
  disneyPlugin,
  youtubePlugin,
  tiktokPlugin,

  // 4. Regional Streaming (onlyRegions auto-skip for US/EU nodes!)
  bilibiliHmtPlugin,
  bahamutPlugin,
  abemaPlugin,
  dmmPlugin,

  // 5. Scrape / Anti-Bot
  xTwitterPlugin,
  tmdbPlugin,
] as const satisfies readonly ProbePlugin[];

export const PROBE_PLUGIN_INFOS: Array<ProbePluginInfo & { id: CatalogPluginId }> =
  PROBE_PLUGINS.map((p) => ({
    id: p.id,
    name: p.name,
    category: p.category,
    badge: p.badge,
    defaultEnabled: p.defaultEnabled,
    ...(p.onlyRegions ? { onlyRegions: p.onlyRegions } : {}),
  }));
