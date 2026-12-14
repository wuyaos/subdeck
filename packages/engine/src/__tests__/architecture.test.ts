import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  DEFAULT_PROBE_PLUGIN_IDS,
  PLATFORM_ROLE_IDS,
  PLATFORM_ROLES,
  PlatformFilterSchema,
  PROBE_DIMENSION_ORDER,
  PROBE_DIMENSIONS,
  PROBE_PLUGIN_CATALOG,
  ProbeCategorySchema,
  ProbePluginInfoSchema,
} from '@subdeck/shared';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = join(__dirname, '..', '..', '..', '..');

function listTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules' || entry === 'dist' || entry === '__tests__') continue;
      out.push(...listTsFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry) && !/\.d\.ts$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

function sourceOf(relPath: string): string {
  return readFileSync(join(REPO_ROOT, relPath), 'utf8');
}

const NODE_IMPORT_RE = /(?:from\s*|import\s*\(\s*|require\s*\(\s*)['"]node:/;

describe('architecture: 纯 TS 包零 node:* 依赖', () => {
  const purePackages = ['packages/shared/src', 'packages/engine/src'];

  for (const pkg of purePackages) {
    it(`${pkg} 不包含任何 node:* 导入`, () => {
      const offenders = listTsFiles(join(REPO_ROOT, pkg)).filter((f) =>
        NODE_IMPORT_RE.test(readFileSync(f, 'utf8')),
      );
      expect(offenders.map((f) => relative(REPO_ROOT, f))).toEqual([]);
    });
  }

  it('packages/shared/package.json 与 packages/engine/package.json 不声明 Node 专属依赖', () => {
    for (const pkg of ['packages/shared/package.json', 'packages/engine/package.json']) {
      const manifest = JSON.parse(sourceOf(pkg)) as { dependencies?: Record<string, string> };
      const names = Object.keys(manifest.dependencies ?? {});
      expect(
        names.filter((n) => /better-sqlite3|drizzle|engine-adapters|@subdeck\/db/.test(n)),
      ).toEqual([]);
    }
  });
});

describe('architecture: Workers 与前端不得越界', () => {
  const FORBIDDEN = [/@subdeck\/engine-adapters/, /better-sqlite3/, /node:child_process/];

  for (const pkg of ['apps/server-cf/src', 'apps/web/src']) {
    it(`${pkg} 不引入 engine-adapters / better-sqlite3 / child_process`, () => {
      const offenders: string[] = [];
      for (const file of listTsFiles(join(REPO_ROOT, pkg))) {
        const text = readFileSync(file, 'utf8');
        if (FORBIDDEN.some((re) => re.test(text))) offenders.push(relative(REPO_ROOT, file));
      }
      expect(offenders).toEqual([]);
    });
  }

  it('@subdeck/api 不直接依赖 @subdeck/engine-adapters（通过 ProbeAdapter 接口解耦）', () => {
    const manifest = JSON.parse(sourceOf('packages/api/package.json')) as {
      dependencies?: Record<string, string>;
    };
    expect(Object.keys(manifest.dependencies ?? {})).not.toContain('@subdeck/engine-adapters');
    const offenders = listTsFiles(join(REPO_ROOT, 'packages/api/src')).filter((f) =>
      /@subdeck\/engine-adapters/.test(readFileSync(f, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});

describe('catalog: 探测插件与维度单一事实源', () => {
  it('PROBE_PLUGIN_CATALOG 的 id 唯一且全部符合 ProbePluginInfoSchema', () => {
    const ids = PROBE_PLUGIN_CATALOG.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const plugin of PROBE_PLUGIN_CATALOG) {
      expect(ProbePluginInfoSchema.safeParse(plugin).success).toBe(true);
    }
  });

  it('每个插件的 category 都是已声明的维度；除 ip_purity（引擎统一查询、无独立插件）外每个维度都有插件', () => {
    const dimensionIds = new Set<string>(PROBE_DIMENSIONS.map((d) => d.id));
    for (const plugin of PROBE_PLUGIN_CATALOG) {
      expect(dimensionIds.has(plugin.category)).toBe(true);
      expect(ProbeCategorySchema.safeParse(plugin.category).success).toBe(true);
    }
    const covered = new Set<string>(PROBE_PLUGIN_CATALOG.map((p) => p.category));
    covered.add('ip_purity');
    expect([...covered].sort()).toEqual([...dimensionIds].sort());
  });

  it('PROBE_DIMENSION_ORDER 与 PROBE_DIMENSIONS 顺序一致且维度 id 唯一', () => {
    expect(PROBE_DIMENSION_ORDER).toEqual(PROBE_DIMENSIONS.map((d) => d.id));
    expect(new Set(PROBE_DIMENSION_ORDER).size).toBe(PROBE_DIMENSIONS.length);
    expect(PROBE_DIMENSIONS).toHaveLength(6);
  });

  it('DEFAULT_PROBE_PLUGIN_IDS 是 catalog 的子集且等于 defaultEnabled 插件集合', () => {
    const ids = new Set<string>(PROBE_PLUGIN_CATALOG.map((p) => p.id));
    for (const id of DEFAULT_PROBE_PLUGIN_IDS) expect(ids.has(id)).toBe(true);
    const enabled = PROBE_PLUGIN_CATALOG.filter((p) => p.defaultEnabled).map((p) => p.id);
    expect([...DEFAULT_PROBE_PLUGIN_IDS].sort()).toEqual(enabled.sort());
  });
});

describe('catalog: 平台角色单一事实源', () => {
  it('PLATFORM_ROLES 的 id 集合与 PlatformFilterSchema 取值一致', () => {
    expect([...PLATFORM_ROLE_IDS].sort()).toEqual([...PlatformFilterSchema.options].sort());
    expect(new Set(PLATFORM_ROLE_IDS).size).toBe(PLATFORM_ROLES.length);
  });

  it('PLATFORM_ROLES 包含 auto / router / desktop / mobile / all 且带中文标签', () => {
    for (const id of ['auto', 'router', 'desktop', 'mobile', 'all']) {
      const role = PLATFORM_ROLES.find((r) => r.id === id);
      expect(role?.label).toBeTruthy();
      expect(role?.description).toBeTruthy();
    }
  });
});
