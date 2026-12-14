# SubDeck v2.1 架构规范化、目录重构与体验打磨实施方案

> **目标文档路径**：`D:\work\project\person\subdeck\docs\plans\V2_1_ARCHITECTURE_AND_POLISH_PLAN.md` **基线分支与提交**：`feat/v2-upgrade`（基线提交 `ed7ccd94d56c3c6c5be9a51358b1144da7660a53`，82/82 单测通过） **面向读者**：项目维护者审阅 & MiniPC Kettu Coding Agent 直接对照执行 **核心策略**：**先立规矩与无损拆解（Refactor First），再在清晰模块边界上落功能（Enhance Second）**

## 1. 背景与架构设计总则

SubDeck 在完成 v2 核心功能交付与 P0/P1/P2 审计修复（`ed7ccd9`）后，已具备双模规则编辑、6 大维度解锁与 IP 纯净度探测、多订阅纯净徽章重命名以及 7890 / 17890 / 27890 多端口分流编译能力。但随着特性快速迭代，部分核心文件（如 `packages/db/src/store.ts`、`packages/engine-adapters/src/probe/managed-core.ts`、`apps/web/src/features/sources/NodeQualityExplorer.tsx`）已逼近或超过 450–600 行，且前后端插件枚举存在局部硬编码、缺少编译期跨端依赖护栏。

本方案将 **长期可维护性改造（目录规范、单一事实源、Biome 护栏、模块解耦）** 与 **v2.1 体验与性能增强（两阶段测活探测、滑动稳定性评分、Web 定时策略持久化、轻量告警、真实节点流水线沙盒、质量看板全功能闭环、Profile 设备端选择器）** 整合为三个低风险、可独立验收的阶段。

### 1.1 多端运行时不可妥协边界

SubDeck 必须同时支撑 **iStoreOS 容器生产环境（`node:24-alpine`）**、**Cloudflare Workers + D1 无状态边缘环境**、**浏览器前端本地沙盒** 以及未来 **Tauri v2 桌面与移动端客户端**，全仓严格执行单向依赖流：

1. `@subdeck/shared`：零外部 I/O 依赖的纯 TypeScript 基座（Zod Schema、静态插件与平台字典、跨端纯工具函数与轻量 Logger 接口）。**严禁引入任何 `node:*`、DOM API、数据库驱动或第三方运行时包**。

2. `@subdeck/engine`：纯函数编译与规则引擎（仅依赖 `@subdeck/shared`、`yaml`、`ipaddr.js` 等纯 JS 库）。**严禁引入任何 `node:*`、文件系统、网络请求或数据库操作**，确保在浏览器 Web 沙盒与 Cloudflare Workers 中 100% 原生运行。

3. `@subdeck/db`：数据持久化层（依赖 `@subdeck/shared` 与 Drizzle ORM），同时兼容 `better-sqlite3`（Node）与 Cloudflare D1，对外暴露统一的 Repository 与 Store 门面。

4. `@subdeck/engine-adapters`：操作系统与本地子进程适配层（依赖 `@subdeck/shared` 与 `@subdeck/engine`），封装临时 `mihomo` 进程管理、端口分配与 15+ 流媒体/AI/IP 纯净度探测插件。**仅允许 `@subdeck/server-node`（及 API 层的抽象注入接口）引用，严禁被 `@subdeck/server-cf` 或 `@subdeck/web` 引用**。

5. `@subdeck/api`：Hono 路由与业务编排层，通过依赖注入接收 `Store` 与可选的 `ProbeAdapter`（Workers 环境下未注入本地 `ProbeAdapter` 时优雅返回能力提示，不打包任何子进程代码）。

6. `@subdeck/web`：React 前端应用，**仅允许依赖 `@subdeck/shared` 与 `@subdeck/engine`**，禁止跨包引用后端私有模块。

### 1.2 代码体积与模块职责硬指标

