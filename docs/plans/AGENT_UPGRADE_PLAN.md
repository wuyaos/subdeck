# SubDeck v2 架构升级与实施方案（Agent 执行规范书）

> **目标读者**：负责在本仓库（`D:\work\project\person\subdeck`）执行编码、测试与验证的 Coding Agent。
> **核心目标**：在不破坏 SubDeck「轻量低内存、零原生 C++ 编译依赖、Node.js 24+ 与 Cloudflare Workers + D1 双运行时（并兼容未来 Windows/Android Tauri 客户端）」基因的前提下，完成 **前端可视化/YAML 双模式操作升级、多订阅稳定清爽重命名、多端口与跨端进程规则编排、内联分流模拟器、以及插件化六维节点质量与流媒体/AI 解锁体检引擎**。

---

## 1. 架构红线与设计守则（执行前必读）

1. **死守 `@subdeck/shared` 与 `@subdeck/engine` 100% 纯函数同构边界**
   - 这两个包**严禁引入任何 `node:*` 模块或数据库查询 I/O**。
   - 所有节点清洗、多订阅重命名、质量过滤、黄金节点置顶排序、防空组阶梯软降级均必须是**确定性纯函数**（输入 `(ir, nodesWithHealth)` → 输出编译结果与诊断），从而确保 **React 浏览器前端毫秒级本地沙盒预览、Node 服务端、Cloudflare Workers 与未来移动端 100% 共享同一套逻辑**。
2. **零 C++ 原生编译依赖**
   - 严禁引入 `better-sqlite3`、原生 C 绑定的 `maxmind` 等包，确保 `Dockerfile`（`node:24-alpine`）零编译工具链构建与 `apps/server-cf`（esbuild `--platform=browser`）100% 通过。
3. **不重复造轮子，也不引入巨型重包**
   - 严禁手写正则去解析带注释的 YAML（直接复用仓库已安装的 `yaml` v2 `parseDocument` AST API）。
   - 严禁手写 IPv4/IPv6 CIDR 位运算（统一使用 `ipaddr.js`）。
   - 严禁引入 `monaco-editor`（统一使用按需 `React.lazy` 懒加载的 CodeMirror 6 `@uiw/react-codemirror` + `@codemirror/lang-yaml`）。
4. **前端渐进式披露与导航克制**
   - 保持 `apps/web/src/components/layout/AppShell.tsx` 现有的 **5 个一级导航菜单不变**（总览面板、订阅与节点池、策略模板工坊、分发中心、系统与备份），严禁堆砌新的一级侧栏入口。
   - 坚持**「左配置 · 右实时反馈」**与**「默认极简预设 · 高级按需展开 · 右上角一键切换 `[🎨 可视化 | 💻 YAML]`」**。

---

## 2. 依赖复用与新增选型清单（Bill of Materials）

### 2.1 仓库已安装、必须直接复用的现成能力（零新增依赖）

| 能力领域                               | 已安装包与位置                               | 指定复用方式                                                                                                                |
| :------------------------------------- | :------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------- |
| **保留 `# 注释` 的 YAML AST 双向转换** | `yaml@^2.7.1`（`shared` / `engine` / `api`） | 使用 `parseDocument(src)` 读写 `YAMLSeq` / `Scalar` / `YAMLMap` 节点的 `commentBefore` 与 `comment` 属性                    |
| **代理隧道并发 HTTP 探测客户端**       | `undici@^7.5.0`（`apps/server-node`）        | 使用 `new ProxyAgent('http://127.0.0.1:{port}')` + `undiciFetch` 访问本地 Mihomo 回环端口                                   |
| **跨运行时体检实时进度推送**           | `hono@^4.7.10`（`packages/api`）             | 使用 `import { streamSSE } from 'hono/streaming'`，同时兼容 Node 与 Cloudflare Workers                                      |
| **单事务批量写库与 SQLite WAL**        | `packages/db`（`dbRuntime.runBatch()`）      | `adapter-local.ts` 已启用 `WAL` 与 `BEGIN IMMEDIATE` 批事务；`adapter-d1.ts` 已对接 `d1.batch()`，直接调用 `runBatch` 即可  |
| **前端毫秒级本地清洗与匹配计算**       | `@subdeck/engine`（Workspace 内部包）        | 在 `apps/web/package.json` 声明 `"@subdeck/engine": "workspace:*"`，前端直接调用 `runNodePipeline` 与 `evaluateNodeMatcher` |

