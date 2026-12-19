# SubDeck V3 正交架构、高密度统一控制台与全局 MCP 升级规范及实施计划

**基线分支 / Commit**：`main` @ `0bf9df7`（已完成 V2.1–V2.3 全部四道门禁验收并与 `origin/main` 同步）  
**文档定位**：SubDeck V3 产品设计规范、前向兼容迁移方案、数据库/Schema 契约、全局 MCP 18 工具接口手册与分阶段重构实施清单  
**核心架构目标**：在 **100% 兼容既有 `TemplateIRv1` 生产数据与 7 套内置预设、不破坏 Node Docker + Cloudflare Workers/D1 双运行时** 的前提下，推进后端四层正交数据流与全局 MCP 控制面，同时**取消全仓单文件行数硬上限**，基于 **React 19 + Vite 6 + Tailwind v4 + TanStack Query + Radix UI 原语 + History URL 路由** 干净重写 V3 六大模块前端控制台，彻底根治 V2 清洗耦合、手写弹窗散乱及缺乏外部 Agent 控制面的痛点。

---

## 一、V3 核心设计哲学与全局视觉规范（Design System）

### 1.1 四层正交数据模型（Orthogonal Pipeline）

将原先混杂在单一 `TemplateIRv1` 里的职责解耦为四层正交结构（底层通过兼容桥接继续驱动现有 DAG 解析与多端编译器，确保零回归）：

1. **接入与原地清洗层（Sources & In-Place Cleaning）**：管理多机场订阅（`sources`）与自建单节点（`manual_nodes`），由全局持久化配置 `system_settings['cleaning_config']` 统一驱动伪节点滤除、死节点隔离、同落地 IP/特征去重、超倍率剔除与统一国旗/净度重命名（自建节点默认保留原始备注名，绝不将 `ms`、`MB/s` 等波动数值写入节点名）。
2. **虚拟节点池层（Virtual Node Pools，`node_pools`）**：聚合一个或多个启用源、自建节点集合与净度筛选条件（如「全部洗后可用池」「主力日常双机场池」「高纯净家宽与自建池」），向下游屏蔽具体机场差异。既存未绑定 `pool_id` 的 V2 Profile 无缝回退读取自身 `source_ids_json` / `manual_node_ids_json`。
3. **分流方案与规则层（Routing Schemes & Rules）**：包含**官方内置方案**与**自定义方案**（支持直接原地修改内置/自定义规则并写入增量覆盖列 `override_ir_json`，支持一键恢复默认），统一承载**方案级多端口映射（`7890` / `17890` / `27890`，兼容 `openclash-multiport` 多规则映射）**、**代理分组与链式代理（`RelayGroupSpec`）**、**规则优先级流水线**、**常见域名/IP 端口命中测试**、**客户端分组模拟预览**与**编译汇总文件预览**，并支持脱离私有订阅密钥的 `subdeck.strategy.v3` 纯方案 JSON 导入导出。
4. **多端输出与编译层（Multi-Client Outputs，`profiles`）**：按终端设备将 `[虚拟节点池 × 分流方案]` 正交配对，主推四类常用客户端格式（`Mihomo / OpenClash YAML`、`Sing-box 1.12+ JSON`、`Mihomo JS 覆写脚本`、`Shadowrocket`），并完整保留现有 `Surge` / `Loon` / `Quantumult X` / `Base64` 后端目标兼容；提供终端级覆写开关（`Fake-IP / Redir-Host`、多端口并发监听、IPv6 双栈）与不可关闭的只读防断网保护指示（空分组防断网自动降级 `empty-guard`）。

### 1.2 全局统一布局与交互人机规范（HCI & Ergonomics）

1. **单行可折叠侧边导航栏与真实状态顶栏（展开 `164px` / 折叠 `56px` / `< 720px` 常驻 `48px` 图标轨）**：
   - 顶栏仅保留图标、`SubDeck`、`V3` 徽标与折叠开关单行展示（沿用 `localStorage['subdeck:sidebar-collapsed']` 持久化），严禁堆砌口号与底部多行冗余统计框；视口 `< 720px` 时左侧默认保持 **`48px` 纯图标侧栏**（常驻全部 6 个导航图标及外观/登出图标，支持单指一键切换），点击菜单按钮可平滑展开为 `196px` 浮层抽屉查看完整中文标签。
   - 顶部操作栏右侧严禁放置静态装饰徽标，仅渲染由实时状态派生且可点击直跳的状态胶囊：1）**订阅源与测活胶囊**（`⟳ 测活中` / `▲ N 源预警 · M 可用` / `● X/Y 源正常 · M 可用`，点击直达 `/nodes`）；2）**MCP 运行态胶囊**（`MCP 已停用` / `MCP 只读 7/18` / `MCP 7读/X写`，X 为已授权写域内的工具数，上限 11，点击直达 `/mcp`）。
   - 六大一级导航项（`总览面板`、`节点池`、`策略规则`、`多端输出`、`MCP 接入`、`设置与日志`）严格单行不换行（`whitespace-nowrap truncate`），**侧栏图标与导航条目不堆叠额外小圆点**（状态统一由 Topbar 胶囊承载），展开时底栏左侧展示单行 `核心在线`，折叠与手机图标轨下底栏仅保留纯图标外观切换与退出登录按钮。
2. **标准化面板载体（`.panel-card` + `40px .panel-head`）、主从两栏与竖屏响应式收敛**：
   - 全站统一采用 `40px` 高度面板头（左：无编号纯标题 + 单枚计数标；右：单枚视图 `<select>`、`操作 ▾` 下拉或主按钮）与紧凑行高（`py-2`）。
   - `节点池`、`策略规则`、`多端输出` 三大核心工作台 100% 统一采用 **左 `.master-card` 主列表 + 右详情工作区** 的两栏主从布局：在 `≥ 540px` 视口（含中宽分屏与桌面）始终保持左右两栏并排；右栏内部卡片使用 CSS Container Queries `@container` 自适应排版。
   - **竖屏手机适配（`≤ 540px`）**：左侧 `.master-list` 自动收敛为横向可滑动的 `scroll-snap` 卡片条以保留首屏空间，所有高密度数据表自动切换为无表头堆叠卡片行（`td[data-label]::before`），零横向溢出。
3. **按钮收敛法则与高频下拉 / 折叠机制（Anti-Clutter Controls）**：
   - 每个功能焦点区最多保留 **1 个主色实心按钮（Indigo Primary CTA）**；高频平级切换与低频破坏性操作统一收敛为语义 `<select>` 下拉框、`操作 ▾` 下拉菜单（`DropdownMenu`）及可展开抽屉/行内面板，禁止每行堆砌 `↑/↓/✏` 多枚图标按钮或重叠多层分段 Tab：
     - `节点池`：将 4 个清洗开关 + 倍率 + 命名收敛于 `[清洗策略 ▾]` 折叠条，表头仅保留切换 Tab、搜索框、折叠触发器与 `测活` 主按钮；仅当源处于回退态时在卡片内显示恢复同步按钮。
     - `策略规则`：右侧采用单一视图 `<select>`（含 `分流编排`、`客户端分组预览`、`汇总文件预览`、`规则集仓库`）+ `操作 ▾` 菜单；`7890/17890/27890` 多端口采用单行摘要 + `[端口配置 ▾]` 展开；分组区合并为 `[+ 添加分组 ▾]`；规则顺序支持**点击整行展开编辑与升降优先**（折叠态仅保留目标 `<select>` 与开关）；命中测试通过端口 `<select>` 与分组 `<optgroup>` 预设 `<select>` 替代零散标签矩阵。
     - `多端输出`：统一为带 `<optgroup>`（主流客户端 / 兼容格式）的单枚格式 `<select>` + `操作 ▾`（二维码 / 模拟拉取 / 轮换 Token），订阅参数收口进 `[编译选项 ▾]` 展开条。
     - `MCP 接入` / `设置与日志`：接入代码片段格式（HTTP / Stdio / MCP JSON）与审计日志分类均采用单枚 `<select>` 切换。