| 模块层级                                            | 单文件目标行数 | 单文件硬上限 | 职责约束                                                                               |
| --------------------------------------------------- | -------------- | ------------ | -------------------------------------------------------------------------------------- |
| API 路由文件 (`routes/*.routes.ts`)                 | ≤ 150 行       | 200 行       | 仅做 Zod 入参校验、鉴权上下文提取与 HTTP/SSE 响应转换，业务逻辑一律下沉 `services/`    |
| 业务服务与适配器 (`services/*.ts`, `probe/**/*.ts`) | ≤ 250 行       | 350 行       | 单一职责，外部副作用（时钟、进程、HTTP fetch、Webhook）支持参数注入以便单元测试        |
| 数据库存储 (`repositories/*.repo.ts`)               | ≤ 220 行       | 320 行       | 按聚合根拆分 SQL / Drizzle 查询，顶层 `store.ts` 仅保留组合委托门面                    |
| 前端视图组件 (`features/*/components/*.tsx`)        | ≤ 220 行       | 300 行       | 纯展示与交互事件绑定，禁止在 JSX 组件内直接手写裸 `fetch`、SSE 流解析或复杂排序计算    |
| 前端业务 Hooks (`features/*/hooks/*.ts`)            | ≤ 180 行       | 260 行       | 统一通过 `src/api/query-keys.ts` 与 `src/api/sse-client.ts` 管理服务端状态与流生命周期 |

## 2. 标准化目录结构全景与迁移映射

执行阶段一时，按以下标准目录树完成文件归档与模块拆分（所有包顶层 `src/index.ts` 保持既有导出符号兼容）：