### 2.2 允许新增的 5 组轻量成熟开源库

执行对应迭代时，按以下命令在指定子包安装：

```bash
# Iteration 1：引擎 CIDR 计算 + 前端工作区复用、拖拽、YAML 编辑器与虚拟列表
pnpm --filter @subdeck/engine add ipaddr.js
pnpm --filter @subdeck/web add @subdeck/engine@workspace:* @dnd-kit/core @dnd-kit/sortable @dnd-kit/modifiers @dnd-kit/utilities @tanstack/react-virtual @uiw/react-codemirror @codemirror/lang-yaml

# Iteration 2：服务端跨平台零依赖 Cron 调度器（自带防重入保护）
pnpm --filter @subdeck/api add croner
```

---

## 3. 权威技术参考文档与开源实现链接（Agent 查阅基准）

> **重要提示**：编写流媒体/AI 解锁判定请求头、状态码与Mihomo/Sing-box 配置生成逻辑时，**严禁凭空猜测接口协议**，请直接对照以下核实过的官方文档与开源代码：

### 3.1 流媒体 / AI / CF 双位置 / 4 源 ISP 探测权威开源参考

- **`subs-check-pro` 平台探测包（Go 参考实现）**——含 `CheckCloudflare`（出口位置与 CF CDN 位置双检测）、`CheckOpenAI`、`CheckGemini`、`CheckCopilot`、`CheckNetflix`、`CheckDisney`、`CheckYoutube`、`CheckTikTok`、X 以及 4 渠道免费 ISP API 轮询（`ipapi.is` / `proxycheck.io` / `iplocate.io` / `ipdata.co`）：
  - Go Package API 文档：<https://pkg.go.dev/github.com/sinspired/subs-check-pro/v3/check/platform>
  - 仓库主页与配置示例：<https://github.com/sinspired/subs-check-pro> ｜ <https://raw.githubusercontent.com/sinspired/subs-check-pro/main/config/config.yaml.example>
  - 特性与 `/24` 网段相似度打散说明：<https://raw.githubusercontent.com/wiki/sinspired/subs-check-pro/Features-Details.md>
- **原版 `beck-8/subs-check` 检测结果结构与阶段流水线参考**：
  - Go Package 文档：<https://pkg.go.dev/github.com/beck-8/subs-check/check>
  - 仓库主页：<https://github.com/beck-8/subs-check>
- **港台日特色流媒体（Bilibili 港澳台 `playurl`、巴哈姆特动画疯 `getdeviceid.php`、AbemaTV、DMM）权威判定逻辑**：
  - `RegionRestrictionCheck` 脚本源码：<https://github.com/lmc999/RegionRestrictionCheck/blob/main/check.sh>

### 3.2 Mihomo 与 Sing-box 官方内核配置规范

- **Mihomo `listeners` 多端口独立绑定 `proxy` 出站规范**（用于多端口分流及单进程无锁并发探测）：
  - <https://wiki.metacubex.one/en/config/inbound/listeners/>
  - <https://wiki.metacubex.one/en/config/inbound/>
- **Mihomo 全局配置（`external-controller`、`unified-delay`、路由器推荐 `find-process-mode: off`）**：
  - <https://wiki.metacubex.one/en/config/general/>
- **Mihomo RESTful API（`GET /proxies/{name}/delay`、`PUT /configs?force=true`）**：
  - <https://wiki.metacubex.one/en/api/>
- **Sing-box 1.12+ 路由规则（`inbound`、`process_name`、`process_path`、`process_path_regex`、`package_name`）**：
  - 路由规则文档：<https://sing-box.sagernet.org/zh/configuration/route/rule/>
  - Android 端限制（无 `process_name` 权限，须用 `package_name`）：<https://sing-box.sagernet.org/clients/android/features/>

### 3.3 选型库官方 API 文档

- **`eemeli/yaml` v2（`parseDocument` 与 Comments AST 保留）**：<https://eemeli.org/yaml/>
- **Hono Streaming Helper（`streamSSE`）**：<https://hono.dev/docs/helpers/streaming>
- **`ipaddr.js`（IPv4/IPv6 解析与 `match` CIDR 子网匹配）**：<https://github.com/whitequark/ipaddr.js/>
- **`croner`（Cron 调度、时区与防重入 `protect: true`）**：<https://www.npmjs.com/package/croner>
- **`dnd-kit`（React 拖拽排序）**：<https://dndkit.com/>
- **`@tanstack/react-virtual`（虚拟滚动表格）**：<https://www.npmjs.com/package/@tanstack/react-virtual>
- **`@uiw/react-codemirror`（React CodeMirror 6 YAML 编辑）**：<https://www.npmjs.com/package/@uiw/react-codemirror>