4. **硬件级语义开关（`.ui-switch`）与严格语义配色系统**：
   - 所有布尔开关统一为带无障碍属性（`role="switch"`, `aria-checked`）的滑块开关：**开启为翠绿色（Emerald），关闭为中性灰（Zinc）**。
   - **严格色彩语义铁律**（禁止装饰性彩虹配色）：
     - **Emerald（翠绿）**：健康在线、同步正常、`< 80ms` 低延迟、`原生家宽 / 原生 IP` 高净度、`免 DNS 解析`、`DIRECT 直连`、开关开启态、复制成功即时反馈。
     - **Amber（琥珀橙）**：**仅限预警与需留意状态**（`▲ 快照回退`、`套餐即将到期`、`配额 ≥ 80%`、`> 1.0x 高计费倍率`、`> 150ms` 偏高延迟、`内置方案已微调`、`⚠ 含原始密钥导出警告`）。
     - **Rose（玫红）**：**仅限故障、阻断与高危操作**（`✕ 离线超时`、`同步失败`、`REJECT 阻断`、删除/轮换密钥危险操作）。
     - **Indigo（靛蓝）**：主操作按钮、当前激活导航/主卡片选中边框、常规 `PROXY` 代理流向。
     - **Violet（紫罗兰）**：AI 解锁特性、链式代理标识、自定义分流方案、外部 MCP 协同标识。
     - **Sky（天青）**：官方内置基准方案标识、流媒体解锁、`80–150ms` 跨洋物理延迟。
     - **Neutral（中性灰）**：协议栈（`VLESS·R`、`Hy2`、`Trojan`、`UDP`）、数量统计、时间戳与停用项。
5. **前端成熟组件底座与 History URL 路由规范**：
   - **技术栈定位**：保留既有 `React 19 + Vite 6 + Tailwind CSS v4 + TanStack Query v5 + TanStack Virtual + @dnd-kit + CodeMirror 6`，**复用 `@subdeck/shared`、`api/client.ts` 与 SSE 底层通信逻辑，彻底废弃手写简陋浮层 `div`**。
   - **Radix UI 无头原语 + shadcn 风格封装**：弹窗（`Dialog`）、浮层（`Popover`）、下拉菜单（`Select`/`DropdownMenu`）、标签页（`Tabs`）、滑块开关（`Switch`）与悬停提示（`Tooltip`）统一采用 `radix-ui`（或按需 `@radix-ui/react-*`）无障碍原语实现，彻底消除焦点错位、ESC 关不掉及 `biome` `a11y` 告警。
   - **真实 URL 路由（Browser History Mode）**：`apps/server-node` 与 `apps/server-cf` 均已自带对非 `/api/*`、`/sub/*`、`/ruleset/*` 路径的 `index.html` SPA 回退。前端引入轻量路由器（`wouter` 或 `react-router`，优先超轻 `wouter` 以守住首屏主包体积），统一映射：
     - `/overview`（默认根路径 `/` 重定向）
     - `/nodes`（支持 `?pool=<poolId>&source=<sourceId>` 直链过滤）
     - `/strategies/:schemeId?`（支持 `?view=edit|client|summary` 与 `/strategies/rulesets`）
     - `/outputs/:profileId?`
     - `/mcp`（支持 `?tab=catalog|skill|rollback`）
     - `/settings`（支持 `?tab=logs|backup`）
       实现刷新不丢失当前页、浏览器前进/后退与跨页直达闭环。
6. **Cloudflare Workers + D1 管理员鉴权闭环（`AuthScreen`）**：
   - 为安全公网部署于 Cloudflare Workers，全站受 `/api/auth/{status,setup,login,logout,password}` 与 Web Crypto `HMAC-SHA256` 签名的 `HttpOnly; SameSite=Lax; Secure` 会话 Cookie（`subdeck_session`）保护。
   - **首次初始化模式（Setup）**：引导创建管理员并设置 ≥ 10 位管理员密码（**仅用于登录鉴权**，以 PBKDF2-SHA256 哈希存入 `users` 表；修改密码不触发任何数据重加密）。
   - **加密主密钥来源（与现有代码一致）**：订阅链接、节点凭据、Profile 订阅 Token（`token_enc`）与 MCP Token（`secret_enc`）统一由运行时注入的 `APP_SECRET`（`deps.appSecret`）经 AES-256-GCM 加密。Cloudflare Workers 部署前必须执行 `wrangler secret put APP_SECRET`（缺失时 `apps/server-cf` 直接返回 500），Node Docker 通过环境变量注入；**更换 `APP_SECRET` 会导致全部已加密数据无法解密**，更换前须先用口令加密备份（PBKDF2 + AES-GCM，与 `APP_SECRET` 无关）导出，更换后再导入。
   - **登录模式（Login）与账号运维**：标准密码登录含错误提示与明暗主题切换；进入后侧边栏底栏常驻「退出登录」，并在「设置与日志」提供管理员在线改密（即时吊销旧 Cookie）与会话状态卡。

---

## 二、六大一级模块详细功能与交互契约

### 2.1 模块一：总览面板（`OverviewPage`）

1. **顶部四列等高统一骨架指标卡**：
   - 统一三段式结构：`[图标 + 4字标题 | 右上单枚语义状态标]` → `[大号等宽主数值 + 简短单位]` → `[顶部分割线底栏：左明细 | 右关键指标]`，点击卡片直跳对应模块。
   - 覆盖四维核心态势：`接入订阅源`、`洗后可用节点`、`分流方案库`、`多端分发出口`。
2. **无嵌套分割式订阅源健康监控条**：
   - 单层 `.panel-card` 内采用四列 `divide-x` 分割线网格，每列严格三行对齐：`名称 + 同步/回退状态标`、`剩余天数 + 存活比 + 协议标`、`流量配额进度条（≥ 80% 自动变琥珀色）`。
3. **下层双栏：终端订阅快捷分发 + 近期运行动态**：
   - 左侧每台终端展示设备名、客户端格式、所绑分流方案与可用节点数，只读订阅 URL 框紧贴「复制（原地变绿 `✓ 已复制`）」与「配置」两个文字按钮（二维码统一收进多端输出页的 `操作 ▾` 菜单）。
   - 右侧按语义标签（`mcp` / `pull` / `sync` / `probe` / `alert`）展示最近 4～5 条系统动态。

### 2.2 模块二：节点池（`NodesPoolPage`）

1. **左栏（主列表）**：
   - **订阅源卡片列表**：面板头 `+ 导入` 文字按钮（弹窗支持机场订阅 URL + 单节点 URI 批量粘贴）；每卡展示状态圆点、名称、启停开关及单行配额/到期摘要，**仅在快照回退态**显示琥珀色 `同步` 按钮。
   - **虚拟节点池卡片列表**：基于 `node_pools` 表管理多个虚拟池（勾选来源组合、是否纳入自建节点、`onlyQuality` 家宽/自建筛选及地区约束），实时显示洗后可用节点数。
   - **`onlyQuality` 无体检数据处理（已定）**：该条件依赖测活写入的 `node_health.ispType`。自建节点始终入池；订阅节点缺少 `ispType` 时**严格不入池**（不静默放宽质量条件）。若池内订阅节点普遍缺少体检数据（典型如 CF Workers 未接入 `/api/probes/ingest` 采集器），池卡片显示琥珀色 `▲ 缺少体检数据`，编译时在 `diagnostics` 中输出告警，结果为空时由空组保护降级并在预览中明确提示，而不是静默生成空分组。
2. **右栏（原地清洗工具条 + 四列高信噪比节点表）**：
   - **顶栏与可折叠清洗条**：左侧 `[可用 (N) | 已拦截 (M)]` 分段切换 + 搜索框；右侧只保留 `[清洗策略 (启用数) ▾]` 折叠触发器与 `测活` 主按钮（复用现有 SSE 增量流 `useProbeStream`）。展开后单行放置 `滤伪节点`、`隔死节点`、`同落地 IP 去重`、`保自建原名` 四个开关及 `流量倍率阈值`、`规范命名模板` 下拉框，默认折叠。
   - **去重策略对齐（`dedupIp`）**：当启用「同落地 IP 去重」时，已测活且存在 `node_health.exitIp` 的节点优先按 `exitIp` 归并；**未测活或 `exitIp` 为空的节点回退为 `server:port:protocol` 去重，绝不把 `exitIp == null` 互相同化合并**。
   - **去冗余四列节点表**：固定为 `洗后节点名称`（仅 `multiplier > 1.0x` 时附加琥珀色倍率标，移除原「在线率/倍率」冗余列）、`来源与协议`、`IP 属性与解锁`（`自建` / `🏠 家宽` / `🌐 原生` / `AI` / `流媒体` / `净度`）、`延迟状态`（四格 SVG 信号柱 + 分级延迟标）。

