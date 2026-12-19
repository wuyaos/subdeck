# SubDeck

轻量级、双运行环境（Node.js 24+ 与 Cloudflare Workers）、全客户端代理订阅与策略组可视化控制面。

SubDeck 将上游机场订阅与自建节点统一解析为标准化内部模型（IR），通过可视化「策略与分流」工作台完成节点清洗、链式代理编排、地域聚合与规则分流后，按客户端原生能力实时编译为 Mihomo (Clash.Meta)、Sing-box 1.12+、Surge、Loon、Shadowrocket、Quantumult X 与 Base64 订阅配置。

## 核心特性

- **双运行环境与零原生编译依赖**：
  - **Node.js 24+ 本地/容器部署**：使用 Node.js 内置 `node:sqlite`（`DatabaseSync`）与 Drizzle ORM，无需 `better-sqlite3` 或任何 C++ 原生编译工具链，单容器内存占用低。
  - **Cloudflare Workers + D1 无服务器部署**：纯 Web Standards 实现（零 `node:*` 依赖），结合 Workers Static Assets 静态托管前端与 D1 数据库，单入口即可完成全栈分发。
- **9 种协议解析与精准去重**：
  - 支持解析 Clash YAML、Sing-box JSON、Base64 编码 URI 列表与纯文本 URI 列表。
  - 完整支持 `vless`、`vmess`、`trojan`、`ss`、`hysteria2`、`tuic`、`wireguard`、`socks5`、`http` 共 9 种协议。
  - `server_port_type_creds` 策略在服务器、端口、协议与凭据之外，额外结合传输层（WS、gRPC、HTTP、HTTPUpgrade、XHTTP 的路径与 Host）、TLS SNI、Reality（`publicKey` / `shortId`）、Obfs 与插件参数生成去重键，避免 Cloudflare CDN 优选或多传输路径复用节点被误合并。
- **5 套开箱即用的内置预设模板**：
  - `openclash-general`（OpenClash 通用完整版）：28 策略组 / 45 规则集，含广告拦截与防泄露 DNS。
  - `openclash-router`（OpenClash 路由器版）：27 策略组 / 39 规则集，移除本地广告规则以便旁路由或 AdGuardHome 统一接管。
  - `openclash-app-proxy`（OpenClash 应用分流版）：27 策略组 / 37 规则集，面向系统级分应用代理场景。
  - `youko-standard`（Youko 清爽分流版）：10 策略组，聚焦 Emby、AI、Telegram 等高频场景，精简高效。
  - `blank`（空白模板）：仅包含基础选择组，适合从零自由编排规则拓扑。
- **364 条紧凑地域 Emoji 标记与弱区域折叠**：
  - 内置 116 组地域旗帜与 16 项特殊匹配（对应 364 条经典匹配规则），支持国旗前置规范化（`flagFronting`）、来源前缀与倍率过滤。
  - 支持弱区域折叠阈值（`?threshold=`），自动将节点数不足阈值的可折叠地区组归并至兜底组，保持客户端界面清爽。
- **一等公民中转代理组（链式代理 + 防直连泄露）**：
  - 在模板编辑器中直接建模「中转入口」与「落地节点」，编译阶段自动展开为 Mihomo `dialer-proxy` 与 Sing-box `detour`。
  - 默认启用落地节点隔离（`isolateLandingNodes`），防止高敏落地节点被其他通用策略组匹配而直接暴露真实 IP 或绕过前置中转。
- **单区域「策略与分流」工作台 + 右侧客户端实际策略视图**：
  - 左侧统一工作台集中编排中转组、策略组、规则集与自定义分流规则，支持分组内直达绑定规则、规则优先级调整与 `no-resolve` 控制。
  - 右侧联动展示目标客户端真实编译出的策略组结构、成员命中计数、被剪枝空组提示与 DAG 环路拓扑图。
- **CN 规则源镜像加速与在线规则转换**：
  - 支持针对 GitHub 规则源的编译期 URL 重写，默认启用 `testingcf.jsdelivr.net`（`jsdelivr-testingcf`），并可选 `cdn.jsdelivr.net`（`jsdelivr`）、`fastly.jsdelivr.net`（`jsdelivr-fastly`）、自定义 gh-proxy 反代前缀（`ghproxy`，默认 `https://ghfast.top/`）或关闭直连（`off`）。
  - 提供 `GET /ruleset/:id.json` 实时规则集转换接口，自动将仅有 Clash/Mihomo 规则源的条目转换为 Sing-box Rule-Set JSON 并缓存。
- **自动解析订阅名与流量状态**：
  - 探测与同步订阅时按优先级自动识别名称：`Profile-Title`（支持 `base64:` 编码）> `Content-Disposition` > URL `#fragment` > URL 查询参数 > 主机名。
  - 自动解析并聚合多个上游源的 `Subscription-Userinfo` 与 `Profile-Update-Interval` 响应头，向客户端透传订阅名称与剩余流量。