---

## 4. 核心模块详细技术规格

### 4.1 单一扩展 `CustomRule`、跨四端进程分类与多端口同步（`shared` + `engine`）

#### A. Schema 向后兼容扩展（`packages/shared/src/ir/schema.ts`）

不另建平行的“规则包”数据结构，直接在 `CustomRuleTypeSchema` 与 `CustomRuleSchema` 上做向后兼容扩展：

1. **`CustomRuleTypeSchema` 新增**：`'PROCESS-PATH'`、`'PROCESS-PATH-REGEX'`。
2. **`DevicePlatformSchema`**：`z.enum(['desktop', 'router', 'mobile'])`。
3. **`CustomRuleSchema` 扩展可选字段**（旧版单 `value` 数据 100% 原生兼容）：
   - `values?: string[]`：多值气泡数组（若存在且非空，编译时与 `value` 合并去重展开为多条底层规则；单值时仍兼容 `value`）。
   - `groupTitle?: string`：可视化规则分组卡片标题（与 YAML 编码模式下的 `# — 标题 —` 区块注释双向映射）。
   - `ports?: string[]`：生效端口作用域，默认 `['main']`（`'main'` 代表主端口 `7890`/TUN，其余元素对应 `PortBinding.id`，例如 `'ai'` 对应 `17890`）。
   - `portTargets?: Record<string, TargetRef>`：可选的子端口目标显式覆盖；**未配置时走「约定自动路由」**。
   - `platforms?: ('desktop' | 'router' | 'mobile')[]`：适用设备端；留空或 `undefined` 代表全端通用。

#### B. 跨四端进程规则防呆矩阵（解决进程规则在软路由/手机的语义冲突）

前端录入进程类规则（或从 YAML 解析导入）时，**显式展示适用端胶囊**并按以下规则智能默认预选（允许用户随时手动点击修改）：

| 规则类型与匹配值特征                                                         | 默认预选 `platforms` | 各平台编译器输出规范                                                                                                                                                                         |
| :--------------------------------------------------------------------------- | :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 含 `.exe` / `.dll` 或 Windows 盘符路径（如 `Weixin.exe`、`C:\...\node.exe`） | `['desktop']`        | 仅桌面端输出；`router` 与 `mobile` 编译时自动跳过                                                                                                                                            |
| 符合 Android 包名正则 `ANDROID_PKG_RE`（如 `com.tencent.mm`）                | `['mobile']`         | 仅移动端输出；`singbox.ts` 自动输出为 `package_name` 字段                                                                                                                                    |
| 无后缀进程名或 Unix 路径（如 `node`、`tailscaled`、`python3`）               | `['desktop']`        | **默认不下发给 `router`（防止误劫持软路由自身同名进程）**；若用户手动点亮 `router`，前端显示内联提示：_“软路由仅能匹配路由器本机进程，无法识别局域网设备进程（局域网分流请用 SRC-IP-CIDR）”_ |
| 软路由守护进程（用户显式将 `platforms` 设为 `['router']`，如 `mosdns`）      | `['router']`         | 仅软路由输出；当编译目标平台为 `router` 且无任何软路由进程规则时，Mihomo 配置可默认输出 `find-process-mode: off` 降低路由器开销                                                              |

- **分发中心与订阅参数联动**：
  - `profiles` 表 `queryOverridesJson`（或新增可选字段）支持设置 `platform: 'all' | 'desktop' | 'router' | 'mobile'`（默认 `'all'`）。
  - `/sub/:token` 支持 URL 参数 `?platform=desktop|router|mobile` 实时覆盖；当 `platform === 'auto'` 时，可根据请求 `User-Agent`（如 `OpenClash` → `router`，`ClashMetaForAndroid` / `SFA` → `mobile`，`Mihomo Party` / `Clash Party` / `Clash Verge` → `desktop`）识别。

#### C. 多端口（`7890` / `17890`）约定自动路由与 Sing-box 多端口补齐