### 2.3 模块三：策略规则（`StrategyRulesPage`）

1. **左栏（主列表）**：
   - **分流方案卡片列表**：顶栏一个 `+ 新增 ▾` 下拉（新建空白方案 / 导入 `.json`）；每卡展示方案名、`内置` / `内置·已改` / `自定义` 语义标、开启端口数/链式代理标、分组与规则数。
   - **规则集仓库**：不再单独占用左栏入口卡，改为右栏视图 `<select>` 中的「规则集仓库」选项（复用现有 `RULESET_CATALOG` + 规则镜像测试，展示行为格式、`🛡 免DNS解析` 标记与单行同步状态）。
2. **右栏（当前分流方案工作区，含三大子视图切换）**：
   - **顶栏操作**：官方内置方案不再弹窗拦截编辑，直接修改后写入 `override_ir_json`、标记 `内置·已改` ；右侧只保留一个视图 `<select>`（`分流编排` / `客户端分组预览` / `汇总文件预览` / `规则集仓库`）与一个 `操作 ▾` 菜单（`复制为自定义副本`、`导出方案 JSON`、`恢复默认`（仅「内置·已改」可见）、`删除`（仅自定义方案可见））。预览节点池默认取全量可用池。
   - **子视图 1 — `分流编排`**：
     - **方案级多端口映射条**：默认只显示一行摘要胶囊（`7890 → 目标` / `17890 目标或关闭` / `27890 目标或关闭`），点击 `端口配置 ▾` 才展开编辑区，编辑区呈现 `7890 主口`（配置 `finalTarget`）、`17890 AI/开发口`（独立开关 + 默认目标，底层完整保留 `PortBinding.ruleMappings` 多路映射，支持展开编辑诸如 `oc-scraper-jp` / `oc-developer` 等细分规则，不破坏 `openclash-multiport` 预设）、`27890 纯代口`（独立开关 + 指定全局直通分组）。
     - **代理分组与链式代理**：合并为一个 `+ 添加分组 ▾` 下拉（普通测速分组 / 两跳链式代理组）。链式代理卡片交互简化为直觉式的「前置跳板组 ➔ 独享落地节点/匹配组」，底层仍完整保存为 `RelayGroupSpec`（含 `relayMembers`、`landingMembers` 与 `isolateLandingNodes` 隔离保护）。点击任意分组反查关联规则。
     - **下左（7 栏）分流规则顺序**：为消除 V2 中 `top custom → ruleSets → before-final custom` 分段与统一拖拽列表的矛盾，编译器同步升级支持 `RulePipelineOrder`（保留既有分段位置供 V2 兼容，并在统一流水线视图中按实际编排顺序依次下发规则）。规则行折叠态只显示类型徽标、名称、目标 `<select>` 与启停开关，**点击整行展开**后才出现 `↑ 上移 / ↓ 下移` 与下列编辑项（按分组筛选时，上下移动只在当前可见规则之间交换，不会与被隐藏的规则互换）：① **内置规则集原地修改**（绑定规则集、开关 `noResolve`、维护 `excludedItems` 排除项及显式旁路目标 `excludeTarget`）；② **自定义规则原地增删改**（完整兼容既有 `CustomRuleTypeSchema` 16 种规则类型与 `platforms` 平台标签，常用快捷预设高亮 `DOMAIN-SUFFIX` / `DOMAIN-KEYWORD` / `IP-CIDR` / `PROCESS-NAME`）。
     - **下右（5 栏）端口命中测试**：用一个端口 `<select>`（`7890 主口` / `17890 AI口` / `27890 纯代`）加一个按场景 `<optgroup>` 分组的预设目标 `<select>`（AI 研发 / 流媒体与社交 / 国内与直连 IP）取代零散速测标签与分类芯片，输入框支持自由输入后回车测试；`simulateRoute` 同步支持 `excludedItems` 前置旁路命中回显。
   - **子视图 2 — `客户端分组预览`**：复用 `ClientViewSnapshot`，支持 `select` 手动组点击模拟选点。
   - **子视图 3 — `汇总文件预览`**：通过格式 `<select>` 切换 `Mihomo YAML` / `Sing-box JSON` / `Mihomo JS` / `汇总规则表（rules-flat）`，基于 `LiveCompiledCodePane` 提供关键字高亮检索、复制与下载。

### 2.4 模块四：多端输出（`OutputsPage`）

- **左 3 栏**：输出终端 `.master-card` 列表（在线绿点、终端名、格式标签、所绑分流方案、节点数）。
- **右 9 栏**：
  - **格式选择器**：单个格式 `<select>`，`<optgroup>`「主流客户端」含 `Mihomo YAML`、`Sing-box JSON`、`Mihomo 覆写 JS`、`Shadowrocket .conf`；「兼容格式」含 `Shadowrocket 节点订阅（URI）`、`Surge`、`Loon`、`Quantumult X`、`Base64 URI`。
  - **Shadowrocket 输出对齐（零回归，已定）**：**既有 `?target=shadowrocket` 的输出保持不变**（继续输出纯 URI 节点订阅，已在用的 iPhone 订阅升级后不受影响）；新增独立 target `shadowrocket-conf`，由新的 `shadowrocketConfCompiler` 输出标准 `[General] / [Proxy] / [Proxy Group] / [Rule]` 完整配置（`contentType: text/plain; charset=utf-8`，文件名 `.conf`）。`ProfileTargetSchema` 及 `subdeck_compile_preview` / `subdeck_upsert_output` 的 target 枚举只追加 `shadowrocket-conf`，不改变任何既有取值的语义。
  - **正交绑定与终端增强开关**：绑定 `[虚拟节点池 × 分流方案]`；扩展 `QueryOverridesSchema` 支持终端级 `dnsMode?: 'fake-ip' | 'redir-host'`、`multiPortEnabled?: boolean`、`ipv6?: boolean` 覆盖；「空分组防断网自动降级（`empty-guard`）」保留为绿色只读锁定保护标识（禁止用户关闭导致生成无效 YAML/JSON）。
  - **分发区**：订阅 URL 只读框 + `复制订阅` 主按钮；二维码 / 下载配置 / 模拟拉取 / 轮换 Token 收进 `操作 ▾` 菜单；`Fake-IP / Redir-Host`、多端口并发、IPv6 收进 `编译选项 ▾` 展开条（`空组防断网` 只读锁定徽标常驻）；下方嵌入带行号检索的实时编译源码面板。

### 2.5 模块五：独立「MCP 接入」模块（`McpAccessPage`）

- **纯外部 Agent 接入定位**：系统绝不内置大模型聊天框或页内调优弹窗，仅暴露标准远程 MCP HTTP 端点供外部 Agent（Claude Code、Codex、Cursor、Gemini CLI 等）调用。
- **左 5 栏**：
  1. **MCP 服务端点与接入配置卡**：顶栏总开关；下方提供 `HTTP 远程`（`POST /api/mcp` + Bearer Header）、`Stdio 桥接 CLI`（基于标准 `npx -y mcp-remote <url> --header "Authorization: Bearer <token>"`，无需维护第二套本地 CLI 源码）及 `MCP JSON` 三种片段，用一个 `<select>` 切换，配 `复制`、`轮换密钥` 两个文字按钮。
  2. **外部 Agent 全局权限范围卡**：四行垂直列表，按 `writeNodesAndPools`（节点与池）、`writeStrategies`（分流方案与规则）、`writeOutputsAndSys`（输出终端与全局设置）三大写域独立控制（所有 `READ` 工具在 MCP 开启时放行），第四行提供 `autoSnapshotOnWrite`（外部写前自动创建还原快照）。
