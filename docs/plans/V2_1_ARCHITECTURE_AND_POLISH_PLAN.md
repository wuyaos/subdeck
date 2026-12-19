# SubDeck v2.1 / v2.2 架构规范化、全仓大文件清零与体验打磨实施方案

> **状态：已完成归档**（Phase 1–6 已于 `feat/v2-upgrade` 全量落地至 `16ce8b8`，并完成后续修复 `c81d398` / `f6dd11e`）。
> **原方案基线**：`42d2749c7192820352f7853809f50824a31495e6`（Phase 1–3 完成节点）。以下保留原始实施细则作历史参考。

## 1. 背景、已完成进度与架构设计总则

SubDeck 已在 `feat/v2-upgrade` 分支按序完成前三个阶段的架构规范化与 v2.1 功能闭环：

- **Phase 1 已完成（`fc0fe81`、`0718e42`）**：接入根目录 `biome.json`（含跨端 `noRestrictedImports` 护栏）、`architecture.test.ts`、`@subdeck/shared` 插件与平台目录单一事实源，并完成 `packages/db/src/repositories/*`、`packages/api/src/routes/*`、`packages/engine-adapters/src/probe/*` 与 `apps/web/src/features/probes/*` 模块化拆分。

- **Phase 2 已完成（`afecaf5`）**：落地两阶段「先测活、再绑端口」探测调度器（`two-pass-runner.ts`）、SQLite/D1 原子 EMA 滑动 `uptimeScore`、Web 体检定时策略持久化与 `croner` 热重载、以及带 24h 冷却去重的 Webhook 告警。

- **Phase 3 已完成（`42d2749`）**：落地节点流水线真实节点池与体检徽章双模沙盒、质量看板 15+ 插件动态过滤与四维排序及一键停止、定时设置抽屉、以及 Profile 适用设备端可视化选择器。

**当前剩余架构技术债（Phase 4–6 攻坚目标）**：实地扫描 `42d2749` 全仓非测试源码后，本轮新增及重构模块已全部达标，但早期存量的 `@subdeck/shared`（6 个文件）、`@subdeck/engine`（10 个文件）与 `@subdeck/web`（20 个文件，最高 `StrategyRoutingTab.tsx` 达 1212 行、`SourcesPage.tsx` 达 1032 行）仍存在超长单文件。本更新方案新增 **阶段四、阶段五、阶段六**，在不改变任何编译产物语义与 UI 交互行为的前提下，完成全仓存量巨型文件清零并开启全局行数硬门禁。

### 1.1 多端运行时不可妥协边界

SubDeck 必须同时支撑 **iStoreOS 容器生产环境（`node:24-alpine`）**、**Cloudflare Workers + D1 无状态边缘环境**、**浏览器前端本地沙盒** 以及未来 **Tauri v2 桌面与移动端客户端**，全仓严格执行单向依赖流：

1. `@subdeck/shared`：零外部 I/O 依赖的纯 TypeScript 基座（Zod Schema、静态插件与平台字典、预设规则目录、跨端纯工具函数与轻量 Logger 接口）。**严禁引入任何 `node:*`、DOM API、数据库驱动或第三方运行时包**。

2. `@subdeck/engine`：纯函数编译与规则引擎（仅依赖 `@subdeck/shared`、`yaml`、`ipaddr.js` 等纯 JS 库）。**严禁引入任何 `node:*`、文件系统、网络请求或数据库操作**，确保在浏览器 Web 沙盒与 Cloudflare Workers 中 100% 原生运行。

3. `@subdeck/db`：数据持久化层（依赖 `@subdeck/shared` 与 Drizzle ORM），同时兼容 `better-sqlite3`（Node）与 Cloudflare D1，对外暴露统一的 Repository 与 Store 门面。

4. `@subdeck/engine-adapters`：操作系统与本地子进程适配层（依赖 `@subdeck/shared` 与 `@subdeck/engine`）。**仅允许 `@subdeck/server-node`（及 API 层的抽象注入接口）引用，严禁被 `@subdeck/server-cf` 或 `@subdeck/web` 引用**。

5. `@subdeck/api`：Hono 路由与业务编排层，通过依赖注入接收 `Store` 与可选的 `ProbeAdapter`。