1. **约定优于配置（零多余下拉框）**：
   - 当某条 `CustomRule` 的 `ports` 包含子端口 `binding.id`（如 `17890` 对应的 `'ai'`）且未显式设置 `portTargets[binding.id]` 时：
     - 若主 `target` 为内置 `DIRECT` / `REJECT` / `REJECT_DROP` → 子端口直接使用该内置动作；
     - 若主 `target` 为策略组（如 `id: 'ai'` 或名称含 `AI` / `刮削`）→ 自动在 `ir.groups` 中查找带该端口号前缀或同角色的子端口专属组（如 `17890-AI`、`17890-刮削`），若未找到则回退至该 `PortBinding.target`（如 `17890-代理`）。
2. **双内核编译器同步对齐**：
   - `packages/engine/src/compilers/mihomo.ts`（及 `mihomo-js.ts`）：将命中子端口的 `CustomRule` 按 `position`（`top` 置于 `acl-lan` 之后、规则集之前；`before-final` 置于 `MATCH` 之前）编译进 `sub-rules[sub-port-{id}]`；同时在高级 YAML 覆写合并器中支持 Mihomo Party 的 `+rules:`（前置插入）与 `sub-rules.+sub-port-xxx:` 语法。
   - `packages/engine/src/compilers/singbox.ts`：补齐 `ir.portBindings` 编译！为每个启用的 `PortBinding` 生成额外的 `mixed` `inbound`（`tag: "port-{id}"`, `listen_port: binding.port`），并在 `route.rules` 最前部用 `"inbound": ["port-{id}"]` 编译对应的 `direct-proxy` 或子端口规则链，实现与 Mihomo 100% 对等的三端口能力。

---

### 4.2 全局「🎨 可视化 ↔ 💻 YAML 编码」双向无损双模式（`engine` + `web`）

不自创任何私有 DSL，所有编码视图统一使用标准 **YAML**，并通过 `yaml.parseDocument()` 保留注释：

1. **自定义分流规则双模式（`RuleCardsEditor`）**：
   - **🎨 可视化模式**：按 `groupTitle` 聚合显示为分组卡片；同 `groupTitle + type + target + ports + platforms` 的相邻规则可在界面上聚合为**单行多值气泡输入框**（`ChipInput`），内置常用快捷气泡库（一键点选 `Weixin.exe`、`tailscaled.exe`、`node.exe`、`frp` 等）。
   - **💻 YAML 编码模式**：按需懒加载 CodeMirror 6 YAML 编辑器，支持标准 Clash `+rules:` 列表格式：

     ```yaml
     # — 直连进程（仅桌面端生效）— [ports: main, ai] [platforms: desktop]
     - "PROCESS-NAME,Weixin.exe,DIRECT"
     - "PROCESS-NAME,tailscaled.exe,DIRECT"

     # — node 型 CLI agent 走 AI — [ports: main, ai] [platforms: desktop]
     - "PROCESS-NAME,node.exe,AI"
     ```
   - **双向无损保障**：解析时读取节点 `commentBefore` 提取分组标题 `# — ... —` 及可选内联元数据标签（未写标签时走智能默认推断），语法错误时在编辑器底部显示行号提示并阻止切换到破损状态。
2. **整份模板双模式（`TemplatesPage`）**：
   - 顶部工具栏提供切换至 `TemplateIR YAML` 源码编辑器的开关，实时运行 `TemplateIRv1Schema.safeParse` 给出行级校验反馈。

---

### 4.3 多订阅稳定重命名引擎与「名称稳定性契约」（`shared` + `engine` + `web`）

#### A. 名称稳定性契约（防止客户端手动选定节点每次更新被重置）

1. **浮动数值默认绝不入名**：延迟毫秒数（`95ms`）、测速吞吐（`15.2MB/s`）、具体风险百分比（`6%`）**默认严禁拼入节点 `name`**（全部在前端「节点质量探索大表」展示并用于后台组内排序），只允许稳定的定性徽章（如 `家宽`、`原生`、`GPT⁺`、`Claude`、`NF`）进入名称。
2. **稳定槽位编号（Stable Slot Indexing）**：编号在按订阅源原始顺序（或稳定 `dedupKey` 顺序）上按 **`(sourceId, region)` 独立计数**（花云的日本排 `01..10`，Yue 的日本独立排 `01..08`），不因单次某节点临时超时或另一家机场增删节点而引发全局序号错位。
3. **自建节点原名保护**：`node.meta?.isManual === true`（或订阅源单独勾选了 `preserveOriginalName`）时，默认**保留用户手写原名**，仅自动补齐缺失的前置国旗并追加实测质量徽章。
4. **全客户端字符安全**：统一使用 `·` 作为分隔符，CF 双位置偏移使用 `HK→US`（不用易乱码的上下标），并在 `p1-targets.ts`（Surge / Loon / QX）出口自动清洗转义残留的英文 `,` 与 `=`。