- **右 7 栏（单焦点三标签页）**：
  1. **`全局工具目录 (18)`**：四列表格（`所属模块` | `中文说明` | `MCP 工具标识` | `当前状态：只读诊断 / 可写已授权 / 🔒 已锁只读`），与左侧开关实时联动。
  2. **`可选配套 Skill`**：按需勾选架构/安全护栏并可附加自定义规则，支持导入本地 `SKILL.md`、一键复制或通过 `GET /api/mcp/skill.md` 导出。
  3. **`外部变更回滚`**：按时间线展示 `mcp_snapshots` 中的外部变更前快照与工具调用摘要，提供一键「回滚」。

### 2.6 模块六：设置与日志（`SettingsLogsPage`）

- **运行与审计日志（兼容既有分类，已定）**：`audit_logs.category` 继续沿用现有取值 `auth / source / template / profile / manual_node / backup / system`，V3 只**新增** `mcp / pull / probe / alert` 四个值，不改写历史数据。前端用一个分类 `<select>` 过滤：`全部 | MCP 调用(mcp) | 客户端拉取(pull) | 订阅同步(source) | 节点测活(probe) | 回退预警(alert) | 登录安全(auth) | 配置变更(config = template ∪ profile ∪ manual_node ∪ backup ∪ system)`；`GET /api/system/audit-logs?category=` 同时接受单个取值与 `config` 分组名，历史日志在新筛选下全部可见。右上角提供 `清空` 按钮（`DELETE /api/system/audit-logs`）。
- **订阅拉取日志节流（已定）**：`/sub/:token` 写入 `category: 'pull'` 时，**同一 `profileId + UA` 10 分钟内最多 1 条**（依据现有 `profiles.last_access_at / last_access_ua` 判断，无需新表）；日志通过 `executionCtx.waitUntil`（Workers）或不等待的 Promise（Node）异步落库，**不阻塞订阅响应**，控制 D1 写入量。
- **全局配置导入导出与系统巡检**：支持 `subdeck.config.v3` 全局 JSON 导出（带 **`脱敏导出模式`** 开关：开启掩码上游 URL、自建密码、终端 Token 与 MCP Token，显示绿色 `🛡 已脱敏`；关闭显示琥珀色 `⚠ 含原始密钥`）与 `merge | replace` 导入；同时保留既有 AES-GCM 加密备份端点向后兼容。右侧保留自动同步、规则镜像测速与告警 Webhook 设置。

---

## 三、数据库迁移规划与前向兼容性方案（Zero-Downtime Upgrade）

> 严格遵守 `@subdeck/db` 已锁定的迁移链路约束（见 `packages/db/test/d1-migration-chain.test.ts` 与 `packages/db/test/local-column-migration.test.ts`）：**绝不修改 `0000_initial.sql`、`0001_v2_node_health.sql`、`0002_profile_default_platform.sql` 三个已发布迁移文件**。所有结构变更必须以 `0003_v3_orthogonal_mcp.sql` 追加，并保证四处完全同构：
> 1. `packages/db/src/schema.ts`（Drizzle ORM 定义）
> 2. `packages/db/src/migrations.ts`（本地新库 `INITIAL_SCHEMA_SQL`）
> 3. `packages/db/drizzle/0003_v3_orthogonal_mcp.sql`（Cloudflare D1 迁移链）
> 4. `packages/db/src/adapter-local.ts`（`applyLocalColumnMigrations` 对存量本地 `.db` 执行幂等 `ALTER TABLE`）

### 3.1 新增数据表与增量列定义（`0003_v3_orthogonal_mcp.sql`）

1. **新增表 `node_pools`**（虚拟节点池）：

   ```sql
   CREATE TABLE IF NOT EXISTS `node_pools` (
     `id` text PRIMARY KEY NOT NULL,
     `name` text NOT NULL,
     `description` text DEFAULT '' NOT NULL,
     `source_ids_json` text DEFAULT '[]' NOT NULL,
     `include_all_manual_nodes` integer DEFAULT 1 NOT NULL,
     `manual_node_ids_json` text DEFAULT '[]' NOT NULL,
     `only_quality` integer DEFAULT 0 NOT NULL,
     `regions_json` text DEFAULT '[]' NOT NULL,
     `exclude_regions_json` text DEFAULT '[]' NOT NULL,
     `sort_order` integer DEFAULT 0 NOT NULL,
     `created_at` integer NOT NULL,
     `updated_at` integer NOT NULL
   );
   CREATE INDEX IF NOT EXISTS `idx_node_pools_sort` ON `node_pools` (`sort_order`);
   ```
2. **新增表 `mcp_snapshots`**（写前轻量化配置还原点）：

   ```sql
   CREATE TABLE IF NOT EXISTS `mcp_snapshots` (
     `id` text PRIMARY KEY NOT NULL,
     `tool_name` text NOT NULL,
     `summary` text NOT NULL,
     `payload_json` text NOT NULL,
     `created_at` integer NOT NULL
   );
   CREATE INDEX IF NOT EXISTS `idx_mcp_snapshots_created_at` ON `mcp_snapshots` (`created_at`);
   ```

   - **体量与安全红线**：`payload_json` **仅保存配置态轻量实体**（`cleaning_config`、`system_settings`、`node_pools`、`templates` 元数据及 `ir_json`/`override_ir_json`、`profiles`、`sources` 基本配置），**严禁包含**动辄数 MB 的 `source_snapshots` 节点原文、`node_health`、`ip_cache` 与 **`users` 管理员凭据表**；每次写入后自动裁剪保留最近 **20 条**快照。
   - **凭据字段一律剔除（已定）**：`profiles.token_hash` / `token_enc`、`mcp_config` 的 `tokenHash` / `tokenPrefix` / `secret_enc`、`sources` 的加密订阅 URL 与 `manual_nodes` 凭据既不写入快照，回滚时也保持数据库当前值不变——防止把已轮换作废（可能已泄漏）的 Token 或旧凭据恢复回来。
3. **存量表增量列（`templates` 与 `profiles`）**：

   ```sql
   ALTER TABLE `templates` ADD COLUMN `override_ir_json` text;
   ALTER TABLE `templates` ADD COLUMN `override_base_hash` text;
   ALTER TABLE `profiles` ADD COLUMN `pool_id` text;
   CREATE INDEX IF NOT EXISTS `idx_profiles_pool` ON `profiles` (`pool_id`);
   ```

   - Note：本地 `applyLocalColumnMigrations(sqlite)` 同样逐条执行上述三句 `ALTER TABLE` 并仅吞掉 `duplicate column name` 错误；新索引通过 `CREATE INDEX IF NOT EXISTS` 在 `INITIAL_SCHEMA_SQL` 与 `0003` 中双端一致落库。
   - **D1 上线步骤**：部署 Workers 前执行 `wrangler d1 migrations apply <DB_NAME> --remote`。`d1-migration-chain.test.ts` 必须通过 `0000 -> 0001 -> 0002 -> 0003` 顺序执行并与 `createLocalDbRuntime` 结构指纹 100% 一致。

### 3.2 `system_settings` 新增键规范

沿用现有 `system_settings` KV 表与 `settings.repo.ts` 读写范式，新增 2 个配置键：

- **`cleaning_config`**（`value_json` 存储 `InPlaceCleaningConfigSchema`）：全局原地清洗与重命名开关默认值（`stripInfoNodes: true, stripDeadNodes: true, dedupIp: true, maxRate: 0, regions: [], renameStyle: 'region_quality', preserveManualName: true`）。
- **`mcp_config`**（`value_json` 存储开关与权限域；`secret_enc` 存储经 `appSecret` AES-GCM 加密的独立 MCP Bearer Token）：

  ```ts
  export interface StoredMcpConfig {
    enabled: boolean;
    tokenHash: string | null;
    tokenPrefix: string | null;
    writeNodesAndPools: boolean;
    writeStrategies: boolean;
    writeOutputsAndSys: boolean;
    autoSnapshotOnWrite: boolean;
  }
  ```

