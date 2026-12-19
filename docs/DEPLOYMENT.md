# SubDeck 部署与运维指南

本文档提供 SubDeck 在**本地源码（Node.js 24+）**、**Docker / Docker Compose**、**Cloudflare Workers + D1** 环境下的完整部署步骤，以及**反向代理 HTTPS 配置**与**跨平台加密备份迁移**方案。

---

## 目录

- [1. 本地源码部署（Node.js 24+ 原生 sqlite）](#1-本地源码部署nodejs-24-原生-sqlite)
- [2. Docker 与 Docker Compose 部署](#2-docker-与-docker-compose-部署)
- [3. Cloudflare Workers + D1 部署](#3-cloudflare-workers--d1-部署)
- [4. 反向代理（Nginx / Caddy HTTPS 配置）](#4-反向代理nginx--caddy-https-配置)
- [5. 跨平台加密备份与迁移](#5-跨平台加密备份与迁移)
- [6. V3 全局 MCP Server 接入与运维](#6-v3-全局-mcp-server-接入与运维)

---

## 1. 本地源码部署（Node.js 24+ 原生 sqlite）

SubDeck 服务端直接调用 Node.js 内置的 `node:sqlite`（`DatabaseSync`），不依赖 `better-sqlite3` 等 C++ 原生模块，无需安装 `python3`、`make` 或 `node-gyp`。

### 1.1 环境准备

- **Node.js**：推荐 **24.x LTS**（`package.json` 声明最低版本为 `>=22.13.0`，Node 24+ 默认稳定启用 `node:sqlite`）
- **pnpm**：`>=9.0.0`（仓库配置 `packageManager` 为 `pnpm@12.18.0`，可通过 `corepack enable` 启用）

验证环境版本：

```bash
node -v
corepack enable
pnpm -v
```

### 1.2 安装依赖与构建产物

在项目根目录执行：

```bash
pnpm install --frozen-lockfile
pnpm --filter @subdeck/web build
pnpm --filter @subdeck/server-node build
```

也可以直接运行 `pnpm build` 构建所有工作区包。构建完成后生成的核心产物如下：

- 前端静态资源：`apps/web/dist`（入口为 `apps/web/dist/index.html`）
- Node 服务端单文件 Bundle：`apps/server-node/dist/index.mjs`

### 1.3 环境变量说明

`apps/server-node/src/index.ts` 支持以下环境变量：

| 变量名               | 默认值                    | 必填         | 说明                                                                                                                                                                                                                                         |
| -------------------- | ------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`               | `3000`                    | 否           | HTTP 监听端口。                                                                                                                                                                                                                              |
| `HOST`               | `0.0.0.0`                 | 否           | HTTP 监听地址；如仅由本机 Nginx/Caddy 反代，建议设为 `127.0.0.1`。                                                                                                                                                                           |
| `DB_PATH`            | `./data/subdeck.db`       | 否           | SQLite 数据库文件路径（支持 `:memory:`）。启动时会自动创建父目录、`INITIAL_SCHEMA_SQL` 建表与内置模板初始化。                                                                                                                                |
| `APP_SECRET`         | 自动生成到 `.app_secret`  | 生产强烈建议 | 用于加密存储数据库中的订阅 URL、节点凭据、Profile Token 及签发登录会话的密钥，建议至少 32 字节随机字符串。若未设置且 `DB_PATH` 不是 `:memory:`，服务端会在 `DB_PATH` 同目录自动生成 `.app_secret`（权限 `0600`）以保持重启后会话与密文可用。 |
| `WEB_DIST_DIR`       | 自动探测                  | 否           | 显式指定前端 `dist` 目录路径。未设置时会自动检查 `../../web/dist`、`../../../apps/web/dist`、`./apps/web/dist` 等相对位置。                                                                                                                  |
| `PUBLIC_BASE_URL`    | 按请求头推导              | 否           | 显式指定对外访问的完整基础 URL（例如 `https://sub.example.com`），用于生成分享链接、Sing-box `/ruleset/:id.json`、Shadowrocket `/ruleset/:id.list` 及 MCP 端点地址。                                                                         |
| `PROBE_CRON`         | `0 */6 * * *`（首次播种） | 否           | 首次启动时播种数据库中的定时节点体检 Cron 表达式（设为 `off`/`false` 表示默认关闭）；落库后以 Web 控制台「定时与告警设置」为准并支持热更新。                                                                                                 |
| `SOURCE_SYNC_CRON`   | `*/15 * * * *`            | 否           | 后台订阅源到期巡检 Cron（每周期检查已到达 `syncIntervalMin` 的启用订阅源并自动同步）；设为 `off` 或 `false` 可关闭。                                                                                                                         |
| `PROBE_INGEST_TOKEN` | 未启用                    | 否           | 外部探针节点结果上报接口（`/api/probes/ingest`）的 Bearer 鉴权令牌，Node 端与 Cloudflare Workers 端均支持。                                                                                                                                  |
| `MIHOMO_BIN_PATH`    | 自动探测                  | 否           | 显式指定本机 Mihomo 内核二进制路径（用于节点质量体检）。未设置时自动从 `PATH` 及常见安装目录探测；Docker 镜像已内置 `/usr/local/bin/mihomo`。                                                                                                |

### 1.4 前台试运行

```bash
mkdir -p /opt/subdeck/data
export HOST=127.0.0.1
export PORT=3000
export DB_PATH=/opt/subdeck/data/subdeck.db
export APP_SECRET="$(openssl rand -base64 32)"

node apps/server-node/dist/index.mjs
```

看到类似日志即表示启动成功：

```text
[subdeck] server-node listening on http://127.0.0.1:3000 (db: /opt/subdeck/data/subdeck.db)
```

### 1.5 使用 systemd 进程守护（Linux）

假设源码位于 `/opt/subdeck`，建议创建专用非特权系统用户并配置环境变量文件：

```bash
sudo useradd --system --no-create-home --shell /usr/sbin/nologin subdeck || true
sudo mkdir -p /opt/subdeck/data
sudo chown -R subdeck:subdeck /opt/subdeck
```

创建环境配置文件 `/etc/subdeck.env`（权限设为 `0600`）：

```bash
sudo tee /etc/subdeck.env > /dev/null <<'EOF'
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
DB_PATH=/opt/subdeck/data/subdeck.db
APP_SECRET=请替换为_openssl_rand_-base64_32_生成的随机密钥
EOF
sudo chmod 600 /etc/subdeck.env
sudo chown subdeck:subdeck /etc/subdeck.env
```

创建 `/etc/systemd/system/subdeck.service`：

```ini
[Unit]
Description=SubDeck Proxy Subscription Control Plane
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=subdeck
Group=subdeck
WorkingDirectory=/opt/subdeck
EnvironmentFile=/etc/subdeck.env
ExecStart=/usr/bin/node /opt/subdeck/apps/server-node/dist/index.mjs
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

启用并启动服务：

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now subdeck
sudo systemctl status subdeck
sudo journalctl -u subdeck -f
```

---

## 2. Docker 与 Docker Compose 部署

仓库根目录已提供多阶段构建的 `Dockerfile`（基于 `node:24-alpine`）以及 `docker-compose.yml`，同时 GitHub Actions 自动发布 `ghcr.io/wuyaos/subdeck:latest` 双架构镜像（`linux/amd64` 与 `linux/arm64`）。镜像构建阶段会自动内置静态 Mihomo 内核至 `/usr/local/bin/mihomo`（x86_64 采用 `amd64-compatible` 版本，兼容 J1900 / J4125 / N5105 等软路由 CPU），开箱支持节点质量体检。容器内以非 root 用户 `node` 运行，内置默认环境变量为 `PORT=3000`、`HOST=0.0.0.0`、`DB_PATH=/data/subdeck.db`、`WEB_DIST_DIR=/app/web/dist`。

### 2.1 方式一：直接拉取预构建镜像（推荐，适合 iStoreOS / NAS / VPS）

无需克隆源码，在任意空目录创建 `docker-compose.yml`（按需修改端口与密钥）：

```yaml
services:
  subdeck:
    image: ghcr.io/wuyaos/subdeck:latest
    container_name: subdeck
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      PORT: "3000"
      DB_PATH: "/data/subdeck.db"
      APP_SECRET: "请替换为_openssl_rand_-base64_32_生成的随机密钥"
      # 可选配置：
      # PUBLIC_BASE_URL: "https://sub.example.com"
      # PROBE_CRON: "0 */6 * * *"
      # SOURCE_SYNC_CRON: "*/15 * * * *"
    volumes:
      - ./data:/data
    healthcheck:
      test:
        [
          "CMD",
          "node",
          "-e",
          "fetch('http://127.0.0.1:3000/api/system/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))",
        ]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 10s
```

启动容器（若使用 `./data:/data` 绑定挂载，需确保宿主机 `data` 目录对容器内 `node` 用户 `uid=1000` 可写）：

```bash
mkdir -p data && chown -R 1000:1000 data
docker compose up -d
```

### 2.2 方式二：在仓库内从源码构建

在项目根目录创建 `.env` 文件保存 `APP_SECRET`（切勿使用示例默认值）：

```bash
echo "APP_SECRET=$(openssl rand -base64 32)" > .env
chmod 600 .env
docker compose up -d --build
```

查看运行状态与日志：

```bash
docker compose ps
docker compose logs -f subdeck
```

### 2.3 数据持久化与目录说明

`docker-compose.yml` 默认声明了命名卷 `subdeck_data` 挂载至容器内 `/data`：

- 数据库文件位于容器内的 `/data/subdeck.db`（WAL 模式运行，正常运行时会伴随 `/data/subdeck.db-wal` 与 `/data/subdeck.db-shm`）。
- 切勿在未备份或未保存原 `APP_SECRET` 的情况下更换密钥，否则原有加密存储在数据库中的订阅链接与 Token 将无法解密。

### 2.4 版本升级、数据库自动迁移与 iStoreOS 安全升级流程

Node.js / Docker 端启动时会自动执行幂等的本地 SQLite 建表与增量迁移（涵盖 V2 节点体检表及 V3 `0003` 的 `node_pools`、`mcp_snapshots`、`templates.override_ir_json`、`profiles.pool_id` 等结构，原有数据 100% 保留），升级无需手动跑 SQL。

**通用快速升级**：

```bash
# 使用预构建镜像（推荐）
docker compose pull && docker compose up -d

# 或使用本地源码构建
git pull --ff-only && docker compose up -d --build
```

**iStoreOS / 生产环境推荐安全升级流程（先停库冷备，再切换容器）**：

以 iStoreOS / NAS Compose 目录（例如 `/opt/docker/subdeck`，端口映射 `4577:3000`）为例：

```bash
cd /opt/docker/subdeck

# 1. 先拉取最新双架构镜像（此时旧容器仍正常对外服务）
docker pull ghcr.io/wuyaos/subdeck:latest

# 2. 停止容器确保 SQLite WAL 检查点完整落盘
docker compose stop subdeck

# 3. 停库冷备 ./data 目录（保留 .env 中的 APP_SECRET 切勿覆盖）
tar -czf "data-backup-pre-$(date +%Y%m%d-%H%M).tar.gz" data

# 4. 启动新版容器并自动完成数据库迁移
docker compose up -d

# 5. 健康检查与登录状态验证（--noproxy '*' 避免走本机代理）
curl -sf --noproxy '*' http://127.0.0.1:4577/api/system/health
curl -sf --noproxy '*' http://127.0.0.1:4577/api/auth/status
```

**紧急回滚步骤**（若升级后出现异常）：

```bash
docker compose stop subdeck
mv data "data-broken-$(date +%Y%m%d-%H%M)"
tar -xzf data-backup-pre-<tag>.tar.gz
# 在 docker-compose.yaml 将 image 临时固定为升级前的 ghcr.io/wuyaos/subdeck:sha-<commit> 后重启
docker compose up -d
```

### 2.5 容器备份方式

推荐优先通过 Web 控制台「系统设置与加密备份」导出独立加密备份包（`.subdeck-backup.json`）。如需进行文件级冷备：

```bash
# 停止容器确保 SQLite WAL 检查点完整落盘后再备份卷
docker compose stop subdeck
docker run --rm -v subdeck_subdeck_data:/data -v "$(pwd):/backup" alpine \
  tar czf "/backup/subdeck-data-$(date +%F).tar.gz" -C /data .
docker compose start subdeck
```

> 提示：请同时妥善备份 `.env` 中的 `APP_SECRET`，文件级冷备必须配合相同的 `APP_SECRET` 才能恢复解密。如需跨密钥恢复，请使用第 5 节中的加密备份包。

---

## 3. Cloudflare Workers + D1 部署

SubDeck 的 `apps/server-cf` 入口完全基于 Web 标准 API 构建，编译产物 `apps/server-cf/dist/index.js` 不含任何 `node:*` 模块，通过 Cloudflare Workers Static Assets 托管 `apps/web/dist` 前端页面，并通过 D1 存储业务数据。

### 3.1 登录 Wrangler 并安装依赖

```bash
pnpm install --frozen-lockfile
pnpm exec wrangler login
```

### 3.2 创建 D1 数据库

```bash
pnpm exec wrangler d1 create subdeck-db
```

命令执行后会输出类似如下信息，记录其中的 `database_id`：

```text
{
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "subdeck-db",
      "database_id": "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
    }
  ]
}
```

### 3.3 配置 `wrangler.jsonc`

打开仓库根目录的 `wrangler.jsonc`，将 `d1_databases[0].database_id` 替换为上一步获取的真实 ID。当前配置关键字段如下：

```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "subdeck",
  "main": "apps/server-cf/src/index.ts",
  "compatibility_date": "2025-04-01",
  "compatibility_flags": ["nodejs_compat"],
  "assets": {
    "directory": "apps/web/dist",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*", "/sub/*", "/ruleset/*"]
  },
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "subdeck-db",
      "database_id": "请替换为你的_D1_DATABASE_ID",
      "migrations_dir": "packages/db/drizzle"
    }
  ]
}
```

配置说明：

- **`d1_databases` 绑定 `DB`**：对应 `apps/server-cf/src/index.ts` 中的 `env.DB`。
- **`assets` 绑定 `ASSETS`**：在运行部署命令前必须先构建 `apps/web`，使 `apps/web/dist` 存在最新静态文件；`not_found_handling: "single-page-application"` 支持前端路由回退到 `index.html`。
- **`run_worker_first`**：确保 `/api/*`、`/sub/*` 与 `/ruleset/*` 路由始终优先交由 Worker 执行，不被静态资源兜底拦截。

### 3.4 执行数据库迁移（含 V3 `0003`）

`wrangler.jsonc` 已将 `migrations_dir` 指向 `packages/db/drizzle`，包含按序执行的完整迁移链：

1. `0000_initial.sql`（基础表结构）
2. `0001_v2_node_health.sql`（节点健康体检与 IP 纯净度缓存表）
3. `0002_profile_default_platform.sql`（终端默认平台角色列）
4. `0003_v3_orthogonal_mcp.sql`（V3 虚拟节点池 `node_pools`、MCP 写前快照 `mcp_snapshots`、内置方案覆写列 `templates.override_ir_json` / `override_base_hash`、`profiles.pool_id`）

首次部署或从 V2 升级至 V3 前，请先在远端 D1 应用迁移（从 V2 升级建议先在 Web 控制台导出 V1 加密备份）：

```bash
pnpm exec wrangler d1 migrations apply subdeck-db --remote
```

> 如需在本地模拟器调试，可执行 `pnpm exec wrangler d1 migrations apply subdeck-db --local`。`migrations apply` 会自动按序号顺序执行全部未应用的 SQL 迁移文件（包括 `0003_v3_orthogonal_mcp.sql`），避免手动逐个执行遗漏增量表结构。

数据库建表完成后，Worker 在首次收到后端请求时会自动执行 `seedBuiltinTemplates(dbRuntime)` 写入全部内置预设方案。

### 3.5 设置 `APP_SECRET` 密钥

Cloudflare Workers 入口强制检查 `env.APP_SECRET`，未配置时所有请求都会返回 HTTP `500`。执行以下命令交互式写入强随机密钥（可用 `openssl rand -base64 32` 生成）：

```bash
pnpm exec wrangler secret put APP_SECRET
```

### 3.6 构建并部署

```bash
pnpm --filter @subdeck/web build && pnpm --filter @subdeck/server-cf deploy
```

如需在本地验证 Worker 代码打包是否成功（输出 `apps/server-cf/dist/index.js`），可执行：

```bash
pnpm --filter @subdeck/server-cf build
```

### 3.7 绑定自定义域名与 `/ruleset/:id.{json,list}` 说明

1. **绑定自定义域名**：
   在 Cloudflare Dashboard 进入「Workers & Pages」> `subdeck` >「Settings」>「Domains & Routes」，添加你的自定义域名（例如 `sub.example.com`），或在 `wrangler.jsonc` 中增加 `routes` 配置。强烈建议绑定自定义域名，因为部分网络环境对默认 `*.workers.dev` 域名存在阻断或限速。
2. **`/ruleset/:id.json` 在线规则集转换**：
   - 在规则目录中，部分规则集仅提供 Clash/Mihomo 源（`yaml` 或 `text` 格式），而 Sing-box 客户端无法直接加载 Clash 规则文件。
   - 当模板目标为 `singbox` 且包含此类规则集时，SubDeck 会在编译出的 Sing-box 配置的 `route.rule_set` 中自动写入 `https://<你的对外域名>/ruleset/<id>.json`。
   - 请求到达 `/ruleset/:id.json`（Sing-box Rule-Set JSON）或 `/ruleset/:id.list`（Shadowrocket `.conf` 兼容规则列表）时，Worker 会拉取对应上游规则、在内存中实时转换并按扩展名隔离缓存（附带 `Cache-Control: public, max-age=3600`）。
   - 对外域名默认根据请求的 `X-Forwarded-Host` / `X-Forwarded-Proto` 或 `request.url` 的 `origin` 自动推导；如果前端经过 CDN/多级代理导致源域名不一致，可通过 Cloudflare Secret 或环境变量设置 `PUBLIC_BASE_URL`（例如 `https://sub.example.com`）来固定生成的外链前缀。

---

## 4. 反向代理（Nginx / Caddy HTTPS 配置）

当使用本地源码或 Docker 部署至云服务器时，强烈建议在前端前置 Nginx 或 Caddy 提供 HTTPS TLS 终端。

### 4.1 关键透传要求

1. **`Host` 与 `X-Forwarded-Host`**：SubDeck 依靠请求头确定自身公开域名，从而在 Sing-box 配置中生成正确的 `/ruleset/:id.json` 规则集地址以及控制台复制的订阅 URL。
2. **`X-Forwarded-Proto`**：决定后端是否将环境识别为 HTTPS，直接影响：
   - 登录态 Cookie 是否附带 `Secure` 属性；
   - 编译生成的 `/ruleset/:id.json` 外链协议是否为 `https://`。
3. **`User-Agent` 与 `Authorization`**：`/sub/:token` 默认根据客户端请求的 `User-Agent` 自动识别输出格式（如 `clash-verge`、`sing-box`、`Surge`、`Loon`、`Shadowrocket`、`Quantumult` 等）；`POST /api/mcp` 与 `/api/probes/ingest` 依赖 `Authorization: Bearer <token>` 请求头。反向代理切勿覆盖或剥离上述请求头。

> 如反代链路较复杂，除正确设置上述请求头外，也可以直接在 SubDeck 环境变量中配置 `PUBLIC_BASE_URL=https://sub.example.com`。

### 4.2 Nginx 配置示例

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name sub.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name sub.example.com;

    ssl_certificate     /etc/ssl/certs/sub.example.com.pem;
    ssl_certificate_key /etc/ssl/private/sub.example.com.key;

    # 允许上传较大的备份 JSON（含节点快照时可能超过默认 1MB）
    client_max_body_size 20m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;

        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header User-Agent $http_user_agent;

        # 避免订阅与规则同步请求被代理超时提前中断
        proxy_read_timeout 60s;
        proxy_send_timeout 60s;
    }
}
```

### 4.3 Caddy 配置示例

Caddy 会自动申请并续期 Let's Encrypt 证书，且默认透传 `Host`、`X-Forwarded-Proto` 与 `User-Agent`：

```caddyfile
sub.example.com {
    encode zstd gzip

    reverse_proxy 127.0.0.1:3000 {
        header_up X-Forwarded-Host {host}
        header_up X-Forwarded-Proto {scheme}
    }
}
```

---

## 5. 跨平台加密备份与迁移

SubDeck 支持在**本地源码 / Docker 实例**与 **Cloudflare Workers + D1 实例**之间双向无缝迁移，且**不要求两端使用相同的 `APP_SECRET`**。

### 5.1 为什么能跨密钥迁移

数据库中的敏感字段（订阅源 URL、上游代理地址、节点凭证、Profile Token、加密系统设置）均由所在实例的 `APP_SECRET` 加密保护。

当你使用「加密备份」导出 `.subdeck-backup.json`（格式 `subdeck-backup` v1）时：

1. 导出端使用当前实例的 `APP_SECRET` 解密各业务字段，重组为完整业务负载（支持可选是否包含历史/当前节点快照 `snapshots`）。
2. 如果填写了导出保护口令，系统会使用随机盐与 `PBKDF2-SHA256` 派生密钥，再通过 `AES-256-GCM` 对整份备份进行独立加密（不绑定原实例的 `APP_SECRET`）。
3. 在目标实例执行恢复时，服务端先使用你输入的备份口令解密校验，随后使用**目标实例自己的 `APP_SECRET`** 重新加密所有敏感字段并批量写入数据库（SQLite 或 D1），同时自动保留原有模板关系与 Profile 订阅 Token。

### 5.2 迁移操作步骤（以 Docker 迁移至 Cloudflare Workers 为例）

1. **在源实例导出备份**：
   - 登录本地 Docker 版 SubDeck 控制台，进入「系统设置与加密备份」。
   - 在「导出全库加密备份」区域设置一个高强度备份口令（建议同时勾选包含当前节点快照，以便目标端未同步前即可直接下发订阅）。
   - 点击导出，下载 `subdeck-backup-YYYY-MM-DD....subdeck-backup.json`。
2. **准备目标实例**：
   - 按第 3 节部署好 Cloudflare Workers + D1 实例并配置独立的 `APP_SECRET`。
   - 打开目标实例网页，创建管理员账号并登录（备份恢复不会覆盖目标实例的管理员登录账号）。
3. **校验并执行恢复**：
   - 进入目标实例的「系统设置与加密备份」页面。
   - 在「导入与全库恢复」区域选择或粘贴备份文件 JSON 内容，输入导出时设置的口令。
   - 先点击校验预览，核对统计数量（订阅源、快照、自建节点、模板、分发配置、系统设置）。
   - 确认无误后执行恢复。完成后目标端将立即拥有全部配置与原有 Profile Token，只需将域名 DNS 切换至目标实例，各代理客户端无需修改订阅链接即可继续无缝更新。

> **安全提示**：若未填写备份口令，导出的 JSON 备份中会以明文包含订阅源 URL 与节点凭据（`encrypted: false`）。请务必在生产迁移时设置强口令，并在迁移完成后妥善保管或销毁临时备份文件。

---

## 6. V3 全局 MCP Server 接入与运维

SubDeck V3 在 **Node.js / Docker** 与 **Cloudflare Workers + D1** 双运行时原生内置全局 MCP Server，允许 AI 代理按正交四层边界安全读写节点池、分流策略、规则流水线与多端输出终端。

### 6.1 端点与鉴权机制

| 端点                | 方法   | 鉴权                                | 说明                                                                                                                     |
| ------------------- | ------ | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `/api/mcp`          | `POST` | `Authorization: Bearer <mcp_token>` | Streamable HTTP JSON-RPC 2.0 MCP 端点，提供 **18 个工具**（7 读 + 11 写），支持 `initialize`、`tools/list`、`tools/call` |
| `/api/mcp/skill.md` | `GET`  | 登录态 Cookie 或 Bearer Token       | 动态生成当前实例的 Agent 操作规范（`SKILL.md`），可直接喂给 AI 客户端作为系统提示或技能文档                              |

> **安全默认关闭**：MCP 开关默认关闭；需先登录 Web 控制台进入「**MCP 接入**」页面生成独立 Bearer Token、开启 MCP 服务，并按需勾选三个独立的写域门禁：
> - `writeNodesAndPools`（订阅源同步 / 测活 / 全局清洗 / 虚拟节点池）
> - `writeStrategies`（分流方案 / 策略组 / 规则集与排除项 / 多端口绑定）
> - `writeOutputsAndSys`（多端输出终端 / 快照回滚）

### 6.2 写前轻量快照与脱敏保护

- **自动写前快照**：开启 `autoSnapshotOnWrite`（默认开启）后，任意成功的写工具调用前都会将当前配置写入 `mcp_snapshots` 表（自动滚动保留最近 **20** 份），返回 `snapshotId`，随时可通过 `subdeck_rollback_snapshot` 或 Web 控制台「MCP 接入」页单事务原子回滚。
- **零凭据暴露与不可回滚凭据**：MCP 脱敏导出强制掩码所有密钥/订阅 URL/Webhook；快照 payload **绝不保存**、回滚也**绝不覆盖**管理员密码、终端订阅 Token、MCP Bearer Token 或上游订阅明文链接。
- **双运行时差异**：Node.js / Docker 实例内置 Mihomo 内核，支持通过 `subdeck_sync_and_probe` 直接触发真机测活；Cloudflare Workers 实例同样支持全部读取、策略编辑、路由模拟、编译预览、节点池/终端管理与快照回滚，节点测活结果可通过 `/api/probes/ingest` 推送同步。

### 6.3 客户端接入示例（Cursor / Claude Desktop / Windsurf / Kettu）

在支持 Streamable HTTP 的 MCP 客户端中配置：

```json
{
  "mcpServers": {
    "subdeck": {
      "type": "streamable-http",
      "url": "https://sub.example.com/api/mcp",
      "headers": {
        "Authorization": "Bearer <在控制台 MCP 接入页生成的 Token>"
      }
    }
  }
}
```

> 局域网部署（如 iStoreOS / NAS）可将 `url` 替换为 `http://<你的局域网IP>:4577/api/mcp`。建议配合 `GET /api/mcp/skill.md` 将操作护栏导入 AI 助手，以确保先读后写、先模拟编译预览再交付。