```text
subdeck/
├── biome.json                                    # [新增] 统一 Formatting + Linting + Import 边界护栏
├── docs/
│   ├── architecture/
│   │   └── MONOREPO_BOUNDARIES.md                # [新增] 双运行时依赖铁律、插件扩展指南与目录契约
│   └── plans/
│       ├── AGENT_UPGRADE_PLAN.md                 # [归档迁移] 自 docs/AGENT_UPGRADE_PLAN.md 移入
│       ├── AUDIT_FIX_PLAN.md                     # [归档迁移] 自 docs/AUDIT_FIX_PLAN.md 移入
│       └── V2_1_ARCHITECTURE_AND_POLISH_PLAN.md  # [本文档] v2.1 架构规范与体验优化方案
├── packages/
│   ├── shared/
│   │   └── src/
│   │       ├── catalog/
│   │       │   ├── probe-plugins.ts              # [新增] PROBE_PLUGIN_CATALOG（全部探测插件静态元数据单一事实源）
│   │       │   └── platforms.ts                  # [新增] PLATFORM_ROLES（auto/router/desktop/mobile/all 元数据）
│   │       ├── schemas/
│   │       │   ├── probe.schema.ts               # [新增/收敛] ProbeConfigSchema、ProbeStreamEventSchema、NodeHealthSchema
│   │       │   ├── alert.schema.ts               # [新增] AlertConfigSchema、AlertCooldownStateSchema
│   │       │   └── index.ts                      # 汇总导出既有与新增 Zod Schema
│   │       ├── utils/
│   │       │   ├── logger.ts                     # [新增] 零 node:* 依赖的跨运行时结构化 Logger
│   │       │   └── fingerprint.ts                # 节点稳定指纹纯函数
│   │       └── index.ts
│   ├── engine/
│   │   └── src/
│   │       ├── pipeline/                         # 节点过滤、去重、倍率提取、clean_badges 纯净重命名
│   │       ├── routing/                          # CustomRule 气泡模型 <-> YAML AST 双向转换、17890 同步、进程规则裁剪、路由模拟
│   │       ├── strategy/                         # 黄金节点评分排序、策略组展开、minSurvivingNodes 三级优雅降级
│   │       ├── compilers/
│   │       │   ├── mihomo-yaml/                  # Mihomo / OpenClash YAML 编译器
│   │       │   ├── mihomo-js/                    # Mihomo Party / Clash Verge JS 覆写脚本编译器（含内联 healthIndex）
│   │       │   └── sing-box/                     # Sing-box 配置编译器（含 package_name / process_name 分流）
│   │       ├── __fixtures__/                     # 多端口与 +rules 黄金快照测试样例
│   │       ├── __tests__/
│   │       │   └── architecture.test.ts          # [新增] 自动化扫描包依赖越界与单文件超长告警
│   │       └── index.ts
│   ├── engine-adapters/
│   │   └── src/
│   │       └── probe/
│   │           ├── core-runner/
│   │           │   ├── port-allocator.ts         # [拆分增强] 带占用集合防碰撞的本地空闲端口分配器
│   │           │   ├── config-builder.ts         # [拆分] 支持 Pass 1（无 listeners）与 Pass 2（按需 listeners）配置生成
│   │           │   └── mihomo-process.ts         # [拆分] 子进程启动、Controller 就绪轮询、Abort 信号强杀与临时目录清理
│   │           ├── scheduler/
│   │           │   └── two-pass-runner.ts        # [新增核心] Pass 1 零端口测活 + Pass 2 存活节点绑端口深测调度器
│   │           ├── plugins/
│   │           │   ├── types.ts                  # 标准 ProbePlugin 接口契约
│   │           │   ├── registry.ts               # 插件实例注册表（与 @subdeck/shared 的 PROBE_PLUGIN_CATALOG 强校验对齐）
│   │           │   ├── ai/                       # openai / claude / gemini / copilot
│   │           │   ├── cf/                       # cf-trace（双端 PoP 漂移、5s 盾拦截、Google/YT 送中检测）
│   │           │   ├── ip-purity/                # 4 源容灾切换（ipdata/ipapi/ipinfo/scamalytics 兼容解析）+ 7 天缓存读写
│   │           │   ├── streaming-global/         # netflix / disney / youtube / tiktok / spotify
│   │           │   ├── streaming-regional/       # bilibili_hmt / bahamut / abema / dmm（自动消费 onlyRegions 跳过无关地区）
│   │           │   └── scrape/                   # x_twitter / tmdb
│   │           ├── managed-core.ts               # 精简为对外适配器入口，委托 two-pass-runner 执行
│   │           └── index.ts
│   ├── db/
│   │   ├── drizzle/
│   │   │   └── 0001_v2_node_health.sql           # 保持既有迁移兼容，不破坏已落盘 SQLite/D1 数据
│   │   └── src/
│   │       ├── schema/                           # Drizzle 表结构定义
│   │       ├── repositories/
│   │       │   ├── sources.repo.ts               # [拆分] 订阅源与手动节点存取
│   │       │   ├── templates.repo.ts             # [拆分] 模板与自定义规则存取
│   │       │   ├── profiles.repo.ts              # [拆分] 发布配置（含 platform 偏好字段）存取
│   │       │   ├── health.repo.ts                # [拆分增强] node_health（含 EMA 滑动 uptimeScore）与 ip_cache 7 天缓存存取
│   │       │   └── settings.repo.ts              # [拆分增强] system_settings 强类型键值读写（probe_config / alert_state）
│   │       ├── store.ts                          # 轻量门面类 SubDeckStore，聚合 5 个 Repository，保持原方法名 100% 兼容
│   │       └── index.ts
│   └── api/
│       └── src/
│           ├── middlewares/                      # 鉴权、错误处理、结构化请求日志
│           ├── routes/
│           │   ├── sources.routes.ts             # 订阅源 CRUD 与立即同步
│           │   ├── templates.routes.ts           # 模板 CRUD、Fork 与路由模拟
│           │   ├── profiles.routes.ts            # Profile CRUD 与预览编译
│           │   ├── probes.routes.ts              # 插件列表、节点健康查询、SSE 流式探测与按需测速
│           │   ├── settings.routes.ts            # [新增/增强] GET/PUT /api/settings/probe 持久化定时与告警配置
│           │   └── sub.routes.ts                 # /sub/:token 客户端订阅下发（UA 自动识别 + platform 覆盖）
│           ├── services/
│           │   ├── probe-orchestrator.ts         # [抽离] 探测并发互斥锁、配置合并、入库与告警触发编排
│           │   └── notifier.service.ts           # [新增] 到期 / 流量 / 黄金节点降级 Webhook 推送与 24h 冷却去重
│           └── index.ts
└── apps/
    ├── server-node/
    │   └── src/
    │       ├── scheduler.ts                      # [抽离增强] 基于 croner 的订阅同步与体检定时调度器（支持 Web 保存后热更新）
    │       └── index.ts                          # Node 24 启动入口
    ├── server-cf/
    │   └── src/index.ts                          # Cloudflare Workers + D1 入口
    └── web/
        └── src/
            ├── api/
            │   ├── client.ts                     # 统一 HTTP 请求封装与错误提取
            │   ├── query-keys.ts                 # [新增] 全局唯一 TanStack Query Key 工厂，消灭魔法字符串
            │   └── sse-client.ts                 # [新增] 支持 AbortController 取消与强类型帧解析的 POST SSE 客户端
            ├── components/ui/                    # 通用基础 UI 组件
            └── features/
                ├── sources/                      # 订阅源管理（components / hooks / index.ts）
                ├── probes/                       # [独立成域] 节点质量与解锁体检中心
                │   ├── components/
                │   │   ├── NodeQualityExplorer.tsx
                │   │   ├── NodeQualityToolbar.tsx
                │   │   ├── NodeQualityVirtualTable.tsx
                │   │   └── ProbeScheduleDrawer.tsx
                │   ├── hooks/
                │   │   ├── useNodeQualityFilter.ts
                │   │   ├── useProbeStream.ts
                │   │   └── useProbeSettings.ts
                │   └── index.ts
                ├── templates/
                │   ├── components/
                │   │   └── NodePipelineTab.tsx   # [增强] 支持真实节点池（含解锁徽章）与示例节点切换
                │   ├── hooks/
                │   │   └── usePipelineSandbox.ts # [新增] 组合真实节点缓存、nodeHealthMap 与纯函数流水线预览
                │   └── index.ts
                └── profiles/
                    ├── components/
                    │   ├── ProfilesPage.tsx
                    │   └── PlatformRoleSelector.tsx # [新增] 消费 PLATFORM_ROLES 的可视化适用设备端选择器
                    └── index.ts
```