6. `@subdeck/web`：React 前端应用，**仅允许依赖 `@subdeck/shared` 与 `@subdeck/engine`**，禁止跨包引用后端私有模块。

### 1.2 全仓代码体积与模块职责硬指标（Phase 6 起纳入自动化单测强制拦截）

| 模块层级                                          | 单文件目标行数 | 单文件硬上限 | 职责约束                                                                |
| ------------------------------------------------- | -------------- | ------------ | ----------------------------------------------------------------------- |
| API 路由文件 (`packages/api/src/routes/*.ts`)     | ≤ 150 行       | 200 行       | 仅做 Zod 入参校验、鉴权提取与 HTTP/SSE 响应转换                         |
| 业务服务、引擎与适配器 (`packages/*/src/**/*.ts`) | ≤ 260 行       | 350 行       | 纯逻辑按协议/编译阶段拆分子模块，顶层 Barrel 保持原导出签名 100% 兼容   |
| 静态预设字典 (`packages/shared/src/presets/**`)   | ≤ 300 行       | 400 行       | 超大静态规则目录按业务分类拆分为同目录数据分片文件并聚合导出            |
| 数据库存储 (`packages/db/src/repositories/*.ts`)  | ≤ 220 行       | 320 行       | 按聚合根拆分 SQL / Drizzle 查询，顶层 `store.ts` 仅做组合委托           |
| 前端页面与视图组件 (`apps/web/src/**/*.tsx`)      | ≤ 240 行       | 320 行       | 弹窗、抽屉、子表单卡片独立拆入 `components/`，禁止单页堆叠多个弹窗      |
| 前端业务 Hooks 与工具 (`apps/web/src/**/*.ts`)    | ≤ 200 行       | 280 行       | API 请求按资源域分模块，复杂状态派生与表单转换下沉至 `hooks/` 或 `lib/` |

## 2. 存量巨型文件盘点与目标拆分映射（基于提交 `42d2749` 实测行数）

### 2.1 `@subdeck/shared` 与 `@subdeck/engine` 存量拆分清单（阶段四范围）

