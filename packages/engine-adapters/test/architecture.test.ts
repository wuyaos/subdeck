import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { DEFAULT_PROBE_PLUGIN_IDS, PROBE_PLUGIN_CATALOG } from '@subdeck/shared';
import { describe, expect, it } from 'vitest';
import { PROBE_PLUGINS } from '../src/probe/plugins/registry';

const REPO_ROOT = join(__dirname, '..', '..', '..');

function listTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules' || entry === 'dist') continue;
      out.push(...listTsFiles(full));
    } else if (/\.ts$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

describe('probe registry 与 catalog 一致', () => {
  const registryIds = PROBE_PLUGINS.map((p) => p.id).sort();
  const catalogIds = PROBE_PLUGIN_CATALOG.map((p) => p.id).sort();

  it('注册表 ID 集合与 PROBE_PLUGIN_CATALOG 100% 一致', () => {
    expect(registryIds).toEqual(catalogIds);
    expect(new Set(registryIds).size).toBe(registryIds.length);
  });

  it('注册表中每个插件的 name / category / badge 与 catalog 同名字段一致', () => {
    const byId = new Map(PROBE_PLUGIN_CATALOG.map((p) => [p.id, p]));
    for (const plugin of PROBE_PLUGINS) {
      const meta = byId.get(plugin.id);
      expect(meta, `plugin ${plugin.id} missing in catalog`).toBeDefined();
      expect(plugin.name).toBe(meta?.name);
      expect(plugin.category).toBe(meta?.category);
      expect(plugin.badge).toBe(meta?.badge);
    }
  });

  it('注册表 defaultEnabled 与 catalog 一致，DEFAULT_PROBE_PLUGIN_IDS 全部可解析', () => {
    // shared 的 ProbePluginId 经 `as [string, ...string[]]` 拓宽为 string，这里显式放宽 Map 键类型
    const byId = new Map<string, (typeof PROBE_PLUGINS)[number]>(
      PROBE_PLUGINS.map((p) => [p.id, p]),
    );
    for (const plugin of PROBE_PLUGINS) {
      const meta = PROBE_PLUGIN_CATALOG.find((p) => p.id === plugin.id);
      expect(Boolean(plugin.defaultEnabled)).toBe(Boolean(meta?.defaultEnabled));
    }
    for (const id of DEFAULT_PROBE_PLUGIN_IDS) expect(byId.has(id)).toBe(true);
  });
});

describe('engine-adapters 自身边界', () => {
  it('不依赖 @subdeck/db / @subdeck/api（ip_cache 通过 IpCachePort 注入）', () => {
    const offenders = listTsFiles(join(REPO_ROOT, 'packages/engine-adapters/src')).filter((f) =>
      /@subdeck\/(db|api)/.test(readFileSync(f, 'utf8')),
    );
    expect(offenders.map((f) => relative(REPO_ROOT, f))).toEqual([]);
    const manifest = JSON.parse(
      readFileSync(join(REPO_ROOT, 'packages/engine-adapters/package.json'), 'utf8'),
    ) as { dependencies?: Record<string, string> };
    expect(
      Object.keys(manifest.dependencies ?? {}).filter((n) =>
        /@subdeck\/(db|api)|better-sqlite3/.test(n),
      ),
    ).toEqual([]);
  });
});