## 3. 代码规范与自动化护栏细则

### 3.1 根目录 `biome.json` 规范配置

在仓库根目录安装 `@biomejs/biome`（`devDependencies`）并落盘 `biome.json`，通过编译期规则锁死跨端边界：

```json
{
  "$schema": "https://biomejs.dev/schemas/1.9.4/schema.json",
  "vcs": {
    "enabled": true,
    "clientKind": "git",
    "useIgnoreFile": true
  },
  "organizeImports": {
    "enabled": true
  },
  "formatter": {
    "enabled": true,
    "indentStyle": "space",
    "indentWidth": 2,
    "lineWidth": 100
  },
  "javascript": {
    "formatter": {
      "quoteStyle": "single",
      "semicolons": "always",
      "trailingCommas": "all"
    }
  },
  "linter": {
    "enabled": true,
    "rules": {
      "recommended": true,
      "suspicious": {
        "noExplicitAny": "warn"
      },
      "correctness": {
        "noUnusedImports": "error",
        "noUnusedVariables": "warn"
      }
    }
  },
  "overrides": [
    {
      "include": ["packages/shared/src/**", "packages/engine/src/**"],
      "linter": {
        "rules": {
          "style": {
            "noRestrictedImports": {
              "level": "error",
              "options": {
                "paths": {
                  "node:fs": "shared 与 engine 必须保持 100% 纯 TS，禁止引入 node:* 模块",
                  "node:fs/promises": "shared 与 engine 必须保持 100% 纯 TS，禁止引入 node:* 模块",
                  "node:path": "shared 与 engine 必须保持 100% 纯 TS，禁止引入 node:* 模块",
                  "node:child_process": "shared 与 engine 必须保持 100% 纯 TS，禁止引入 node:* 模块",
                  "node:net": "shared 与 engine 必须保持 100% 纯 TS，禁止引入 node:* 模块",
                  "node:os": "shared 与 engine 必须保持 100% 纯 TS，禁止引入 node:* 模块",
                  "node:crypto": "请使用跨平台纯算法或 Web Crypto，禁止引入 node:crypto",
                  "better-sqlite3": "纯算法层禁止依赖数据库驱动",
                  "@subdeck/db": "禁止反向依赖 @subdeck/db",
                  "@subdeck/engine-adapters": "禁止反向依赖 @subdeck/engine-adapters"
                }
              }
            }
          }
        }
      }
    },
    {
      "include": ["apps/server-cf/src/**", "apps/web/src/**"],
      "linter": {
        "rules": {
          "style": {
            "noRestrictedImports": {
              "level": "error",
              "options": {
                "paths": {
                  "@subdeck/engine-adapters": "Cloudflare Workers 与前端严禁引入本地子进程探测适配包",
                  "better-sqlite3": "Cloudflare Workers 与前端严禁引入原生 SQLite 绑定"
                }
              }
            }
          }
        }
      }
    }
  ]
}
```

### 3.2 架构边界自动化单测（`packages/engine/src/__tests__/architecture.test.ts`）

除了 Biome 静态规则外，新增一项基于正则与目录遍历的 Vitest 单测（测试运行于 Node 环境，允许测试文件读取源码文本）：

1. 递归扫描 `packages/shared/src` 与 `packages/engine/src` 下所有非测试 `.ts` 文件，断言 **0 处**匹配 `/from\s+['"]node:/` 或 `/import\s*\(\s*['"]node:/`。