| 存量文件路径                                     | 当前行数 | 目标拆分目录与子模块划分（保持原路径或 `index.ts` Barrel 导出 100% 兼容）                                                                                       |
| ------------------------------------------------ | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared/src/presets/ruleset-catalog.ts` | 2096 行  | 拆为 `presets/ruleset-catalog/{ai,streaming,social,cn-direct,security,gaming,global,index}.ts`，原 `ruleset-catalog.ts` 转为重导出或目录入口（单文件 ≤ 380 行） |
| `packages/shared/src/models/dtos.ts`             | 757 行   | 拆为 `models/dtos/{auth,sources,templates,profiles,probes,backup,index}.ts`，原 `models/dtos.ts` 聚合重导出（单文件 ≤ 220 行）                                  |
| `packages/shared/src/presets/emoji-rules.ts`     | 753 行   | 拆为 `presets/emoji-rules/{asia,americas-europe,other-regions,types,index}.ts`（单文件 ≤ 260 行）                                                               |
| `packages/shared/src/presets/openclash-base.ts`  | 630 行   | 拆为 `presets/openclash-base/{dns-tun,groups,rules,index}.ts`（单文件 ≤ 260 行）                                                                                |
| `packages/shared/src/presets/youko-standard.ts`  | 515 行   | 拆为 `presets/youko-standard/{groups,rules,index}.ts`（单文件 ≤ 280 行）                                                                                        |
| `packages/shared/src/ir/schema.ts`               | 392 行   | 拆为 `ir/{pipeline.schema,routing.schema,dns-ports.schema,schema}.ts`（单文件 ≤ 220 行）                                                                        |
| `packages/engine/src/compilers/singbox.ts`       | 985 行   | 拆为 `compilers/singbox/{outbounds,inbounds,dns,route-rules,index}.ts`，原 `singbox.ts` 薄门面重导出（单文件 ≤ 280 行）                                         |
| `packages/engine/src/parsers/uri.ts`             | 898 行   | 按协议拆为 `parsers/uri/{vmess-vless,trojan-ss,hysteria-tuic,wireguard-socks,shared,index}.ts`（单文件 ≤ 260 行）                                               |
| `packages/engine/src/compilers/mihomo.ts`        | 663 行   | 拆为 `compilers/mihomo/{proxies-groups,rules-subrules,dns-listeners,index}.ts`（单文件 ≤ 260 行）                                                               |
| `packages/engine/src/rules/route-simulator.ts`   | 457 行   | 拆为 `rules/simulator/{matchers,subrule-eval,explain,index}.ts`（单文件 ≤ 220 行）                                                                              |
| `packages/engine/src/parsers/clash-yaml.ts`      | 436 行   | 拆为 `parsers/clash-yaml/{proxy-normalizer,protocol-mappers,index}.ts`（单文件 ≤ 240 行）                                                                       |
| `packages/engine/src/rules/custom-rules-yaml.ts` | 392 行   | 拆为 `rules/custom-rules-yaml/{parser,serializer,comment-ast,index}.ts`（单文件 ≤ 200 行）                                                                      |
| `packages/engine/src/graph/resolve.ts`           | 391 行   | 拆为 `graph/resolve/{quality-filter,group-expand,index}.ts`（单文件 ≤ 220 行）                                                                                  |
| `packages/engine/src/pipeline/rename.ts`         | 352 行   | 拆为 `pipeline/rename/{clean-badges,legacy-format,slot-counter,index}.ts`（单文件 ≤ 200 行）                                                                    |

### 2.2 `@subdeck/web` 存量页面与大组件拆分清单（阶段五范围）

所有前端拆分统一遵循 `features/<domain>/{components,hooks,lib,index.ts}` 四层规范，不改变任何既有 DOM 交互语义、样式类名与路由结构：

| 存量前端文件路径                                                                     | 当前行数           | 目标模块化拆分要求（单组件 ≤ 300 行、单 Hook/工具 ≤ 280 行）                                                                                                                                            |
| ------------------------------------------------------------------------------------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `features/templates/StrategyRoutingTab.tsx`                                          | 1212 行            | 拆入 `features/templates/strategy-routing/`：`StrategyRoutingTab.tsx`（顶层布局壳）、`components/{RouteSimulatorBar,GroupDetailPanel,SubRuleSyncBanner}.tsx`、`hooks/useStrategyRoutingState.ts`        |
| `features/sources/SourcesPage.tsx`                                                   | 1032 行            | 拆入 `features/sources/`：`SourcesPage.tsx`（页面壳）、`components/{SourceCardList,SourceFormModal,ManualNodesSection,SourceSyncSummaryBar}.tsx`、`hooks/useSourcesActions.ts`                          |
| `features/templates/GroupMemberBuilder.tsx`                                          | 951 行             | 拆入 `features/templates/group-builder/`：`GroupMemberBuilder.tsx`、`components/{MatcherFilterEditor,QualityRequirementFields,DegradationPolicyFields,LiveHitPreviewList}.tsx`                          |
| `features/templates/TemplatesPage.tsx`                                               | 882 行             | 拆入 `features/templates/`：`TemplatesPage.tsx`（列表+编辑工作台壳）、`components/{TemplateSidebarList,TemplateHeaderToolbar,CreateTemplateModal,ForkNoticeBar}.tsx`、`hooks/useTemplateUndoHistory.ts` |
| `features/profiles/ProfilesPage.tsx`                                                 | 809 行             | 拆入 `features/profiles/`：`ProfilesPage.tsx`、`components/{ProfileCard,ProfileEditorModal,SubUrlCopyBox}.tsx`、`hooks/useProfilesQueries.ts`                                                           |
| `features/templates/RuleCatalogModal.tsx`                                            | 749 行             | 拆入 `features/templates/rule-catalog/`：`RuleCatalogModal.tsx`、`components/{CatalogCategoryTabs,CatalogSearchList,CustomRulesetForm}.tsx`                                                             |
| `features/templates/RuleOrderPanel.tsx`                                              | 696 行             | 拆入 `features/templates/rule-order/`：`RuleOrderPanel.tsx`、`components/{SortableRuleRow,RuleTargetQuickSelect,BatchRuleToolbar}.tsx`                                                                  |
| `features/sources/ManualNodeModal.tsx`                                               | 681 行             | 拆入 `features/sources/manual-node/`：`ManualNodeModal.tsx`、`components/{UriImportPane,ProtocolFieldsForm,TlsTransportFields}.tsx`                                                                     |
| `features/templates/routing/ProxyGroupListSection.tsx`                               | 631 行             | 拆为 `ProxyGroupListSection.tsx` + `ProxyGroupRowCard.tsx` + `AddProxyGroupModal.tsx`                                                                                                                   |
| `features/templates/ClientVisualGraph.tsx`                                           | 625 行             | 拆入 `features/templates/visual-graph/`：`ClientVisualGraph.tsx`、`graph-layout.ts`、`GraphNodeCard.tsx`                                                                                                |
| `features/settings/SettingsPage.tsx`                                                 | 622 行             | 拆入 `features/settings/`：`SettingsPage.tsx`、`components/{BackupRestoreSection,SecurityPasswordSection,SystemInfoSection}.tsx`                                                                        |
| `components/PreviewDrawer.tsx`                                                       | 564 行             | 拆入 `components/preview-drawer/`：`PreviewDrawer.tsx`、`PreviewDiffToolbar.tsx`、`PreviewCodePane.tsx`                                                                                                 |
| `features/dashboard/DashboardPage.tsx`                                               | 520 行             | 拆入 `features/dashboard/`：`DashboardPage.tsx`、`components/{OverviewStatCards,ExpiringSourcesPanel,QuickProfileLinksPanel}.tsx`                                                                       |
| `features/templates/routing/CustomRulesDualEditor.tsx`                               | 461 行             | 拆为 `CustomRulesDualEditor.tsx` + `BubbleRuleCardList.tsx` + `YamlPlusRulesPane.tsx`                                                                                                                   |
| `components/TopologyGraph.tsx`                                                       | 442 行             | 拆入 `components/topology/`：`TopologyGraph.tsx`、`topology-builder.ts`                                                                                                                                 |
| `api/client.ts`                                                                      | 423 行             | 按域拆为 `api/endpoints/{sources,templates,profiles,probes,system}.api.ts`，`api/client.ts` 保留底层请求器并重导出全部方法，确保调用方零改动                                                            |
| `features/preview/PreviewPage.tsx`                                                   | 396 行             | 抽离 `PreviewControlsBar.tsx` 与 `usePreviewQuery.ts`，使主页面降至 240 行以内                                                                                                                          |
| `lib/ir-utils.ts` & `components/ui/Primitives.tsx` & `features/templates/DnsTab.tsx` | 374 / 359 / 341 行 | `ir-utils.ts` 拆出 `ir-defaults.ts`；`Primitives.tsx` 拆分为 `ui/{ButtonCard,FormControls,ModalDrawer}.tsx` 并由 `Primitives.tsx` 聚合重导出；`DnsTab.tsx` 抽离 `DnsNameserverSection.tsx`              |

## 3. 已完成阶段基线记录（Phase 1 – Phase 3，请勿回退）

Phase 1（`fc0fe81`、`0718e42`）、Phase 2（`afecaf5`）与 Phase 3（`42d2749`）的核心机制已经通过审查并固化在分支中，后续执行 Phase 4–6 时必须保持以下既有成果零退化：

1. **Biome 跨端边界护栏（`biome.json`）**：`packages/shared` 与 `packages/engine` 零 `node:*` / `better-sqlite3` / `@subdeck/db` / `@subdeck/engine-adapters` 引用；`apps/server-cf` 与 `apps/web` 零 `@subdeck/engine-adapters` 引用。

2. **两阶段探测与取消保护（`two-pass-runner.ts`）**：Pass 1 零端口并发测活，Pass 2 仅对存活节点分配本地 `listeners` 端口，取消时未进入深测的节点不计入 EMA 惩罚。

3. **原子 EMA `uptimeScore` 与 `COALESCE` 历史保护（`health.repo.ts`）**：SQLite / D1 原地计算 `CAST(ROUND(uptime_score * 0.8 + CASE WHEN excluded.alive = 1 THEN 20 ELSE 0 END) AS INTEGER)`，且单次未刷新的可空探测字段保留历史有效值。

4. **告警 24 小时冷却与发送失败重试保护（`packages/api/src/services/alerts/`）**：仅在推送成功后更新 `alert_cooldown_state`。

5. **前端体验闭环**：流水线真实节点+体检徽章沙盒、`PROBE_PLUGIN_CATALOG` 全插件动态筛选与四维排序及一键停止、`ProbeScheduleDrawer` 定时与告警配置抽屉、`PlatformRoleSelector` 设备端默认绑定及备份跨密钥恢复兼容。

## 4. 新增三阶段实施细则（Phase 4 – Phase 6：全仓存量巨型文件清零与硬门禁）

### 阶段四：`@subdeck/shared` 与 `@subdeck/engine` 核心层模块化拆解（Pure Core Refactor）

**核心原则**：100% 行为等价重构，所有原有导出函数名、类型名、常量名必须在原模块路径（通过 Barrel `export *`）与包顶层 `src/index.ts` 原样保留，确保外部包与既有测试用例一行不用改即可通过。

1. 按 **2.1 节清单** 依次拆分 `@subdeck/shared` 的 6 个大文件（`ruleset-catalog.ts`、`models/dtos.ts`、`emoji-rules.ts`、`openclash-base.ts`、`youko-standard.ts`、`ir/schema.ts`），每个拆分后的纯代码文件控制在 `≤ 350` 行（纯静态预设数据分片 `≤ 400` 行）。

2. 按 **2.1 节清单** 依次拆分 `@subdeck/engine` 的 8 个超标文件（`compilers/singbox.ts`、`parsers/uri.ts`、`compilers/mihomo.ts`、`rules/route-simulator.ts`、`parsers/clash-yaml.ts`、`rules/custom-rules-yaml.ts`、`graph/resolve.ts`、`pipeline/rename.ts`），同时顺带检查 `compilers/mihomo-js.ts`（348 行）若接近上限可抽离内联脚本模板常量，确保 `@subdeck/engine` 全部非测试源码文件 `≤ 350` 行。

3. 严禁在此过程中引入任何 `node:*` 模块或破坏循环依赖（子模块之间保持有向无环引用，公共类型下沉至子目录 `types.ts` 或 `shared.ts`）。

4. **阶段四验收与提交**：运行 `pnpm lint`、`pnpm -r exec tsc --noEmit`、`pnpm test`、`pnpm build` 四道门禁全绿后，独立提交： `refactor(core): modularize oversized files in @subdeck/shared and @subdeck/engine`

### 阶段五：`@subdeck/web` 前端存量巨型页面与组件 Feature-Sliced 拆解（Web Modularization）

**核心原则**：不改动任何 UI 功能、文案、样式视觉、快捷键（如 `Ctrl+Z` 撤销重做）、`@dnd-kit` 拖拽手柄绑定以及 `query-keys.ts` 缓存键结构；仅做干净的组件职责切分、Hooks 抽离与 API 客户端按域分片。

1. **API 客户端分片**：将 `apps/web/src/api/client.ts`（423 行）按资源域拆分为 `api/endpoints/{sources,templates,profiles,probes,system}.api.ts`，`api/client.ts` 保留基础 `request` 封装并完整聚合重导出既有 API 对象/函数。

2. **基础组件与工具拆分**：按 **2.2 节清单** 拆分 `Primitives.tsx`、`PreviewDrawer.tsx`、`TopologyGraph.tsx`、`ir-utils.ts`。

3. **业务页面与重型交互面板拆分**：按 **2.2 节清单** 完成 `templates/`（`StrategyRoutingTab`、`GroupMemberBuilder`、`TemplatesPage`、`RuleCatalogModal`、`RuleOrderPanel`、`ProxyGroupListSection`、`ClientVisualGraph`、`CustomRulesDualEditor`、`DnsTab`）、`sources/`（`SourcesPage`、`ManualNodeModal`）、`profiles/`（`ProfilesPage`）、`settings/`（`SettingsPage`）、`dashboard/`（`DashboardPage`）、`preview/`（`PreviewPage`）的组件与自定义 Hooks 抽离，使 `apps/web/src` 下所有非测试 `.tsx` 文件 `≤ 320` 行、`.ts` 文件 `≤ 280` 行。

4. **保持懒加载与分包优势**：确认 Vite 路由级代码分割（`lazy` import）路径指向正确，构建后主入口 `index-*.js` 依然维持在 `60 kB` 以内且零大包告警。

5. **阶段五验收与提交**：运行四道门禁全绿后，独立提交： `refactor(web): decompose legacy monolith pages and modals into feature-sliced modules`

### 阶段六：全仓文件体积硬门禁固化与架构文档同步（Hard Budget Enforcement）

1. **升级 `packages/engine/src/__tests__/architecture.test.ts`**：
   - 新增全仓源码行数预算断言测试：递归扫描 `packages/*/src` 与 `apps/*/src` 下所有非测试（排除 `*.test.ts`、`*.test.tsx`、`__tests__/**`、`__fixtures__/**`）的 `.ts` / `.tsx` 文件：
     - `packages/api/src/routes/` 下文件强制断言 `≤ 200` 行；

     - `packages/shared/src/presets/` 下静态预设数据分片文件强制断言 `≤ 400` 行；

     - `packages/` 其余所有业务源码 `.ts` 文件强制断言 `≤ 350` 行；

     - `apps/web/src/` 下所有 `.tsx` 组件强制断言 `≤ 320` 行、`.ts` 模块强制断言 `≤ 280` 行；

     - `apps/server-node/src/` 与 `apps/server-cf/src/` 下所有 `.ts` 文件强制断言 `≤ 300` 行。

   - 当未来任何提交有文件超出上述硬上限时，`pnpm test` 直接失败并打印超标文件路径与实际行数，从机制上彻底杜绝巨型单文件死灰复燃。

2. **同步更新 `docs/architecture/MONOREPO_BOUNDARIES.md`**：记录最新的子目录结构与 `architecture.test.ts` 自动化守护项（跨端零 `node:*` 边界、插件目录双向一致性、全仓单文件行数上限）。

3. **阶段六验收与提交**：运行四道门禁全绿后，独立提交： `test(arch): enforce repo-wide file line budgets in architecture guardrails`

## 5. 执行红线与全量验收门禁（Agent Checklist）

Coding Agent 在执行 Phase 4 – Phase 6 时，必须严格遵守以下红线，不得引入任何功能或协议回归：

- **100% 对外接口与产物字节级兼容**：`singbox.ts`、`mihomo.ts`、`mihomo-js.ts`、`uri.ts`、`clash-yaml.ts`、`custom-rules-yaml.ts`、`rename.ts` 拆分前后对相同输入的编译输出与解析结果必须逐字节一致。

- **节点命名稳定性铁律**：严禁把实时延迟（`ms`）、测速带宽（`MB/s`）或欺诈百分比（`fraud%`）写入节点名称字符串；手动添加节点（`isManual: true`）保留用户原始手写名称。

- **多端口与规则注释保留铁律**：严禁改动 `7890` / `17890`（`custom_direct` 派生 `17890-AI` 等）/ `27890` 的既有路由语义，以及 `yaml.parseDocument` 对用户手写 `+rules` 注释的无损保留能力。

- **循环依赖零容忍**：拆分大文件时严禁产生 `A -> B -> A` 循环 import（尤其是 Zod Schema 与 React 组件），公共类型与常量一律提取至叶子模块。

### 最终交付前必跑的 4 道硬门禁

| 门禁序号                           | 验证命令                    | 通过标准                                                                                                      |
| ---------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Gate 1：代码规范与跨端边界         | `pnpm lint`                 | `EXIT=0`，0 error，无未用导入、循环问题或跨端越界导入                                                         |
| Gate 2：全仓类型安全               | `pnpm -r exec tsc --noEmit` | 全部 8 个 Workspace 包 `EXIT=0`，无隐式类型破坏                                                               |
| Gate 3：全量单元与全仓行数预算测试 | `pnpm test`                 | 全部既有单测 + 升级后的 `architecture.test.ts` 全仓文件行数上限断言 100% 通过                                 |
| Gate 4：三端生产构建与包体积       | `pnpm build`                | `server-cf`、`server-node`、`web` 全部 `EXIT=0`；`web` 主入口 JS chunk 保持在 `60 kB` 以内且零 chunk 体积警告 |