#### B. 渐进式 3 档命名预设（`NodePipeline.rename`）

在 `NodePipelineSchema.rename` 中新增向后兼容字段 `preset: z.enum(['clean_badges', 'classic', 'custom']).default('classic')`（新建模板推荐默认 `'clean_badges'`，既有模板保持 `'classic'` 不破坏用户现有输出）：

- **档位 1：✨ 清爽标准风（`clean_badges`）**
  - 支持 3 种来源排版（默认 **`flag_first` 国旗左对齐 · 来源居中**：`🇯🇵 花云·日本 01 · 0.5x · IEPL · 家宽 · GPT⁺ NF`；可选 `prefix_bracket` `[花云] 🇯🇵 日本 01...` 或 `suffix` `... · 花云`；支持 `autoHideSingleSource: true` 单订阅自动隐藏来源名）。
  - 自动剥离机场广告/网址/乱码括号，内置高价值线路词白名单提取器（捕获 `IEPL`、`IPLC`、`专线`、`BGP`、`家宽`、`原生`、`游戏`、`直连`）。
  - `1x` 标准倍率自动隐藏；解锁徽章默认按优先级最多展示前 `maxUnlockBadges`（默认 `4`）个，保持客户端清爽。
- **档位 2：🪄 原名精修风（`classic`）**：即现有流水线逻辑。
- **档位 3：🛠️ 自定义积木风（`custom`）**：仅点选时展开拖拽积木条调整字段顺序与显隐。
- **右侧实时清洗对比沙盒（`NodePipelineTab.tsx`）**：改为左右双栏，右侧直接在浏览器调用 `@subdeck/engine` 的 `runNodePipeline`，毫秒级展示 `输入总数 → 过滤剔除数（悬浮查看命中的过滤规则）→ 去重合并数 → 最终保留列表（原名 → 新名逐行高亮对比）`。

---

### 4.4 跨平台插件化六维节点体检引擎（`db` + `api` + `server-node` + `Dockerfile`）

#### A. 极简高扩展数据库表（`packages/db/src/schema.ts` + SQL 迁移）

仅新增 2 张表，通过 `dedup_key`（复用 `@subdeck/engine` 的传输层节点去重指纹哈希）关联节点，订阅重新拉取后历史体检结果依然自动命中：

1. **`node_health` 表**：
   - `dedupKey` (`text`, PK)：节点唯一连接指纹哈希
   - `alive` (`integer`, boolean)：最近一次测活状态
   - `latencyMs` (`integer`, nullable)：HTTP 204 统一延迟
   - `uptimeScore` (`integer`, default 100)：滑动在线健康分（0–100）
   - `exitIp` (`text`, nullable)、`exitRegion` (`text`, nullable)：常规访问出口 IP 与真实 ISO 国家码
   - `cfStatus` (`text`, nullable)：`'ok_same'` | `'ok_drift'` | `'blocked'` | `'non_cf'`
   - `cfRegion` (`text`, nullable)：Cloudflare `/cdn-cgi/trace` `loc=` 识别国家码
   - `cnRedirect` (`integer`, default 0)：是否触发 Google/YouTube 送中
   - `ispType` (`text`, nullable)：`'residential'`（家宽）| `'hosting'`（机房）| `'business'` | `'mobile'`
   - `isNativeIp` (`integer`, nullable)：是否原生 IP（1 原生 / 0 广播）
   - `fraudScore` (`integer`, nullable)：0–100 欺诈风险分
   - `speedKbps` (`integer`, nullable)：按需抽测峰值速度（KB/s）
   - `checksJson` (`text`, default `'{}'`)：**开放扩展 JSON** `Record<string, { ok: boolean; badge: string; detail?: string; region?: string }>`
   - `checkedAt` (`integer`, notNull)
2. **`ip_cache` 表**（大幅节省免费 API 额度，7 天 TTL）：
   - `ip` (`text`, PK)、`country` (`text`)、`asn` (`text`)、`org` (`text`)、`ispType` (`text`)、`isNative` (`integer`)、`fraudScore` (`integer`)、`provider` (`text`)、`expiresAt` (`integer`, index)

#### B. 声明式 `ProbePlugin` 注册表（新增检测平台仅需 20 行文件）

在 `packages/api/src/services/probes/plugins/` 下按统一接口注册 6 大类可独立开关的探测器：