2. 递归扫描 `apps/server-cf/src` 与 `apps/web/src`，断言 **0 处**引用 `@subdeck/engine-adapters` 或 `node:child_process`。

3. 校验 `@subdeck/engine-adapters` 注册表中的所有插件 ID 与 `@subdeck/shared` 中 `PROBE_PLUGIN_CATALOG` 的键集合 **100% 一一对应**（新增插件若漏配前端元数据字典，测试直接失败并给出明确提示）。

### 3.3 单一事实源字典（`@subdeck/shared/src/catalog/`）

将分散在后端插件数组与前端下拉框中的元数据统一收敛至 `@subdeck/shared`：

- **`probe-plugins.ts`**：导出 `PROBE_DIMENSIONS`（`ai`、`cf`、`ip_purity`、`streaming_global`、`streaming_regional`、`scrape`）与 `PROBE_PLUGIN_CATALOG` 只读数组，每项包含：
  - `id`（如 `'openai'`、`'claude'`、`'gemini'`、`'copilot'`、`'cf_trace'`、`'ip_purity'`、`'netflix'`、`'disney'`、`'youtube'`、`'tiktok'`、`'spotify'`、`'bilibili_hmt'`、`'bahamut'`、`'abema'`、`'dmm'`、`'x_twitter'`、`'tmdb'`，需与现有代码库实际已实现的插件 ID 完全对齐）

  - `dimension`（所属维度，供前端筛选器与设置抽屉分组展示）

  - `label`（中文完整显示名，如 `'OpenAI / ChatGPT'`、`'Bilibili 港澳台'`）

  - `shortBadge`（纯净命名默认短徽章，如 `'GPT⁺'`、`'Bili'`、`'Baha'`）

  - `onlyRegions`（可选限定地区数组，如 `['HK', 'MO', 'TW']` 或 `['JP']`）

  - `defaultEnabled`（定时体检默认启用布尔值）

- **`platforms.ts`**：导出 `PLATFORM_ROLES` 只读数组与 `PlatformRoleSchema`（`'auto' | 'all' | 'router' | 'desktop' | 'mobile'`），附带每项的中文标题、适用客户端说明（如 `router` 对应 iStoreOS OpenClash / PassWall，自动剔除 `.exe` 与 Android 包名进程规则；`desktop` 对应 Windows / macOS Clash Party，保留桌面进程规则）。

### 3.4 跨运行时轻量结构化日志（`@subdeck/shared/src/utils/logger.ts`）

实现零 `node:*` 依赖的 `createLogger(scope: string)`：

- 输出统一带 ISO 时间戳、级别（`INFO` / `WARN` / `ERROR`）与模块作用域前缀（如 `[probe:pass1]`、`[probe:pass2]`、`[scheduler]`、`[notifier]`），附加结构化上下文字段。

- 替换 `packages/engine-adapters`、`packages/api`、`apps/server-node` 中散落的裸 `console.log`，确保在 iStoreOS Docker 容器日志面板中一眼定位批次耗时与异常原因。

## 4. 三阶段分步实施细则

### 阶段一：规范护栏落地与无损模块化拆分（Behavior-Preserving Refactor）

**核心原则**：阶段一不改变任何既有 API 路径、数据库表结构与编译输出，仅完成工具链接入、单一事实源收敛与巨型文件拆分。

1. **文档目录归档**：
   - 创建 `docs/plans/` 与 `docs/architecture/`；

   - 将现有 `docs/AGENT_UPGRADE_PLAN.md`、`docs/AUDIT_FIX_PLAN.md` 移入 `docs/plans/`，编写简明清晰的 `docs/architecture/MONOREPO_BOUNDARIES.md`。

2. **接入 Biome 与架构断言单测**：
   - 安装 `@biomejs/biome`，写入根目录 `biome.json`，在根 `package.json` 添加 `"lint": "biome lint ."` 与 `"format": "biome format --write ."`；

   - 编写并通过 `packages/engine/src/__tests__/architecture.test.ts`。

3. **落盘 `@subdeck/shared` 字典与 Schema**：
   - 创建 `catalog/probe-plugins.ts`、`catalog/platforms.ts`、`schemas/probe.schema.ts`、`schemas/alert.schema.ts`、`utils/logger.ts` 并从 `@subdeck/shared` 顶层统一导出。