### 3.3 前向兼容性与防缓存陈旧规则（Zero-Regression）

1. **内置方案 `seed.ts` 与 `override_ir_json` 共存**：
   - `seedBuiltinTemplates` 比对官方基准变化时，**只更新 `ir_json` / `name` / `description` / `preset_key`，严禁覆盖或清空 `override_ir_json`**。
   - `toTemplateDetail` / `compileTemplate` 读取有效 IR 时优先取 `override_ir_json`（解析回退 `ir_json`），并向前端返回 `isModified: row.overrideIrJson !== null`。
   - `PUT /api/templates/:id` 遇 `isBuiltin === 1` 时不再抛出 `403 BUILTIN_READONLY`，而是校验并写入 `override_ir_json`（同时 `revision + 1`）；新增 `POST /api/templates/:id/reset` 置空 `override_ir_json` 还原官方默认；`DELETE /api/templates/:id` 对内置预设继续返回 `403 BUILTIN_READONLY`（Stage 1 同步更新对应 API 测试用例）。
   - **官方基线漂移提示（已定）**：写入 `override_ir_json` 时同时把当时官方 `ir_json` 的 SHA-256 记入 `override_base_hash`。`seedBuiltinTemplates` 更新官方 `ir_json` 后，若 `override_base_hash` 与新基线哈希不一致，`toTemplateDetail` 返回 `upstreamChanged: true`，前端在方案卡片上显示琥珀色 `官方已更新`，并在 `操作 ▾` 中提供「查看差异」与「恢复默认（采用新官方版）」；不自动合并，也不覆盖用户微调。
   - **`/reset` 与缓存**：`POST /api/templates/:id/reset` 置空 `override_ir_json` / `override_base_hash` 时同样执行 `revision + 1` 并刷新 `updated_at`，确保 ETag 失效，客户端下一次拉取拿到官方默认配置。
2. **`Profile.poolId` 双轨兼容**：
   - `pool_id` 可空。当 `poolId != null` 且在 `node_pools` 中存在时，由该虚拟池的 `sourceIds`、`manualNodeIds` 及 `onlyQuality / regions` 条件筛选入池节点；当 `poolId == null`（或引用池已删除回退）时，无缝回退读取 Profile 自身的 `sourceIdsJson` / `manualNodeIdsJson`，保证存量老用户无需手工迁移即可继续通过原 `/sub/:token` 拉取订阅。
   - **清洗规则唯一来源（已定）**：Profile **绑定了 `poolId`** → 只使用全局 `cleaning_config`，模板里的 `nodePipeline` 在该编译路径中被忽略（UI 提示「已由全局清洗接管」）；Profile **未绑定 `poolId`（V2 老 Profile）** → 完全沿用模板自带 `nodePipeline`，输出与升级前逐字节一致。两条路径互斥，不做字段级合并；模板 IR 中的 `nodePipeline` 继续保留并可解析，不报 Zod 错误。预览接口与 `subdeck_compile_preview` 返回 `cleaningSource: 'global' | 'template'` 便于排查。
3. **`ETag` 304 缓存指纹刷新**：
   - `packages/api/src/services/subscription/subscription.service.ts` 计算 `etagSource` 时，**必须纳入**：`cleaningConfigUpdatedAt`、`pool?.updatedAt ?? null`、`cleaningSource`（`global` / `template`）；`template.revision` 与 `template.updatedAt` 已在现有指纹中，内置覆盖的保存与 `/reset` 都会令 `revision + 1`，无需额外字段，确保用户在网页或 MCP 修改清洗开关、虚拟池组成或微调内置规则后，客户端下一次拉取立即获得 `200 OK` 最新配置而非命中旧 `304`。

---

## 四、核心数据契约、IR 扩展与编译对齐（`@subdeck/shared` & `@subdeck/engine`）

### 4.1 原地节点清洗与虚拟节点池（`packages/shared/src/schemas/v3-orthogonal.schema.ts`）

```ts
export const InPlaceCleaningConfigSchema = z.object({
  stripInfoNodes: z.boolean().default(true),
  stripDeadNodes: z.boolean().default(true),
  dedupIp: z.boolean().default(true),
  maxRate: z.number().min(0).default(0), // 0 = 不限；> 0 表示剔除高于该计费倍率的节点
  regions: z.array(z.string()).default([]), // 空数组 = 全部地区；非空为 ISO2 白名单
  renameStyle: z.enum(['region_quality', 'minimal', 'raw']).default('region_quality'),
  preserveManualName: z.boolean().default(true),
});

export const NodePoolDtoSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  description: z.string().max(400).default(''),
  sourceIds: z.array(z.string()).default([]),
  includeAllManualNodes: z.boolean().default(true),
  manualNodeIds: z.array(z.string()).default([]),
  onlyQuality: z.boolean().default(false), // true = 仅家宽 (ispType === 'residential') 或自建 (isManual)
  regions: z.array(z.string()).default([]),
  excludeRegions: z.array(z.string()).default([]),
  sortOrder: z.number().int().default(0),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});
```

### 4.2 桥接扩展 `TemplateIRv1` 与方案导出包 `subdeck.strategy.v3`

**架构决策**：不推翻已稳定运行的 `TemplateIRv1Schema`，而是在 `TemplateIRv1` 上做向后兼容的增量扩展，并提供无损映射工具给 V3 UI 与 `subdeck.strategy.v3` 导入导出：

1. **IR 增量字段（全部带安全默认值，不破坏旧 JSON 解析）**：
   - `RuleSetBindingSchema` 新增：
     - `excludedItems: z.array(z.string().min(1)).default([])`（域名/关键词/IP CIDR 字符串，支持 `example.com` 或 `DOMAIN-SUFFIX,example.com` 语法）
     - `excludeTarget: TargetRefSchema.optional()`（未显式指定时按默认旁路逻辑推导：若规则集目标为 `PROXY` 组或 `REJECT*`，旁路目标默认 `DIRECT`；若规则集目标为 `DIRECT`，旁路目标默认回退方案 `finalTarget`）
   - `TemplateIRv1Schema` 新增可选 `ruleOrder?: Array<{ kind: 'ruleset' | 'custom'; id: string }>`：未设置时按既定分段顺序（兼容所有老模板）；在 V3 工作台拖拽调序后写入 `ruleOrder`，`mihomo/rules-subrules.ts`、`singbox/route-rules.ts` 与 `simulateRoute` 严格按同一份 `resolveEffectiveRulePipeline(ir)` 顺序求值，彻底消除 UI 排序与编译产物不一致的问题。
   - `QueryOverridesSchema` 新增：`dnsMode: z.enum(['fake-ip', 'redir-host']).optional()`、`multiPortEnabled: z.boolean().optional()`。
2. **`subdeck.strategy.v3` 导入导出契约**：
   - 对外导出包含 `{ schema: 'subdeck.strategy.v3', exportedAt, strategy: { name, description, ir } }`（或携带适配后的 `ports / slots / ruleGroups` 精简投影），校验通过 `TemplateIRv1Schema` + `validateTemplateIR` 后写入自定义模板，**零私有源与凭据泄漏风险**。

### 4.3 `subdeck.config.v3` 全局脱敏/全量迁移契约

- `maskSecrets: boolean`（默认 `true`）：
  - 脱敏字段清单：`sources[].url`、`sources[].upstreamProxyOverride`、自建 `manualNodes[].config` 凭据（`uuid`/`password`/`username`/`wg.privateKey`）、`profiles[].token`、`mcpConfig.token` 与 `systemSettings` 中密钥字段，统一替换为 `***REDACTED***`。
  - **导入保护**：`mode: 'merge'` 时若检测到凭据值为 `***REDACTED***` 且本地同 ID 实体已存在有效凭据，**保留本地既有密钥不被掩码覆盖**；`mode: 'replace'` 遇到含脱敏占位符的备份包时在预览期强制提示 `警告：源字段含脱敏占位符，对应源导入后需重新填入订阅链接`。

---

## 五、全局 MCP Server 18 项工具完整契约与双运行时安全边界

### 5.1 协议栈、双运行时与安全铁律