- **`ai` 类**：`openai`（区分 Web 与 API/App `GPT⁺`）、`claude`（`Claude`）、`gemini`（`GM`）、`copilot`（`CP`）
- **`cf_geo` 类**：Cloudflare `/cdn-cgi/trace` 双位置与 5 秒盾可用性、Google 搜索/YouTube 送中诊断
- **`ip_purity` 类**：优先查 `ip_cache`（未过期直接返回）；未命中时在已配置或免 Key 可用的 `ipapi.is` / `proxycheck.io` / `iplocate.io` / `ipdata.co` 间轮询并故障自动切换，结果写入 `ip_cache`
- **`streaming` 类**：`netflix`（全解锁 `NF` / 仅自制 `NF*` + 区号）、`disney`（`D+`）、`youtube`（`YT`）、`tiktok`（`TK`）、`spotify`
- **`regional` 类**（声明 `onlyRegions: ['HK', 'MO', 'TW', 'JP']`，欧美节点自动跳过不发请求）：`bilibili_hmt`（`Bili`）、`bahamut`（`Baha`）、`abema`、`dmm`
- **`scrape` 类**：`x_twitter`（`X`）、`tmdb`、`javdb` 等常见影视刮削源过盾可达性（`Scrape`）
- _(可选手动触发)_ **按需吞吐测速**：定时任务默认关闭以保护机场流量，仅在前端勾选指定节点点「测速」时按 `downloadMb` 上限执行；同时在订阅解析器中支持**反向提取外部 `subs-check-pro` 已打在节点名上的解锁与风险标签**，无缝兼容外部上游。

#### C. 跨平台 `ProbeAdapter` 与防封/防卡死机制

1. **内核自动发现（Windows 本地开发与 iStoreOS Docker 零配置通吃）**：
   - `ManagedCoreProbeAdapter` 按以下顺序查找二进制：
     1. `process.env.MIHOMO_BIN_PATH`
     2. `./data/bin/mihomo`（Windows 下 `mihomo.exe`）
     3. Windows 常见客户端内置路径：`C:\Program Files\Clash Party\resources\sidecar\mihomo.exe`、`%LOCALAPPDATA%\Programs\Clash Party\resources\sidecar\mihomo.exe`、`C:\Program Files\Mihomo Party\resources\sidecar\mihomo.exe`、`C:\Program Files\Clash Verge\resources\sidecar\verge-mihomo.exe`
     4. 系统 `PATH` 中的 `mihomo`
   - `Dockerfile` 改造：在 `builder` 阶段根据 `TARGETARCH`（`amd64` / `arm64`）拉取静态 `mihomo-linux-${TARGETARCH}` 解压至 `/usr/local/bin/mihomo` 并拷贝进 `runner` 镜像。平时**不启动守护进程（0 常驻内存）**。
2. **三重防封与链式落地保护**：
   - **同 `/24` 网段最大间距洗牌**：调用 `ipaddr.js` 按节点入口 IP `/24`（或主域名）分组交错排列，防止连续并发打死同一机场入口。
   - **链式中转落地节点自动挂 `dialer-proxy`**：若待测节点属于某 `RelayGroup.landingMembers`（或自建节点配置了前置代理），临时 Mihomo 配置自动把可用前置节点一并写入并绑定 `dialer-proxy`，避免国内直连测海外自建落地被误判为死节点。
   - **单进程多 `listeners` 无锁并发 + 单事务批量落盘**：阶段 1 调 `/proxies/{name}/delay` 测活；阶段 2 对存活节点按每批最多 48 个生成 `127.0.0.1` 临时混合端口 `listeners` 并行跑选中插件；进度通过 `streamSSE` 推送，结果经 `dbRuntime.runBatch()` 一次性批量 UPSERT（若整批测活率低于 10% 且节点数 ≥ 10，判定本机网络异常，跳过覆盖既有健康数据）。
3. **云端/移动端上报接口**：提供 `POST /api/probes/ingest`（鉴权 Token），使 Cloudflare Workers 部署版或无内核轻量端可直接接收内网推送的体检快照。

---

### 4.5 质量驱动策略编排、纯函数防空组与 `mihomo-js` 质量内联（`shared` + `engine`）