4. **拆分 `packages/db` 存储层**：
   - 将 `packages/db/src/store.ts` 按聚合域拆分为 `repositories/sources.repo.ts`、`templates.repo.ts`、`profiles.repo.ts`、`health.repo.ts`、`settings.repo.ts`；

   - `SubDeckStore` 保留原有全部 public 方法并委托对应 Repository 执行，确保上层调用零破坏。

5. **拆分 `packages/engine-adapters` 探测模块**：
   - 拆出 `core-runner/port-allocator.ts`、`core-runner/config-builder.ts`、`core-runner/mihomo-process.ts`；

   - 将现有探测插件按 6 大维度归入 `plugins/{ai,cf,ip-purity,streaming-global,streaming-regional,scrape}/` 并由 `plugins/registry.ts` 统一导出。

6. **规范化 `packages/api` 与 `apps/web` 基础层**：
   - 将 `packages/api` 路由按资源域拆入 `routes/*.routes.ts`；

   - 在 `apps/web/src/api/` 创建 `query-keys.ts`（统一收敛 `sources`、`templates`、`profiles`、`probes`、`settings` 查询键）与 `sse-client.ts`（基于 `fetch` + `ReadableStream` + `AbortController` 的通用 SSE 读取器）；

   - 将 `NodeQualityExplorer` 迁移重构至 `apps/web/src/features/probes/`，拆离状态 Hook 与视图组件，原引用处通过 `features/probes` Barrel 平滑接入。

7. **阶段一提交与验收**：运行 `pnpm lint`、`pnpm -r exec tsc --noEmit`、`pnpm test`、`pnpm build` 全部通过后，提交 `refactor(v2.1): normalize monorepo folder structure, shared catalogs, and biome guardrails`。

### 阶段二：两阶段探测引擎与运维持久化增强（Backend Engine & Ops）

1. **两阶段「先测活、再绑端口」探测调度器（`packages/engine-adapters/src/probe/scheduler/two-pass-runner.ts`）**：
   - **Pass 1（零端口并发测活）**：
     - 将待测节点按大组（默认每批 `120` 个节点）写入临时 Mihomo 配置，此时 `config-builder.ts` **不生成任何 `listeners` 本地代理端口**，仅启用 `external-controller` REST 接口；

     - 启动单个临时 `mihomo` 进程，通过并发池（受 `concurrency` 控制，测活阶段可适度放大至 `Math.min(concurrency * 2, 24)`）调用 `GET /proxies/{encodedName}/delay?url=https://cp.cloudflare.com/generate_204&timeout={timeoutMs}`；

     - 测活超时或失败的节点直接标记 `alive: false`、记录结果并立即通过 `onProgress` 发射 SSE 进度帧，无需进入 Pass 2。

   - **Pass 2（存活节点按需绑端口深测）**：
     - 仅收集 Pass 1 中 `alive === true` 的节点，按小组（默认每批 `32` 个存活节点）通过 `port-allocator.ts` 分配本地 `127.0.0.1` 临时 HTTP `listeners` 端口（`port-allocator.ts` 维护本轮活跃端口 `Set` 并校验绑定成功后释放，杜绝并发端口碰撞）；

     - 并发执行用户启用的解锁插件与 IP 纯净度查询（命中 7 天未过期 `ip_cache` 直接复用，不重复消耗外部 API 配额；节点落地地区不在插件 `onlyRegions` 内时直接标记跳过，不发无效请求）；

     - 若请求仅勾选基础测活或单独触发按需带宽测速（`includeSpeedTest: true`），同样复用存活节点通道并严格响应外部 `AbortSignal`，一旦前端取消立即终止 `mihomo` 子进程并清理临时工作目录。

2. **`uptimeScore` 指数滑动平均评分（`packages/db/src/repositories/health.repo.ts`）**：
   - 修改 `node_health` 表的 `ON CONFLICT(node_fingerprint) DO UPDATE` 更新表达式：
     - 首次入库节点：存活初始 `100`，离线初始 `0`；

     - 既有节点更新：按指数滑动平均 `newScore = Math.round(prevScore * 0.8 + (isAlive ? 20 : 0))`（在 SQL 层使用 `CAST(ROUND(COALESCE(node_health.uptime_score, ...) * 0.8 + ...) AS INTEGER)` 原地原子计算，兼容 SQLite 与 D1），使偶尔超时抖动的节点呈现 `80 -> 84 -> 67` 的真实稳定性梯度，为策略组黄金节点置顶提供可靠依据。