- **防泄漏 DNS 与高级覆写**：
  - 内置防泄露 Fake-IP（`anti-leak-fakeip`）、防泄露 Redir-Host（`anti-leak-redir`）、国内兼容模式（`compatible-domestic`）与自定义配置，支持独立配置 Bootstrap、国内、节点解析与海外 DNS。
  - 支持为 Mihomo（YAML）和 Sing-box（JSON）提供深层（`deep`）或浅层（`shallow`）配置覆写。
- **节点质量体检、后台定时同步与告警通知（Node.js 端）**：
  - 内置两阶段 Mihomo 探测引擎（Pass 1 零端口高并发测活 → Pass 2 存活节点按需绑端口深测），覆盖 6 大维度 16 项解锁/诊断插件、IP 纯净度查询与按需吞吐测速，并以指数滑动平均（EMA）维护节点历史存活分。
  - 支持 Web 控制台可视化配置定时体检 Cron（实时热重载）、后台订阅源到期自动巡检同步，以及 Telegram / Bark / 通用 Webhook 告警（含 24 小时冷却防骚扰）。
- **跨密钥加密备份与浅色/深色主题**：
  - 支持将来源、可选节点快照、自建节点、自定义模板、分发配置与系统设置导出为独立口令加密的备份文件（PBKDF2-SHA256 + AES-256-GCM），跨设备/跨运行时导入后自动使用新实例 `APP_SECRET` 重加密入库。
  - 管理控制台支持中英文界面与浅色/深色主题切换。

## 架构总览

本项目采用 pnpm Monorepo 管理，核心模块划分如下：

```text
subdeck/
├── packages/
│   ├── shared/        # @subdeck/shared：TemplateIRv1 Schema、DTO 类型、Web Crypto 加解密、内置预设与规则目录
│   ├── engine/        # @subdeck/engine：5 阶段编译管线、9 协议解析、去重/Emoji、DAG 与中转展开、7 客户端编译器
│   ├── engine-adapters/ # @subdeck/engine-adapters：Node 端 Mihomo 两阶段探测引擎、端口分配与 6 维度插件
│   ├── db/            # @subdeck/db：Drizzle Schema、SQL 迁移（packages/db/drizzle/*.sql）、node:sqlite / D1 适配器
│   └── api/           # @subdeck/api：基于 Hono 的跨平台 API、鉴权、加密备份与 /sub、/ruleset 分发路由
├── apps/
│   ├── web/           # @subdeck/web：React 19 + Vite 6 + Tailwind CSS v4 管理控制台 SPA（构建输出 apps/web/dist）
│   ├── server-node/   # @subdeck/server-node：Node.js 24+ 运行入口（构建输出 apps/server-node/dist/index.mjs）
│   └── server-cf/     # @subdeck/server-cf：Cloudflare Workers 入口（构建输出 apps/server-cf/dist/index.js）
├── Dockerfile         # 多阶段构建（node:24-alpine，运行产物 /app/server.mjs 与 /app/web/dist）
├── docker-compose.yml # Docker Compose 编排模板（持久化挂载 /data/subdeck.db）
├── wrangler.jsonc     # Cloudflare Workers 与 D1 绑定配置文件
└── docs/DEPLOYMENT.md # 完整分步部署与反向代理指南
```

## 快速开始

完整环境配置、环境变量说明、systemd 守护、Nginx/Caddy 反向代理以及跨平台数据迁移请参阅 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)。

### 1. 本地源码运行（Node.js 24+）

```bash
# 1. 安装依赖（需 Node.js >=22.13.0，推荐 Node.js 24+ 与 pnpm >=9）
pnpm install

# 2. 构建前端静态资源与 Node 服务端产物
pnpm --filter @subdeck/web build
pnpm --filter @subdeck/server-node build

# 3. 设置密钥并启动服务（首次启动自动建表并初始化内置模板）
export APP_SECRET="$(openssl rand -base64 32)"
export DB_PATH="./data/subdeck.db"
export PORT=3000
node apps/server-node/dist/index.mjs
```

启动后访问 `http://127.0.0.1:3000` 完成管理员初始化设置。

### 2. Docker Compose 一键部署（推荐）

官方预构建镜像 `ghcr.io/wuyaos/subdeck:latest` 支持 `linux/amd64`（内置 `amd64-compatible` Mihomo，兼容 J1900 / J4125 / N5105 等软路由 CPU）与 `linux/arm64` 双架构，开箱支持节点质量体检。

**方式 A：直接拉取预构建镜像（无需克隆仓库，适合 iStoreOS / NAS / VPS）**

