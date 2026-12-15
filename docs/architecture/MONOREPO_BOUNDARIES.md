# SubDeck Monorepo 依赖边界与目录规范（v2.1）

> 实施方案：`docs/plans/V2_1_ARCHITECTURE_AND_POLISH_PLAN.md`。本文只记录代码无法自我说明的边界意图与取舍；包内文件清单以各包 `package.json` 与 `index.ts` 为准。

## 1. 分层与依赖方向

```
@subdeck/shared   纯 TS：IR / Schema / Catalog / Logger（浏览器、Workers、Node、Vitest 沙盒均可加载）
      ▲
@subdeck/engine   纯 TS：规则编译、节点管道、解析器；只依赖 shared
      ▲                                    ▲
@subdeck/db  (drizzle + better-sqlite3 / D1)   @subdeck/engine-adapters  (mihomo 子进程、端口、探测插件)
      ▲                                    │
@subdeck/api  (hono 路由 + 服务；通过 ProbeAdapter 接口解耦探测实现，不直接依赖 engine-adapters)
      ▲
apps/server-node (better-sqlite3 + croner + engine-adapters 探测实现)
apps/server-cf   (D1；禁止 engine-adapters / better-sqlite3)
apps/web         (Vite；禁止 engine-adapters / better-sqlite3)
```

允许的依赖方向只能自上而下（上层依赖下层）。`@subdeck/api` 与 `@subdeck/engine-adapters` 之间**没有**直接依赖：`api` 只声明 `ProbeAdapter` 接口，由 `apps/server-node` 在启动时把 `runManagedProbe` 绑定进去，这样 Cloudflare 端可以注入空实现而不携带 Node 探测代码。

## 2. 硬性红线（由 `biome.json` 的 `noRestrictedImports` 与 `architecture.test.ts` 双重守护）

| 范围                                         | 禁止引入                                                                   | 原因                                                       |
| -------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `packages/shared/src`、`packages/engine/src` | 任何 `node:*`、`better-sqlite3`、`@subdeck/db`、`@subdeck/engine-adapters` | 必须能被浏览器沙盒（`runNodePipeline`）与 Workers 直接加载 |
| `apps/server-cf/src`、`apps/web/src`         | `@subdeck/engine-adapters`、`better-sqlite3`                               | Workers / 浏览器无法承载 Node 子进程与原生 SQLite 绑定     |

- Lint 护栏：`pnpm lint`（根目录 `biome.json`，实际安装 `@biomejs/biome` 2.x：用 `overrides[].includes` + `preset` 语法，与方案 3.1 节示例的 1.9.4 写法不同但规则等价）。`apps/web/src` 额外把 `noArrayIndexKey` / `useExhaustiveDependencies` 等 a11y / hooks 规则降为 `warn`，强度低于其余包，收紧前不要参照 web 的告警数判断全仓健康度。
- 测试护栏：`packages/engine/src/__tests__/architecture.test.ts` 扫描源码文本，断言 shared / engine 零 `node:*` 引用、server-cf / web 零越界导入，并对 `packages/*/src`、`apps/*/src` 下全部非测试 `.ts` / `.tsx` 执行第 4 节的行数预算（排除 `*.test.ts(x)`、`__tests__/**`、`__fixtures__/**`；不在任何预算规则内的文件同样判失败，新增目录必须先归类）；`packages/engine-adapters/test/architecture.test.ts` 断言 `PROBE_PLUGIN_CATALOG` 与后端插件注册表 ID 集合 100% 一致。
- 注册表校验放在 `engine-adapters` 而不是方案原文的 `engine/test`：`packages/engine/tsconfig.json` 设了 `rootDir: "."`，从 engine 的测试相对导入 engine-adapters 会触发 `TS6059`；该断言本就只关心 engine-adapters 自身的注册表，放在被守护的包内更直接。

## 3. 单一事实源（Catalog）

- `packages/shared/src/catalog/probe-plugins.ts`：`PROBE_PLUGIN_CATALOG`（16 个插件 id / name / category / badge / defaultEnabled / onlyRegions）、`PROBE_DIMENSIONS`（6 大维度：`ai`、`cf_geo`、`ip_purity`、`streaming`、`regional`、`scrape`）、`DEFAULT_PROBE_PLUGIN_IDS`。
  - 维度 id 沿用 v2 已落盘的 `ProbeCategorySchema` 取值（`node_health.checks` 与前端筛选依赖），不做重命名；`ip_purity` 没有独立插件，IP 纯净度由引擎对全部存活节点统一查询。
  - 字段名沿用既有 `ProbePluginInfoSchema`（`id` / `name` / `category` / `badge` / `defaultEnabled` / `onlyRegions`），不是方案 3.3 节示例的 `label` / `dimension` / `shortBadge`；以后端已落盘的字典为准，不要再造第二套字段。
  - 新增 / 删除插件必须先改 catalog，再改注册表；否则 `architecture.test.ts` 失败。