1. **传输协议**：`POST /api/mcp`（标准 MCP JSON-RPC 2.0 over `Streamable HTTP`，处理 `initialize`、`notifications/initialized`、`tools/list`、`tools/call`），全部使用标准 Web API（`Request`/`Response`/Zod），**零 `node:*`、零第三方重型 MCP SDK**，在 Node 24+ Docker 与 Cloudflare Workers + D1 上同等原生运行。另有管理端路由 `GET/PATCH /api/mcp/settings`、`POST /api/mcp/rotate-token`、`GET /api/mcp/snapshots`、`POST /api/mcp/rollback`、`GET /api/mcp/skill.md`（走管理员 Cookie `requireAuth`）。
2. **独立 Bearer 鉴权与权限域拦截**：
   - `/api/mcp` 走独立 `requireMcpAuth`：校验 `mcp_config.enabled === true` 且 `Authorization: Bearer <token>` 与库内 `tokenHash` 恒定时间匹配（`constantTimeEqualString`），**绝不与管理员登录 Cookie 混用**。
   - **三域写拦截**：所有 `READ` 工具在 MCP 开启时可用；`WRITE` 工具按域校验 `writeNodesAndPools` / `writeStrategies` / `writeOutputsAndSys`，未授权时返回标准 JSON-RPC 错误 `{ code: -32003, message: "MCP domain permission disabled: <domain>" }`。
3. **写前自动快照与高危禁区**：
   - 当 `autoSnapshotOnWrite === true` 时，任意 `WRITE` 工具成功落库前先写入 `mcp_snapshots`（触发后返回结果附带 `snapshotId` 便于追踪/回滚）。
   - **安全禁区**：MCP 工具 `subdeck_io_global_config` 导出模式**硬编码强制 `maskSecrets: true`**，禁止通过 MCP 读取任何机场订阅原文 URL、节点密码、Profile 订阅 Token 或 MCP 自身密钥；`subdeck_rollback_snapshot` **永不修改 `users` 表，也不回滚任何 Token / 凭据字段**（见 3.1 快照红线）。
4. **测活跨运行时设计**：
   - `subdeck_sync_and_probe` 在完成订阅源同步后，检查 `deps.probeAdapter`：
     - **Cloudflare Workers**（或未配置 Mihomo 内核）：返回 `{ syncedSources, probeStatus: 'unavailable_on_runtime', message: 'CF Workers 无本地探测内核，已完成订阅同步；请调用节点侧采集器上报 /api/probes/ingest' }`，**不报错阻塞**；
     - **Node Docker**：检测 `tryAcquireProbeLock(adapter)`。若空闲则在后台启动无阻塞异步测活任务并立即返回 `{ syncedSources, probeStatus: 'started', totalTargets }`（若已在跑则返回 `probeStatus: 'already_running'`），Agent 可随后通过 `subdeck_inspect_nodes` 查询结果，彻底杜绝 MCP HTTP 请求长时间挂起超时。

### 5.2 18 项 MCP 工具完整契约目录

#### 域 1：节点与订阅池（`writeNodesAndPools` 控制本域写工具）

| 工具标识                  |  权限   | 入参 Zod / JSON 参数契约                                                                                                                                                                                                                                          | 返回字段与核心行为                                                                                                                                                           |
| :------------------------ | :-----: | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `subdeck_list_sources`    | `READ`  | `{ includeDisabled?: boolean }`                                                                                                                                                                                                                                   | 返回全部订阅源（脱敏：不含明文 URL）同步状态、流量已用/总量、到期时间戳、节点数与关联自建节点摘要                                                                            |
| `subdeck_inspect_nodes`   | `READ`  | `{ poolId?: string, sourceId?: string, status?: 'available' \| 'blocked' \| 'all', region?: string, onlyQuality?: boolean, onlyAi?: boolean, keyword?: string, limit?: number }`                                                                                  | 返回应用全局 `cleaning_config` + 虚拟池后的节点明细（洗后名、拦截原因、来源、协议、地区、倍率、`exitIp`/`ispType`/`isNativeIp`/`fraudScore`/`latencyMs`/解锁徽章）及计数统计 |
| `subdeck_upsert_source`   | `WRITE` | `{ mode: 'subscription' \| 'manual_uri', id?: string, name?: string, url?: string, urisInput?: string, enabled?: boolean, syncIntervalMin?: number, prefixTag?: string \| null, sourceId?: string \| null, syncNow?: boolean }`                                   | 导入/更新机场订阅（URL 经 AES-GCM 加密存库，可选同步拉取）或批量解析导入单节点 URI 至 `manual_nodes`；写入前自动快照                                                         |
| `subdeck_sync_and_probe`  | `WRITE` | `{ sourceIds?: string[], runProbe?: boolean, pluginIds?: string[], speedTest?: boolean }`                                                                                                                                                                         | 同步指定或全部启用订阅源（失败保持快照回退并记审计）；`runProbe` 时按运行时触发异步后台测活或返回 Workers 降级提示                                                           |
| `subdeck_update_cleaning` | `WRITE` | `Partial<InPlaceCleaningConfig>`（`stripInfoNodes`, `stripDeadNodes`, `dedupIp`, `maxRate`, `regions`, `renameStyle`, `preserveManualName`）                                                                                                                      | 增量合并并持久化 `system_settings['cleaning_config']`；同步使后续 `/sub/:token` ETag 失效；返回更新后配置与洗后对比统计                                                      |
| `subdeck_manage_pools`    | `WRITE` | `{ action: 'list' \| 'create' \| 'update' \| 'delete', id?: string, name?: string, description?: string, sourceIds?: string[], includeAllManualNodes?: boolean, manualNodeIds?: string[], onlyQuality?: boolean, regions?: string[], excludeRegions?: string[] }` | 增删改查 `node_pools` 虚拟池；删除池时检查或将引用 Profile 安全设为 `pool_id = null` 并记录审计                                                                              |

#### 域 2：分流方案与规则集（`writeStrategies` 控制本域写工具）

| 工具标识                     |  权限   | 入参 Zod / JSON 参数契约                                                                                                                                                                                                                                                                                                                                                                                                                           | 返回字段与核心行为                                                                                                              |
| :--------------------------- | :-----: | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------ |
| `subdeck_list_strategies`    | `READ`  | `{ id?: string, includeRules?: boolean }`                                                                                                                                                                                                                                                                                                                                                                                                          | 返回官方内置（含 `isBuiltin`、`isModified`）与自定义分流方案列表及指定方案的多端口绑定、普通/链式分组与规则集流水线             |
| `subdeck_simulate_route`     | `READ`  | `{ schemeId: string, queries: Array<{ input: string, portId?: 'main' \| '17890' \| '27890' \| string, platform?: 'all' \| 'desktop' \| 'router' \| 'mobile' }> }`                                                                                                                                                                                                                                                                                  | 批量模拟给定域名/IP 在各端口上的真实命中结果（含 `excludedItems` 前置豁免命中、`matchSource`、命中规则与实际落地/两跳链式出口） |
| `subdeck_upsert_policy_slot` | `WRITE` | `{ schemeId: string, action: 'upsert' \| 'delete', slotId: string, kind?: 'group' \| 'relay', name?: string, groupType?: 'select' \| 'url-test' \| 'fallback' \| 'load-balance', regions?: string[], requireAi?: boolean, requireResi?: boolean, dialerGroupId?: string, landingNodeIds?: string[], isolateLandingNodes?: boolean }`                                                                                                               | 在指定方案（若内置则写入 `override_ir_json`）中增删改普通策略分组或链式代理组，并自动运行 `validateTemplateIR` DAG 环路检测     |
| `subdeck_upsert_rule_group`  | `WRITE` | `{ schemeId: string, action: 'upsert_ruleset' \| 'delete_ruleset' \| 'upsert_custom' \| 'delete_custom' \| 'reorder', itemId?: string, target?: TargetRef, enabled?: boolean, noResolve?: boolean, excludedItems?: string[], excludeTarget?: TargetRef, customRule?: { type: CustomRuleType, value: string, position?: 'top' \| 'before-final', platforms?: DevicePlatform[] }, orderedIds?: Array<{ kind: 'ruleset' \| 'custom', id: string }> }` | 原地增删改规则集绑定、免 DNS 开关、内置规则集排除项、自定义规则及统一排序；不弹窗拦截内置方案                                   |
| `subdeck_config_multi_port`  | `WRITE` | `{ schemeId: string, finalTarget?: TargetRef, ports?: Array<{ port: 17890 \| 27890 \| number, enabled?: boolean, routingMode?: 'direct-proxy' \| 'sub-rules', target?: TargetRef, bypassLanAndCn?: boolean }> }`                                                                                                                                                                                                                                   | 配置方案 `7890` 默认兜底目标，及 `17890`/`27890` 等多端口启停、路由模式与默认转发组（保留既有细分 `ruleMappings`）              |
| `subdeck_io_strategy`        | `WRITE` | `{ action: 'export' \| 'import' \| 'clone' \| 'reset_builtin', schemeId?: string, nameOverride?: string, payload?: unknown }`                                                                                                                                                                                                                                                                                                                      | 导出无密钥的 `subdeck.strategy.v3` JSON、导入新方案、克隆副本或将已微调的内置方案 `override_ir_json` 清空恢复默认               |