3. **Web 体检策略持久化与 `croner` 热更新（`settings.repo.ts` + `settings.routes.ts` + `apps/server-node/src/scheduler.ts`）**：
   - 在 `system_settings` 表中使用键 `'probe_config'` 存储 JSON（遵循 `ProbeConfigSchema`：`enabled: boolean`、`cron: string`、`concurrency: number`、`timeoutMs: number`、`enabledPlugins: ProbePluginId[]`、`alertWebhookUrl?: string`、`alertOnExpiryDays: number` 默认 `3`、`alertOnTrafficPercent: number` 默认 `90`、`alertOnDegradation: boolean` 默认 `true`）；

   - 新增 `GET /api/settings/probe`（若库中尚未配置，则以环境变量 `PROBE_CRON` 及 `PROBE_PLUGIN_CATALOG` 默认值初始化返回，并附带由 `croner` 计算出的 `nextRunAt` ISO 时间）与 `PUT /api/settings/probe`（校验 Cron 语法合法性，保存入库后调用注入的 `onScheduleReload(newConfig)` 回调即时重建内存中的 `Cron` 实例，无需重启 Docker 容器）。

4. **轻量运维告警推送与去重抑制（`packages/api/src/services/notifier.service.ts`）**：
   - 自适应三种主流通知格式：
     - 若 URL 含 `api.telegram.org/bot`（支持从 URL query 提取 `chat_id`）发送标准 Telegram `sendMessage` JSON；

     - 若 URL 符合 Bark 格式（含 `/push` 或自定义 Bark 域名段）发送 `{ title, body, group: 'SubDeck' }`；

     - 其他通用 Webhook（飞书 / 钉钉 / 企业微信 / 自定义端点）发送标准兼容 JSON `{ msg_type: 'text', content: { text }, text, title, events }`。

   - 在定时订阅同步结束与定时健康体检结束时检测三类异常：
     - 订阅源即将到期（`expireAt` 距离当前小于等于 `alertOnExpiryDays` 天）；

     - 订阅源流量告急（已用流量占比大于等于 `alertOnTrafficPercent`%）；

     - 模板主力质量驱动组（配置了 `requireChecks` / `requireAnyCheck` 的策略组，如 `AI`、`17890-AI`）满足条件的存活黄金节点数跌破 `minSurvivingNodes`（默认 `2`）触发降级。

   - 在 `system_settings` 的 `'alert_cooldown_state'` 中记录 `{ [alertKey]: lastSentEpochMs }`，同一告警键 24 小时内只推送一次；同时提供 `POST /api/settings/probe/test-webhook` 供前端一键测试连通性。

5. **阶段二提交与验收**：补充 `two-pass-runner.test.ts`、`health.repo.test.ts`（验证多轮 EMA 衰减与恢复曲线）、`notifier.service.test.ts`（验证三类阈值与 24h 冷却抑制），全部单测通过后提交 `feat(probe): add two-pass liveness scheduler, EMA uptime score, persisted cron config, and webhook alerts`。

### 阶段三：前端交互打磨与可视化闭环（Frontend UX Polish）

1. **节点流水线沙盒接入真实节点池与体检徽章（`apps/web/src/features/templates/`）**：
   - 新增 `hooks/usePipelineSandbox.ts`：通过 `queryKeys` 读取已同步的真实订阅源与手动节点列表，以及最新 `node_health` 映射表（`Map<string, NodeHealthRecord>`）；

   - 在 `NodePipelineTab.tsx` 沙盒预览区顶部新增分段切换器：`真实节点池（含体检徽章）` / `内置示例节点`（当系统已有真实节点时默认选中真实节点池，空库时自动回退示例节点）；

   - 在真实节点模式下将 `nodeHealthMap` 传入 `runNodePipeline(nodes, pipeline, { nodeHealthMap })`，顶部统计条实时展示「原始节点总数 → 过滤去重后存活数 → 已注入解锁徽章节点数」，支持按订阅源或地区快速过滤预览列表，让 `clean_badges`（如 `🇯🇵 花云·日本 01 · 0.5x · IEPL · 家宽 · GPT⁺ NF`）所见即所得。