1. **`NodeMatcherSchema` 与策略组质量排序（`ProxyGroupSpecSchema`）**：
   - `NodeMatcherSchema` 新增可选质量条件：`onlyAlive?: boolean`、`excludeCfBlocked?: boolean`、`excludeCnRedirect?: boolean`、`maxFraudScore?: number`、`ispTypes?: ('residential' | 'hosting' | 'business' | 'mobile')[]`、`requireChecks?: string[]`（或 `requireAnyCheck?: string[]`，如 AI 组要求命中 `['openai', 'claude', 'gemini']` 之一）、`preferActualRegion?: boolean`（按探测真实落地国匹配 `regions`）。
   - `ProxyGroupSpecSchema` 新增可选 `qualitySort?: { enabled: boolean; prioritizeResidential?: boolean; preferredChecks?: string[] }`：开启后（推荐在 `AI`、`17890-AI` 等单选展开组启用），组内动态节点按 `家宽/原生加分 → 命中 preferredChecks 数量 → 低欺诈风险分 → 低延迟 → 订阅源优先级` 自动排在列表最顶端。
2. **纯函数阶梯软降级防空组（Graceful Degradation）**：
   - 在 `@subdeck/engine` 节点匹配阶段，若某策略组因上述质量过滤导致命中节点数少于 `minSurvivingNodes`（默认 `2`），纯函数自动按以下阶梯逐级回退直至满足保底数量（并向 `diagnostics` 推入 `QUALITY_FILTER_DEGRADED` 提示）：
     `Step 1 放宽家宽/风险分限制` → `Step 2 放宽特定平台解锁限制（仅保留存活与防送中）` → `Step 3 回退至基础地区/关键词匹配（忽略体检表）`，**100% 杜绝客户端出现空组断网**。
3. **`mihomo-js` 覆写脚本内联紧凑质量字典**：
   - 在 `packages/engine/src/compilers/mihomo-js.ts` 编译时，若传入了 `nodeHealthMap`，将存活、徽章、真实地区与综合质量分生成紧凑短哈希索引内联进导出的 JS 脚本中：在客户端本地先对 `config.proxies` 按质量分排序（使 Mihomo `include-all: true` 组自动置顶黄金节点），再执行清爽重命名与失效节点过滤。

---

### 4.6 前端交互重构与带规则集缓存的内联分流模拟器（`api` + `web`）

1. **`SourcesPage.tsx` 升级（不加一级菜单）**：
   - 顶部视图切换：`[📡 订阅源与体检评分卡]`（每个源展示存活率、AI/流媒体解锁率进度条、家宽占比、拖拽调整订阅源优先级与「一键体检」按钮）与 `[🔍 全节点质量探索大表]`（基于 `@tanstack/react-virtual`，支持按地区、协议、存活、家宽/原生、任意解锁徽章、`🇭🇰→🇺🇸` 漂移预警筛选排序，支持勾选节点单测解锁或按需测速）。
2. **`StrategyRoutingTab.tsx`（1,779 行）模块化瘦身与交互升级**：
   - 拆分为 `apps/web/src/features/templates/routing/` 下的 4 个高内聚组件（每文件控制在 350 行以内）：
     - `InlineRouteSimulator.tsx`：工作台顶部单行分流诊断栏（输入域名 / IP / 进程名 + 选择端口 `7890` / `17890` / `27890` + 平台角色），调用后端 `POST /api/templates/simulate-route`（后端缓存解析 `.list`/`.yaml` 文本规则集并用 `ipaddr.js` 匹配 CIDR），在当前规则列表与右侧 `ClientVisualGraph` 上**原位高亮命中的具体规则集、匹配子规则行及最终策略组**。
     - `ProxyGroupListEditor.tsx`：接入 `@dnd-kit/sortable` 丝滑拖拽排序；内嵌 `GroupMemberBuilder` 动态条件实时显示 **「当前命中 N 个节点（点击预览名单 / 0 命中标黄预警）」**。
     - `CustomRulesDualEditor.tsx`：可视化分组气泡卡片（含一键 `[同步 17890]` 胶囊与跨端设备标签）↔ CodeMirror 6 Clash `+rules` YAML 双模编辑器；支持多选规则批量改指向。
     - `useUndoableTemplate.ts`：统一提供 30 步 `Ctrl+Z` / `Ctrl+Y` 撤销重做、`Ctrl+S` 快捷键保存，以及在只读内置预设上修改时一键弹窗「自动派生为自定义模板并保留当前修改（Fork-on-Edit）」。

---

## 5. 分阶段迭代执行路线与验收清单（Agent Checklist）