#### 域 3：多端输出与全局运维（`writeOutputsAndSys` 控制本域写工具）

| 工具标识                    |  权限   | 入参 Zod / JSON 参数契约                                                                                                                                                                                                                                                                                           | 返回字段与核心行为                                                                                                                 |
| :-------------------------- | :-----: | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- |
| `subdeck_get_overview`      | `READ`  | `{}`                                                                                                                                                                                                                                                                                                               | 返回四维核心统计（源/池/方案/终端）、预警摘要（过期 ≤ 3 天、配额 ≥ 80%、快照回退源、黄金节点跌破阈值）、MCP 运行态及最近 10 条动态 |
| `subdeck_compile_preview`   | `READ`  | `{ schemeId?: string, profileId?: string, poolId?: string, target: 'mihomo' \| 'singbox' \| 'mihomo-js' \| 'shadowrocket' \| 'shadowrocket-conf' \| 'surge' \| 'loon' \| 'quanx' \| 'base64' \| 'rules-flat', platform?: 'all' \| 'desktop' \| 'router' \| 'mobile' }`                                             | 对方案或终端执行无副作用编译预览；支持返回完整配置文件内容或 `rules-flat` 结构化规则表、`diagnostics` 与空分组裁剪报告             |
| `subdeck_query_logs`        | `READ`  | `{ category?: 'all' \| 'mcp' \| 'pull' \| 'source' \| 'probe' \| 'alert' \| 'auth' \| 'config' \| 'template' \| 'profile' \| 'manual_node' \| 'backup' \| 'system', limit?: number, offset?: number }`                                                                                                             | 按类别检索结构化审计日志，用于 Agent 自查回溯                                                                                      |
| `subdeck_upsert_output`     | `WRITE` | `{ action: 'create' \| 'update' \| 'delete' \| 'rotate_token', profileId?: string, name?: string, poolId?: string \| null, schemeId?: string, defaultTarget?: ProfileTarget, defaultPlatform?: PlatformRole, dnsMode?: 'fake-ip' \| 'redir-host', ipv6?: boolean, multiPortEnabled?: boolean, enabled?: boolean }` | 创建或更新输出终端的 `[poolId × schemeId]` 绑定与覆写开关（返回值仅暴露 `tokenPrefix`，不返回完整订阅 URL 密钥以防泄漏）           |
| `subdeck_io_global_config`  | `WRITE` | `{ action: 'export' \| 'import', mode?: 'merge' \| 'replace', configPayload?: unknown }`                                                                                                                                                                                                                           | **导出强制 `maskSecrets: true`（只返回脱敏配置）**；导入支持 `subdeck.config.v3` 增量合并或替换（自动保护既有本地密钥）            |
| `subdeck_rollback_snapshot` | `WRITE` | `{ action: 'list' \| 'rollback', snapshotId?: string, limit?: number }`                                                                                                                                                                                                                                            | 列出近期配置态还原点，或按 `snapshotId` 原子回滚配置态（自动排除 `users` 表与全部 Token / 凭据字段，并写回滚审计日志）             |

### 5.3 可选配套全局 `SKILL.md` 导出规范（`GET /api/mcp/skill.md`）

- 除内置默认架构与安全操作规范（先读后写、四层正交边界、`no-resolve` 与双端口 `simulateRoute` 验证、`compile_preview` 验真、异常处理 `rollback_snapshot`）外，前端「可选配套 Skill」页支持按需勾选约束模块与附加自定义运维指令，后端动态拼装标准 `SKILL.md` Markdown 文本并返回 `Content-Disposition: attachment; filename="SKILL.md"`。

---

## 六、真实仓库架构映射、硬红线与分阶段原子化实施路线图

### 6.1 架构红线（去掉机械行数限制，聚焦真实架构与性能护栏）

1. **解除单文件机械行数硬上限**：
   - 在 `packages/engine/src/__tests__/architecture.test.ts` 中移除 `LINE_BUDGET_RULES`（不再强制 `apps/web` ≤ 320/280 行或后端 ≤ 350/200 行，同步更新 `docs/architecture/MONOREPO_BOUNDARIES.md`），避免为了卡行数而把内聚逻辑强行撕成碎文件。代码组织以职责清晰、高内聚低耦合为唯一准则。
2. **双运行时零污染与跨端依赖红线（继续强校验）**：
   - `@subdeck/shared`、`@subdeck/engine` 100% 纯 TS（零 `node:*`、零 DOM、零数据库驱动导入）；
   - `apps/server-cf` 与 `apps/web` 严禁引入 `@subdeck/engine-adapters` 与 `better-sqlite3`；`packages/api` 禁止直接依赖 `@subdeck/engine-adapters`（`biome.json` `noRestrictedImports` 与 `architecture.test.ts` 保留强校验）。
3. **前端首屏分包守卫与四道门禁**：
   - `apps/web` 必须保持路由级 `React.lazy` 懒加载（将 `NodesPoolPage`、`StrategyRulesPage`、`OutputsPage`、`McpAccessPage`、`SettingsLogsPage` 及重量级 `Dialog`/`CodeMirror`/`TopologyGraph` 留在异步 chunk 内，Shell 首屏仅含轻量路由与必要原语），确保主入口 **`dist/assets/index-*.js` ≤ `60 kB`**；
   - 每次改动或阶段提交前必须四道门禁全绿：**`pnpm lint` + `pnpm -r exec tsc --noEmit` + `pnpm test` + `pnpm build`**。

### 6.2 分阶段原子化落地计划（Stage 1 拆为 1A / 1B，每阶段独立验收并 Commit）