2. **节点质量看板全功能闭环（`apps/web/src/features/probes/`）**：
   - **动态插件筛选**：`NodeQualityToolbar.tsx` 直接遍历 `@subdeck/shared` 的 `PROBE_PLUGIN_CATALOG`（按 AI、流媒体、区域流媒体、社媒抓取、CF 风险分组）渲染筛选下拉框，彻底消除原先只写死 6 项的遗漏。

   - **四维排序与筛选全选**：`useNodeQualityFilter.ts` 支持 `默认顺序`、`延迟从低到高`、`风险分从低到高`、`解锁项从多到少`、`带宽从高到低`（离线或无数据项永远置底），并在工具栏提供 `全选当前筛选 (N)` 与 `清空选择` 按钮，方便一键筛选出特定地区家宽节点后批量触发按需测速或重测。

   - **一键中止检测**：`useProbeStream.ts` 持有当前探测请求的 `AbortController`；探测进行中工具栏展示醒目的 `停止检测` 按钮，点击后调用 `controller.abort()`，前端进度条平滑收尾并保留本轮已流入的节点体检结果，后端同步回收临时 `mihomo` 子进程。

   - **体检定时与告警设置抽屉（`ProbeScheduleDrawer.tsx`）**：在质量看板右上角新增「定时与告警设置」按钮，可视化编辑定时开关、Cron 预设快捷芯片（`每 6 小时` / `每日凌晨 04:00 闲时` / `每 12 小时` / 自定义表达式）及下次执行时间预览、默认勾选插件集（与手动面板双向联动，刷新不丢失）以及告警 Webhook 地址与「发送测试通知」按钮。

3. **Profile 发布配置可视化设备端选择器（`apps/web/src/features/profiles/`）**：
   - 新增 `PlatformRoleSelector.tsx`，读取 `@subdeck/shared` 的 `PLATFORM_ROLES` 渲染 5 种模式卡片/单选组（默认 `auto` 自动识别客户端 UA，可选固定 `router` 软路由、`desktop` 桌面端、`mobile` 移动端、`all` 全端保留）；

   - 在 `packages/db` 的 `profiles` 配置 JSON（或既有扩展配置列，保持向后兼容零破坏迁移）中持久化 `defaultPlatform` 字段：当订阅请求 `/sub/:token` 未显式携带 `?platform=` 查询参数时，优先使用 Profile 绑定的 `defaultPlatform`（若为 `auto` 则按请求 `User-Agent` 自动判定 OpenClash / Clash Party / Sing-box Android），同时在 Profile 列表卡片上直观显示设备端徽章。

4. **阶段三提交与验收**：补充前端过滤排序与真实沙盒纯逻辑单测，运行全套门禁并通过 Vite 生产构建体积检查后，提交 `feat(web): add real-node pipeline sandbox, full probe explorer controls, schedule drawer, and profile platform selector`。

## 5. 执行红线与全量验收门禁（Agent Checklist）

Coding Agent 在执行本方案时，必须严格遵守以下既有业务红线，不得引入任何回归：

- **节点命名稳定性铁律**：严禁把实时延迟（`ms`）、测速带宽（`MB/s`）或欺诈百分比（`fraud%`）写入节点名称字符串，防止 OpenClash / Clash Party 刷新订阅后丢失用户手动选定的节点；手动添加节点（`isManual: true`）默认保留用户原始手写名称。

- **多端口与规则注释保留铁律**：严禁改动 `7890` / `17890`（`custom_direct` 派生 `17890-AI` 等）/ `27890` 的既有路由语义，以及 `yaml.parseDocument` 对用户手写 `+rules` 注释的无损保留能力。

- **按需测速省流铁律**：带宽下载测速（`speedMbps`）在后台 `croner` 定时任务中必须强制关闭（`includeSpeedTest: false`），仅允许用户在 Web 界面显式勾选节点触发。

### 最终交付前必跑的 4 道硬门禁

| 门禁序号                     | 验证命令                    | 通过标准                                                                                                      |
| ---------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Gate 1：代码规范与跨端边界   | `pnpm lint`                 | `EXIT=0`，0 error，无任何 `node:*` 或 `@subdeck/engine-adapters` 越界导入                                     |
| Gate 2：全仓类型安全         | `pnpm -r exec tsc --noEmit` | 全部 Workspace 包 `EXIT=0`，无隐式类型破坏                                                                    |
| Gate 3：全量单元与架构测试   | `pnpm test`                 | 既有 82 项测试 + 新增架构边界、两阶段探测、EMA 评分、告警冷却与筛选排序测试 100% 通过                         |
| Gate 4：三端生产构建与包体积 | `pnpm build`                | `server-cf`、`server-node`、`web` 全部 `EXIT=0`；`web` 主入口 JS chunk 保持在 `60 kB` 以内且零 chunk 体积警告 |