> **执行建议**：严格按以下 3 个独立可交付迭代推进，**每个迭代结束必须跑通全量测试、类型检查与构建后再进入下一迭代**。

### Iteration 1：引擎规则/重命名升级 + 前端双模式与交互重构 + 分流模拟器

- [ ] 安装 `ipaddr.js`（`@subdeck/engine`）及 `@dnd-kit/*`、`@tanstack/react-virtual`、`@uiw/react-codemirror`、`@codemirror/lang-yaml`、`@subdeck/engine`（`@subdeck/web`）。
- [ ] 完成 `CustomRuleSchema`（`PROCESS-PATH*`、`values[]`、`ports[]`、`platforms[]`、`groupTitle`）与 `NodePipeline.rename`（3 档预设、多订阅稳定槽位编号、国旗对齐排版、自建原名保护、线路词提取、P1 字符安全）升级，补充 `@subdeck/shared` 与 `@subdeck/engine` 单元测试。
- [ ] 对齐 `mihomo.ts`、`mihomo-js.ts` 与 `singbox.ts` 的多端口子规则编译、跨平台进程/Android `package_name` 编译以及 `/sub/:token?platform=` 过滤。
- [ ] 实现基于 `yaml.parseDocument` 的保留注释 YAML ↔ 可视化规则卡片双向转换器及单测。
- [ ] 实现后端 `POST /api/templates/simulate-route`（复用文本规则集拉取缓存 + `ipaddr.js`）。
- [ ] 重构前端：`NodePipelineTab` 左右双栏实时清洗对比沙盒；拆分 `StrategyRoutingTab` 接入拖拽排序、实时命中胶囊、`useUndoableTemplate`（Fork-on-Edit + `Ctrl+Z`）与顶部内联分流模拟栏。
- [ ] **验收门禁**：`pnpm -r test && pnpm -r typecheck && pnpm -r build` 全部 0 错误通过。

### Iteration 2：跨平台插件化六维体检引擎 + 全节点质量探索大表

- [ ] 安装 `croner`（`@subdeck/api`）。
- [ ] 在 `packages/db` 新增 `node_health` 与 `ip_cache` 表（更新 Drizzle Schema 与自动迁移 DDL），确保本地 `node:sqlite` 与 D1 测试通过。
- [ ] 实现 `ProbePlugin` 注册表与 6 大类可开关插件（对照第 3.1 节开源参考链接实现 AI、CF 双位置与送中、4 源缓存 ISP/家宽/风险分、国际流媒体、港台日流媒体 `onlyRegions`、刮削过盾、手动按需测速）+ `subs-check-pro` 上游节点名标签反向提取器。
- [ ] 实现 `ManagedCoreProbeAdapter`（自动发现 Windows `Clash Party` sidecar `mihomo.exe` / Docker `/usr/local/bin/mihomo`，含 `/24` C 段洗牌、链式落地 `dialer-proxy`、单进程多回环 `listeners` 无锁并发、`streamSSE` 实时进度、`runBatch` 单事务落盘与防脏写保护）及 `POST /api/probes/ingest` 上报路由、更新 `Dockerfile`。
- [ ] 升级前端 `SourcesPage` 为「订阅源体检评分卡 + `@tanstack/react-virtual` 全节点质量探索大表」与「体检配置抽屉」。
- [ ] **验收门禁**：在本机 Windows 利用已安装的 `mihomo.exe` 实测单节点/小批量体检落库闭环，且 `pnpm -r test && pnpm -r typecheck && pnpm -r build` 全部通过。

### Iteration 3：质量驱动策略编排 + 防空组软降级 + `mihomo-js` 质量内联

- [ ] 扩展 `NodeMatcherSchema` 与 `ProxyGroupSpecSchema.qualitySort`，在 `@subdeck/engine` 实现纯函数质量过滤、黄金节点自动置顶、真实落地国纠偏与阶梯软降级防空组（附完整边界单测）。
- [ ] 在 `mihomo-js.ts` 实现轻量指纹质量字典内联，确保客户端 JS 覆写模式同步享有置顶排序、清爽徽章重命名与脏节点过滤。
- [ ] 在前端 `GroupMemberBuilder` 与策略组设置中开放直观的「质量过滤胶囊」与「黄金节点自动置顶」开关，联动实时命中预览。
- [ ] **验收门禁**：全栈 `pnpm -r test && pnpm -r typecheck && pnpm -r build` 全部通过，验证 `mihomo`、`mihomo-js`、`singbox` 及 P1 客户端编译产物完整性。