```yaml
# docker-compose.yml
services:
  subdeck:
    image: ghcr.io/wuyaos/subdeck:latest
    container_name: subdeck
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      DB_PATH: "/data/subdeck.db"
      APP_SECRET: "请替换为_openssl_rand_-base64_32_生成的随机密钥"
      # PUBLIC_BASE_URL: "https://sub.example.com"
      # PROBE_CRON: "0 */6 * * *"
      # SOURCE_SYNC_CRON: "*/15 * * * *"
    volumes:
      - ./data:/data
```

```bash
docker compose up -d
# 后续升级镜像（本地 SQLite 表结构会自动迁移，无需手动执行 SQL）
docker compose pull && docker compose up -d
```

**方式 B：在仓库内从源码本地构建**

```bash
echo "APP_SECRET=$(openssl rand -base64 32)" > .env
docker compose up -d --build
```

默认监听宿主机 `3000` 端口（可通过 `SUBDECK_PORT` 修改），SQLite 数据库持久化保存在 `/data/subdeck.db`。

### 3. Cloudflare Workers + D1 部署

```bash
# 1. 创建 D1 数据库并记下返回的 database_id，填入 wrangler.jsonc
pnpm exec wrangler d1 create subdeck-db

# 2. 应用数据库初始迁移
pnpm exec wrangler d1 migrations apply subdeck-db --remote

# 3. 设置加密密钥
pnpm exec wrangler secret put APP_SECRET

# 4. 构建前端并部署 Worker
pnpm --filter @subdeck/web build && pnpm --filter @subdeck/server-cf deploy
```

## 订阅分发参数说明

每个分发配置（Profile）都会生成唯一订阅地址 `https://<域名>/sub/<token>`，支持通过 URL 查询参数动态覆盖输出行为：

| 参数         | 可选值 / 类型                                                                          | 默认行为                                                 | 说明                                                                                                  |
| ------------ | -------------------------------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `target`     | `auto` / `mihomo` / `singbox` / `surge` / `loon` / `shadowrocket` / `quanx` / `base64` | Profile 默认目标或按 `User-Agent` 自动识别               | 指定输出格式，同时兼容常见别名（如 `clash`、`stash`、`sb`、`sfa`、`sr`、`qx`、`uri`、`v2rayn` 等）。  |
| `ipv6`       | `true` / `false` / `1` / `0`                                                           | 继承 Profile 或模板 DNS 设置                             | 强制开启或关闭输出配置中的 IPv6 支持。                                                                |
| `threshold`  | 非负整数（如 `3`）                                                                     | 继承 Profile 或模板设置（默认 `0` 不折叠）               | 弱区域折叠阈值：节点数量少于该值的可折叠地区策略组会被归并进兜底选择组。                              |
| `groupemoji` | `true` / `false` / `1` / `0`                                                           | 继承 Profile 或模板设置（默认 `true`）                   | 控制策略组名称是否保留前置 Emoji（设为 `false` 时自动去除组名前缀 Emoji）。                           |
| `full`       | `true` / `false` / `1` / `0`                                                           | 继承 Profile 或模板设置（默认 `true`）                   | 设为 `false` 时仅输出精简配置或节点片段，适合二次接入外部模板。                                       |
| `mirror`     | `off` / `jsdelivr` / `jsdelivr-testingcf` / `jsdelivr-fastly` / `ghproxy`              | 继承 Profile 或全局系统设置（默认 `jsdelivr-testingcf`） | 动态切换规则集上游 GitHub URL 的镜像加速源。                                                          |
| `platform`   | `auto` / `router` / `desktop` / `mobile` / `all`                                       | 继承 Profile 默认平台或按 `User-Agent` 推断              | 指定下发设备端角色，用于按平台筛选分流规则（优先级：`?platform=` > Profile `defaultPlatform` > UA）。 |
| `download`   | `true` / `false` / `1` / `0`                                                           | `false`                                                  | 设为 `true` 时响应头使用 `Content-Disposition: attachment`，触发客户端或浏览器直接保存文件。          |

**使用示例**：

```text
# 自动按客户端 User-Agent 识别格式，并开启 3 节点弱区域折叠
https://sub.example.com/sub/your_token_here?threshold=3

# 强制输出 Sing-box 1.12+ 配置，启用 IPv6 并关闭规则源镜像
https://sub.example.com/sub/your_token_here?target=singbox&ipv6=true&mirror=off

# 强制输出无组名 Emoji 的 Mihomo 配置
https://sub.example.com/sub/your_token_here?target=mihomo&groupemoji=false
```

## 常用开发脚本

```bash
pnpm dev          # 并行启动各工作区开发模式
pnpm lint         # 使用 Biome 检查全仓代码规范与跨端依赖护栏
pnpm format:check # 检查全仓 Biome 代码格式
pnpm typecheck    # 对全部 8 个工作区包执行 TypeScript 类型检查
pnpm test         # 运行 Vitest 单元测试与架构守卫套件
pnpm build        # 构建全部工作区产物
pnpm db:generate  # 基于 packages/db/src/schema.ts 生成 Drizzle SQL 迁移
```