| 阶段         | 交付主题                                                                               | 核心涉及包与目录                                                                                                                                                                                                 | 阶段完成标志与独立验收要点                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| :----------- | :------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Stage 1A** | **解除行数限制、DB 迁移链与数据契约（不改变任何编译输出）**                            | `packages/engine/src/__tests__/architecture.test.ts`、`docs/architecture/MONOREPO_BOUNDARIES.md`、`packages/shared/src/schemas/v3-orthogonal.schema.ts`、`packages/db/{drizzle/0003_v3_orthogonal_mcp.sql,src/}` | 1) 移除 `LINE_BUDGET_RULES`（保留跨端边界断言）；2) `0003` 迁移（`node_pools`、`mcp_snapshots`、`templates.override_ir_json / override_base_hash`、`profiles.pool_id`）四处同构，`d1-migration-chain.test.ts` 与 `local-column-migration.test.ts` 全绿；3) `cleaning_config` / `mcp_config` 存取、`node_pools` 与内置覆盖（含 `/reset` 的 `revision + 1` 与 `upstreamChanged`）repo 层单测；4) 存量 Profile / 模板的编译输出与升级前逐字节一致（快照比对）                        |
| **Stage 1B** | **编译器能力对齐**                                                                     | `packages/shared/src/ir/`、`packages/engine/src/`                                                                                                                                                                | 1) 清洗双路径（有 `poolId` → 全局 `cleaning_config`；无 `poolId` → 模板 `nodePipeline`）与 `dedupIp`（`exitIp` 优先，空 IP 回退 `server:port:protocol`，不误并）；2) `excludedItems` / `excludeTarget`、统一 `ruleOrder`（编译器与 `simulateRoute` 共用同一序列）、`rules-flat`；3) 新增 `shadowrocket-conf` 编译器，`shadowrocket` 输出保持不变；4) `onlyQuality` 缺少体检数据时的 `diagnostics` 告警；以上与老 `TemplateIRv1` 兼容单测全绿                                      |
| **Stage 2**  | **正交 CRUD API、`subdeck.strategy.v3` / `config.v3` 与日志增强**                      | `packages/api/src/routes/{sources,templates,profiles,backup,system}.routes.ts`、`packages/api/src/services/`                                                                                                     | 1) 新增 `/api/pools`、`/api/settings/cleaning`、`/api/templates/:id/reset`、`GET/DELETE /api/system/audit-logs?category=...`（兼容既有分类 + `config` 分组）；2) `/sub/:token` 接入 `pool_id` 解析、ETag 指纹联动与 `pull` 审计日志（同 `profileId + UA` 10 分钟 1 条，`waitUntil` 异步写入）；3) `subdeck.strategy.v3` 与 `subdeck.config.v3`（脱敏导入保护）API 测试全绿                                                                                                        |
| **Stage 3**  | **双运行时全局 MCP Server（18 工具 + 独立鉴权 + 轻量快照回滚）**                       | `packages/db/src/repositories/mcp.repo.ts`、`packages/api/src/routes/mcp.routes.ts`、`packages/api/src/services/mcp/`                                                                                            | 1) `POST /api/mcp`（Bearer Token 独立鉴权 + JSON-RPC 2.0）与 `mcp` 管理端点实现；2) 18 工具入参/出参校验、三域写权限拦截、`autoSnapshotOnWrite`（上限 20 条，不含大快照与任何 Token / 凭据字段，回滚不恢复已轮换 Token）、MCP 强制脱敏与 Workers 测活降级单测全绿；3) `GET /api/mcp/skill.md` 通过                                                                                                                                                                                |
| **Stage 4**  | **前端 V3 成熟底座（Radix UI + AuthGate + URL 路由）与「总览面板」「节点池」干净重写** | `apps/web/package.json`、`apps/web/src/{App.tsx,components/ui/,components/layout/,pages/{auth,overview,nodes}/}`                                                                                                 | 1) 引入 `radix-ui` + History URL 路由器与 V3 设计原语（`.panel-card`、`.master-card`、`DropdownMenu`、绿启灰关 `.ui-switch`、全站实时顶栏状态胶囊），清理 hand-rolled 旧 UI；2) 重写 `AuthScreen`（适配 CF Workers D1 首次初始化 ≥10 位密码 / 登录）及 `164px ↔ 56px ↔ <720px 常驻 48px 图标轨（可展开 196px 抽屉）` 单行侧边栏、竖屏 `≤540px` 横滑主卡片/堆叠卡片表、四列 `OverviewPage`；3) 重写两栏 `NodesPoolPage`（`清洗策略 ▾` 收口条 + 四列节点表 + SSE `useProbeStream`） |
| **Stage 5**  | **「策略规则」工作台干净重写**                                                         | `apps/web/src/pages/strategies/`                                                                                                                                                                                 | 1) 按 V3 两栏收口规范重装 `/strategies/:schemeId?`，单一视图 `<select>`（含编排 / 分组 / 汇总 / 规则集仓库）+ `操作 ▾` 菜单，支持内置方案原地微调与恢复默认；2) 实现可展开多端口摘要条、`[+ 添加分组 ▾]`、点击行展开编辑与升降优先级（去掉每行多枚按钮）、`<select>` + `<optgroup>` 端口命中测试及四格式汇总 `<select>`                                                                                                                                                           |
| **Stage 6**  | **「多端输出」「MCP 接入」「设置与日志」重写与全仓总验收**                             | `apps/web/src/pages/{outputs,mcp,settings}/`                                                                                                                                                                     | 1) 重写 `OutputsPage`（`<optgroup>` 客户端 `<select>` + `操作 ▾` + `[节点池 × 分流方案]` 正交绑定 + `[编译选项 ▾]` 与 `empty-guard` 只读保护）；2) 懒加载 `McpAccessPage`（`<select>` 接入片段 + 三域开关 + 18 工具表）；3) 重写 `SettingsLogsPage`（日志分类 `<select>` + 管理员改密/会话安全卡 + 脱敏备份）；4) 清理淘汰 V2 死文件，验证 `pnpm lint`（0 a11y 告警）、`tsc --noEmit`、`architecture.test.ts`、`pnpm test`、`pnpm build`（主入口 `≤ 60 kB`）全绿                  |

---

## 七、审核决议记录（2026-12-17）

> 依据对照真实代码的审核结论修订。下列条目为已定规则，后续阶段按此执行；正文对应章节已同步修改。

|  #  | 问题                                                | 决议                                                                                                                                                       | 正文位置           |
| :-: | :-------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------- |
|  1  | 初始化页称「管理员密码派生 AES 主密钥」，与代码不符 | 加密主密钥是运行时注入的 `APP_SECRET`；管理员密码只用于登录，改密码不重加密数据；CF 部署必须 `wrangler secret put APP_SECRET`，更换前须先做口令加密备份    | 1.2 第 6 条        |
|  2  | MCP 工具计数写成 6 读                               | 18 个工具 = 7 READ + 11 WRITE（节点 2+4、策略 2+4、输出 3+3）；顶栏写数按已授权写域实时计算，上限 11                                                       | 1.2 第 1 条、5.2   |
|  3  | `?target=shadowrocket` 改为 `.conf` 会破坏老订阅    | `shadowrocket` 输出保持纯 URI 不变；新增 `shadowrocket-conf` target 输出完整 `.conf`                                                                       | 2.4、5.2、Stage 1B |
|  4  | 快照回滚可能恢复已轮换的 Token                      | 快照不保存、回滚不恢复任何 Token / 凭据字段（Profile Token、MCP Token、订阅 URL、自建节点凭据）                                                            | 3.1、5.1、Stage 3  |
|  5  | 日志新分类与既有 `category` 取值不一致              | 保留既有取值，只新增 `mcp / pull / probe / alert`；前端新增 `config` 分组覆盖 template/profile/manual_node/backup/system                                   | 2.6、5.2、Stage 2  |
|  6  | 全局清洗与模板 `nodePipeline` 两个来源              | 有 `poolId` 只用全局 `cleaning_config`；无 `poolId` 只用模板 `nodePipeline`；互斥、不合并，并返回 `cleaningSource`                                         | 3.3 第 2 条        |
|  7  | CF Workers 无体检数据时高纯净池为空                 | 自建节点始终入池；缺 `ispType` 的订阅节点严格不入池；界面显示 `▲ 缺少体检数据`，编译输出 `diagnostics` 告警，不静默生成空分组                              | 2.2                |
|  8  | 内置方案微调后收不到官方更新                        | 新增 `templates.override_base_hash`；官方基线变化时返回 `upstreamChanged` 并提示「官方已更新」，由用户选择查看差异或恢复默认；`/reset` 同样 `revision + 1` | 3.1、3.3 第 1 条   |
|  9  | 每次拉取写日志放大 D1 写入                          | 同 `profileId + UA` 10 分钟最多 1 条，依据现有 `last_access_at / last_access_ua` 判断，`waitUntil` 异步写入不阻塞响应                                      | 2.6、Stage 2       |
| 10  | Stage 1 范围过大                                    | 拆为 Stage 1A（迁移 + 数据契约，编译输出不变）与 Stage 1B（编译器能力）                                                                                    | 6.2                |
| 11  | 第二章仍是旧版按钮 / Tab 交互                       | 2.1–2.6 已统一为下拉、折叠与 `操作 ▾` 收口写法                                                                                                             | 第二章             |
| 12  | 原型按分组筛选后上下移动规则会与隐藏规则互换        | 上下移动只在当前可见规则间交换                                                                                                                             | 2.3、原型          |