- `packages/shared/src/catalog/platforms.ts`：`PLATFORM_ROLES`（`auto` / `router` / `desktop` / `mobile` / `all`），与 `ir/schema.ts` 的 `PlatformFilterSchema` 取值一致。
- `packages/shared/src/schemas/probe.schema.ts`、`alert.schema.ts`：跨端共享的请求 / 响应 / SSE 帧 Zod schema。
- `packages/shared/src/utils/logger.ts`：零 `node:*` 的结构化日志，宿主通过 `setLoggerSink` 重定向。

## 4. 单文件行数预算

`architecture.test.ts` 强制的硬上限（按声明顺序取第一条命中规则；超限时 `pnpm test` 直接失败并打印 `路径: 实际行数 > 上限`）：

| 范围                                        | 硬上限（行） |
| ------------------------------------------- | ------------ |
| `packages/api/src/routes/**`                | 200          |
| `packages/shared/src/presets/**`（静态预设数据分片） | 400          |
| `packages/*/src/**/*.ts`（其余业务源码）     | 350          |
| `apps/web/src/**/*.tsx`                     | 320          |
| `apps/web/src/**/*.ts`                      | 280          |
| `apps/server-node/src/**`、`apps/server-cf/src/**`（`.ts`） | 300          |

方案 1.2 节的设计目标仍比硬上限低一档（服务与探测模块 350、Repository 320、前端组件 300、前端 Hooks 260）：硬上限是“不得再增长”的门禁，不是拆分的目标线；新代码按目标线写，存量文件允许在目标线与硬上限之间，但不得突破硬上限。

超限的处理方式是继续按职责拆分（路由 → 服务 → repository；组件 → hooks + 子组件），而不是提高上限。

## 5. 目录约定

- `packages/db/src/repositories/{sources,templates,profiles,health,settings}.repo.ts`：按领域的纯函数，首参为 Drizzle 实例；`SubDeckStore` 门面只做一行委托，对外方法签名保持 v2 兼容。
- `packages/engine-adapters/src/probe/core-runner/{port-allocator,config-builder,mihomo-process}.ts`：端口分配、临时 config 生成、子进程生命周期；`probe/plugins/<dimension>/*.ts` + `probe/plugins/registry.ts`：按 6 大维度分目录的插件；`probe/scheduler/two-pass-runner.ts`：两阶段调度（Phase 2）。
- `packages/api/src/routes/*.routes.ts` 只做参数校验与 HTTP 响应，业务编排放 `packages/api/src/services/*`。
- `apps/web/src/api/{client,query-keys,sse-client}.ts`：唯一的 HTTP / SSE 出口与查询键工厂；按特性组织 `apps/web/src/features/<feature>/{components,hooks,index.ts}`。

### 5.1 存量巨型文件拆分后的目录形态（Phase 4 / 5）

原则：旧模块路径在拆分后仍是合法说明符。优先把 `foo.ts` 换成同名目录 `foo/index.ts`（目录即入口，不保留 `foo.ts` 与 `foo/` 并存）；新目录名与旧路径不同时才保留薄 re-export 文件。

- `@subdeck/shared`
  - `presets/{ruleset-catalog,emoji-rules,openclash-base,youko-standard}/`：静态预设按来源 / 用途分片，目录 `index.ts` 汇出，原顶层导出名不变。
  - `models/dtos/`、`ir/schema/`：DTO 与 IR schema 按领域分文件。
- `@subdeck/engine`
  - `compilers/{mihomo,singbox}/`、`parsers/{clash-yaml,uri}/`、`rules/{custom-rules-yaml,simulator}/`、`graph/resolve/`、`pipeline/rename/`：均为同名目录入口。
  - `rules/simulator/` 的旧说明符 `./rules/route-simulator` 由 1 行 `export *` 转发（目录名与旧文件名不同）。
  - `custom-rules-yaml/` 依赖 `yaml.parseDocument` 的注释无损往返，搬动时必须保持 `comment-ast.ts` ↔ `parser.ts` ↔ `serializer.ts` 的单向依赖。
- `apps/web`
  - `api/endpoints/{sources,templates,profiles,probes,system}.api.ts` + `api/request.ts`：`api/client.ts` 只保留 requester 与全量 re-export。
  - `components/ui/{ButtonCard,FormControls,ModalDrawer}.tsx`：`ui/Primitives.tsx` 作为稳定 barrels 保留给全部导入方。
  - `components/{preview-drawer,topology}/`：目录入口 + 旁路纯逻辑（`PreviewDiffToolbar` / `PreviewCodePane`、`topology-builder.ts`）。
  - `features/<feature>/{components,hooks}`：页面只保留编排；弹窗类拆为 `features/sources/manual-node/`、`features/templates/{rule-catalog,rule-order,group-builder,strategy-routing,visual-graph,pipeline-sandbox}/`，各自 `index.ts` 出口。
  - 改动组件时保持 JSX 结构顺序与 hook 调用顺序不变；页面级重排（例如模板页的工具栏 / 选择器 / 通知条的先后）属于用户可见行为变更，不在“纯拆分”范围内。
