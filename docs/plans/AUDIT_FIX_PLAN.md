# SubDeck `feat/v2-upgrade` 深度代码审核与修复规范（Agent 执行清单）

> **审核基线**：分支 `feat/v2-upgrade`（提交 `c5df102efbfdaea24aba4f6c86f080eb1ce24693`，对比 `main` `afe9971`）
> **基线构建状态**：
> - `packages/shared` 与 `packages/engine` 零 `node:*` 引用泄漏 ✅
> - 全部 7 个子包 `pnpm -r typecheck` 通过 ✅
> - `server-cf`（esbuild browser）、`server-node`（esbuild node）、`web`（vite build）均构建成功 ✅
> - 现有 14 个测试文件 / 71 个单测通过 ✅
> **修复目标**：逐项解决以下 **4 个 P0 阻断级缺陷、5 个 P1 逻辑/准确度缺陷、4 个 P2 加固与测试覆盖缺口**，修复后必须补充对应单测并再次全量通过门禁，方可合并回 `main` 并部署至 iStoreOS。

---

## 一、🔴 P0 阻断级缺陷（必须全部修复）

### P0-1：禁用状态的自定义规则在「可视化 → YAML → 可视化」切换后静默丢失，并污染下一条规则的 `groupTitle`（附含逗号正则截断 Bug）

- **问题定位**：`packages/engine/src/rules/custom-rules-yaml.ts`
  - 序列化：L155–162（`const prefix = rule.enabled ? '- ' : '# - ';`）
  - 反序列化：L85–128（`parseSectionComment`）与 L215–265（`clashYamlToCustomRules`）
- **复现与根因**：
  1. 当用户在可视化界面将某条规则设为禁用（`enabled: false`），切到 YAML 模式时，L159 输出注释行 `# - "PROCESS-NAME,Weixin.exe,DIRECT"`。
  2. 切回可视化模式时，`yaml.parseDocument` 将该行挂在后续节点的 `commentBefore`（若位于文件末尾则挂在 `seqNode.comment` / `doc.comment`）中；`parseSectionComment` 没有识别 `# - "..."` 形态，不仅**彻底丢弃了这条禁用规则**，还把 `- "PROCESS-NAME,Weixin.exe,DIRECT"` 当作章节标题赋给了下一条规则的 `groupTitle`！
  3. L244 使用 `const parts = raw.split(',').map((p) => p.trim())` 解析规则字符串：当规则为 `DOMAIN-REGEX,^foo.{1,3}\.com$,DIRECT,no-resolve` 或 `PROCESS-PATH-REGEX` 且正则内含量词逗号 `{1,3}` 时，`parts[1]` 与 `parts[2]` 会被错误截断。
- **精确修复要求**：
  1. **提取独立单行规则字符串解析函数 `parseClashRuleEntry(raw: string)`**：
     - 先找**第 1 个逗号**切出 `typeCandidate`；
     - 再从**尾部**检查是否以 `,no-resolve`（忽略大小写）结尾并剥离；
     - 再从剩余字符串找**最后 1 个逗号**切出 `targetRaw`，中间剩余部分完整作为 `value`（从而完美保留正则内的 `{1,3}` 等逗号）。
  2. **完整支持禁用规则 `# - "..."` 往返还原**：
     - 在扫描 `doc.commentBefore`、`seqNode.commentBefore`、每个 `item.commentBefore` 以及**列表末尾** `seqNode.comment` / `doc.comment` 时，逐行检查注释内容：凡匹配 `/^\s*-\s*(.+)$/` 且内部能被 `parseClashRuleEntry` 合法解析为已知 `CustomRuleType` 的注释行，**必须按原相对位置还原为 `enabled: false` 的 `CustomRule`（继承当前活跃 `activeMeta`）**，严禁将其混入 `groupTitle`！
  3. **单测要求**：在 `packages/engine/test/v2-iteration1.test.ts` 新增往返测试：包含首部、中部、末尾 `enabled: false` 规则 + `# — 分组标题 —` + 含 `{1,3}` 逗号的 `DOMAIN-REGEX` 规则，验证 `customRulesToClashYaml` → `clashYamlToCustomRules` 100% 无损还原。

---

### P0-2：探测引擎缺少全局并发互斥锁、未绑定 SSE 取消信号，且 Windows 下异步 `kill` 后立即 `rmSync` 导致 `%TEMP%` 泄漏

- **问题定位**：
  - `apps/server-node/src/probes/managed-core.ts` L195–505（重点 L495–502）
  - `packages/api/src/routes/probes.ts` L132–210
  - `apps/server-node/src/index.ts` L143–168
- **复现与根因**：
  1. `probeCronRunning` 局部变量仅存在于 `apps/server-node/src/index.ts`，对 `POST /api/probes/run` 完全无效！用户在前端多次触发体检、多标签页同时点体检、或手动体检撞上 `Cron` 定时任务时，会并发拉起多个 `mihomo` 子进程，争抢上百个回环端口与软路由连接表。
  2. `probes.ts` 的 `streamSSE` 未监听 `stream.onAbort(...)` 向 `runProbe` 传递 `AbortSignal`；前端关闭页面或取消后后台仍在继续跑完所有批次。
  3. `managed-core.ts` L495–501 在 `finally` 中调用 `child.kill('SIGTERM')` 后**未等待进程真正退出**就同步调用 `rmSync(runDir, { recursive: true, force: true })`。在 Windows 上进程句柄释放是异步的，`rmSync` 必抛 `EBUSY` 被空 `catch` 吞掉，导致每次体检都在系统 `%TEMP%` 永久残留 `subdeck-probe-*` 文件夹。
- **精确修复要求**：
  1. **统一全局互斥锁 + `AbortSignal`**：
     - 在 `packages/api`（如 `probes/store.ts` 或 `probes.ts` 模块内，或挂在 `ProbeAdapter` 实例状态上）维护统一运行锁 `isProbeRunning`：若已有探测任务在运行，`POST /api/probes/run` 返回 `409 Conflict`（错误码 `PROBE_ALREADY_RUNNING`，提示“当前已有节点体检任务正在执行”），`runScheduledHealthProbe` 检测到锁占用时直接跳过本轮。
     - `ProbeRunExecutionInput` 增加可选 `signal?: AbortSignal`；`probes.ts` 在 `streamSSE` 中创建 `AbortController` 并绑定 `stream.onAbort(() => abortCtrl.abort())`；`managed-core.ts` 在批次循环与节点并发前检查 `input.signal?.aborted`，一旦中止立即停止后续批次并清理当前子进程。
  2. **可靠等待子进程退出后再删临时目录**：
     - 封装 `async function stopChildAndCleanup(child: ChildProcess | null, runDir: string)`：
       若 `child && child.exitCode === null`，先注册 `once('exit')` Promise 并调用 `child.kill()`（超时 2000ms 未退出则 `child.kill('SIGKILL')` 再等 500ms），待进程彻底退出后再执行 `await fs.promises.rm(runDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 })`。

---

### P0-3：链式中转（`RelayGroup`）落地节点的 `dialer-proxy` 探测支持实际是「死代码」

- **问题定位**：
  - `apps/server-node/src/probes/managed-core.ts` L237–267
  - `packages/api/src/routes/probes.ts` L142–168 & L239–260
- **复现与根因**：
  - `managed-core.ts` L238–241 试图读取 `(node.meta)['dialer-proxy']` 或 `node['dialer-proxy']`，但 `ProxyNodeSchema` 中根本不存在该字段，且 SubDeck 的中转拓扑定义在模板的 `TemplateIRv1.relayGroups`（`relayMembers` → `landingMembers`）中！`gatherNodesForCompile` 产出的裸节点永远没有 `'dialer-proxy'`，导致需要前置中转才能连通的海外自建/家宽落地节点在体检时全部从国内直连拨号超时、被误判为 `alive: false`。
- **精确修复要求**：
  1. 在 `ProbeRunExecutionInput.nodes` 的元素类型中显式增加可选字段 `dialerNode?: ProxyNode`（即 `{ node: ProxyNode; dedupKey: string; dialerNode?: ProxyNode }`），不再通过 `Record<string, unknown>` 强转偷读不存在的 `meta['dialer-proxy']`。
  2. 在 `packages/api/src/routes/probes.ts` 构造 `targetList` 时，编写辅助函数 `attachRelayDialersForProbing(deps, allGatheredNodes, targetList)`：
     - 查询 `templates` 表中自定义模板（及默认预设）里启用的 `relayGroups`；
     - 用 `@subdeck/engine` 的 `matchNodes`（或按 `GroupMemberRef` 解析 `node` / `group` / `dynamic`）找出命中 `landingMembers` 的落地节点集合，以及对应的 `relayMembers` 候选前置入口节点列表；
     - 为每个命中 `landingMembers` 的待测节点自动绑定一个可用的前置 `dialerNode`（优先选最近一次 `node_health` 中 `alive === true` 且延迟最低的前置节点；若尚无体检记录则取第一个前置候选节点；注意防止自引用环路 `dialerKey === targetKey`）。
  3. `managed-core.ts` 读取 `item.dialerNode`：将其序列化为临时 Mihomo 配置中的 `dialer_${i}` 出站，并在 `p_${i}` 出站对象上设置 `'dialer-proxy': 'dialer_' + i`。

---

### P0-4：`/api/probes/ingest` 管理员 Cookie 会话恒报 401，且外部 Bearer 直接裸露主加密密钥 `APP_SECRET`

- **问题定位**：
  - `packages/api/src/app.ts` L55–58
  - `packages/api/src/routes/probes.ts` L213–223
- **复现与根因**：
  1. `app.ts` 仅对 `/plugins`、`/health`、`/run` 挂载了 `requireAuth`，`/api/probes/ingest` 未走 `requireAuth`，导致 `probes.ts` L216 `Boolean(c.get('user'))` 永远是 `false`（从未调用 `readSessionUser(c, deps)`），已登录管理员调用必得 `401`。
  2. L217 `bearer !== deps.appSecret` 直接要求外部探测端明文持有并传输数据库主密钥 `APP_SECRET`（用于加密全部机场订阅 URL 与签发管理员 Cookie），且使用普通字符串 `!==` 非恒定时间比较。
- **精确修复要求**：
  1. 在 `packages/shared/src/crypto/`（利用 `session.ts` 已有的 `getSubtleCrypto`、`utf8ToBytes`、`base64UrlEncode`）新增派生与恒定时间校验函数：
     - `deriveProbeIngestToken(appSecret: string): Promise<string>`：用 Web Crypto `HMAC-SHA-256(key = appSecret, data = "subdeck:probe-ingest:v1")` 生成独立的 URL-safe Base64 专用上报令牌（泄露或轮换外部配置时绝不暴露原始 `APP_SECRET`）；同时支持可选环境变量 `deps.probeIngestToken`（`process.env.PROBE_INGEST_TOKEN`）显式指定；
     - 使用恒定时间字节异或比对（`constantTimeEqual(a, b)`）验证 Bearer Token。
  2. 在 `probes.ts` 的 `POST /ingest` 中：先检查 `const sessionUser = c.get('user') ?? (await readSessionUser(c, deps));`，若管理员已登录直接放行；否则校验 `Authorization: Bearer <token>` 是否匹配专用 `probeIngestToken` / 派生令牌。
  3. 在 `GET /api/probes/plugins`（管理员已鉴权接口）响应或系统设置页中可附带返回该专用 `ingestToken` 供用户复制给外部上报端使用（绝不返回 `appSecret`）。

---

## 二、🟠 P1 高优逻辑与准确度缺陷（必须一并修复）

### P1-1：重命名引擎在出口偏移时拼出 `🇭🇰 花云·美国 01`（国旗与文字错配 + 体检后改名掉选）且硬编码了 8 个插件 ID

- **问题定位**：`packages/engine/src/pipeline/run-pipeline.ts` L118–158
- **根因**：
  - L126 `matchedEmoji` 从节点原名提取出 `🇭🇰`，L149 `regionCode` 却传入了 `health?.exitRegion ?? detectedRegion`（当香港节点出口飘到美国时为 `'US'`），导致拼出 **`🇭🇰 花云·美国 01`**，且与 L120 按 `detectedRegion` 计算的 `slotIndex` 冲突，体检前后节点名发生跳变，违反第 4.3 节「名称稳定性契约」。
  - L139 `for (const id of ['openai', 'claude', 'gemini', 'netflix', 'disney', 'youtube', 'tiktok', 'bilibili_hmt'])` 硬编码了 8 个 ID，导致 `copilot`（`CP`）、`bahamut`（`Baha`）、`abema`、`dmm`、`x_twitter`（`X`）、`tmdb`（`Scrape`）以及未来新增插件的徽章永远进不了节点名！
- **精确修复要求**：
  1. `buildCleanBadgeName` 的 `regionCode` 固定传入稳定的标称 `detectedRegion`（若原名无地区码再回退 `health?.exitRegion`），确保国旗、地区中文名与 `slotIndex` 三者严格一致且体检前后不跳变（真实出口偏移已经由 `unlockBadges` 中的 `HK→US` 清晰表达！当标称 `detectedRegion` 与 `health.exitRegion` 不同时，也可补充 `detectedRegion→exitRegion` 漂移提示徽章）。
  2. 去掉 L139 的硬编码数组：定义一个优先排序权重表（如 `['openai', 'claude', 'gemini', 'copilot', 'netflix', 'disney', 'youtube', 'bilibili_hmt', 'bahamut', 'abema', 'dmm', 'tiktok', 'x_twitter', 'tmdb']` 排前面，**其余未知新插件按 `Object.keys(health.checks)` 顺序紧随其后**），过滤掉内部诊断类 ID（`cf_trace`、`cn_redirect`），收集所有 `chk?.ok && chk.badge` 的徽章！

---

### P1-2：平台解锁插件存在 `502/500/400` 假阳性误判、过时的送中判定，以及 ISP 轮询缺少第 4 源与请求超时

- **问题定位**：`packages/api/src/services/probes/plugins.ts` L100–495
- **精确修复要求**：
  1. **消除网关错误假阳性**：
     - `openai`（L132）：无 Key 请求 `https://api.openai.com/v1/models` 正常未被区域封锁时返回 `401`（或 `200`），**严禁用 `status !== 403 && status !== 451`**（否则代理返回 `502 Bad Gateway` / `500` / `504` 全被误判为 `GPT` 解锁！），改为 `(apiRes.value.status === 200 || apiRes.value.status === 401)`。
     - `copilot`（L188）：改为 `res.status === 200`（并校验响应体或状态正常，排除 `400`/`401`/`403`/`5xx`）。
     - `tiktok`（L266）：改为请求 `https://www.tiktok.com/cdn-cgi/trace` 或访问主页检查 `res.status === 200` 且响应不含封禁地区/错误页（严禁把 `502`/`404` 判为 `ok: true`）。
     - `bahamut`（L309）：对照 `RegionRestrictionCheck`，请求 `https://ani.gamer.com.tw/ajax/getdeviceid.php` 不仅要 `res.ok`，还需校验返回的 JSON 中包含有效的 `deviceid` 字段（非台湾 IP 会返回空或错误提示）。
  2. **升级 `cn_redirect` 防送中检测（L100–118）**：
     - 除检查 `Location` 重定向到 `google.cn` 外，还应检查是否被重定向至 Google `/sorry/` 验证码页，或结合请求 `https://www.youtube.com/premium` / `https://www.google.com/ncr` 响应内容中是否出现 `"countryCode":"CN"` / `"GL":"CN"`。
  3. **补齐 `lookupIpPurityWithCache` 第 4 源 `ipdata.co` 与单源超时（L379–495）**：
     - 为每个免费 IP 画像 API 请求全部加上 `AbortSignal.timeout(4500)`，防止单源挂死拖慢整批体检；
     - 补齐第 4 个故障转移源（或免 Key 兜底源如 `ipwho.is` / 配置了 Key 的 `ipdata.co`），确保前 3 个源限流时仍有兜底。

---

### P1-3：未体检的新节点（`health === null`）在严格质量匹配下被误放行

- **问题定位**：`packages/engine/src/graph/matcher.ts` L124–152
- **根因**：`if (relaxLevel < 3 && health)` 意味着当 `healthMap` 已有数据（例如老节点已体检），但刚同步进来的几个新节点还没体检（`health` 为 `null`）时，在 `relaxLevel = 0`（最严格档：要求 `onlyAlive` 或 `requireChecks: ['openai']`）会直接跳过 `if` 返回 `true`，把未知好坏的新节点直接塞进严选 `AI` 组！
- **精确修复要求**：
  - 当 `relaxLevel < 3 && hasQualityCriteria(matcher)` 时：若 `!health`，直接 `return false;`！
  - 这样在 `relaxLevel` `0 → 1 → 2` 期间，严格优先使用已验证合格的节点；如果所有节点都还没测过（或合格节点不足 `minSurvivingNodes`），`matchNodesWithHealth` 的循环会自动步进到 `step === 3`（此时 `relaxLevel === 3` 忽略体检表放行基础匹配节点，并记录软降级诊断），逻辑完全自洽！

---

### P1-4：补齐 Cloudflare Workers + D1 的增量 SQL 迁移文件

- **问题定位**：`wrangler.jsonc` L18（`"migrations_dir": "packages/db/drizzle"`）与 `packages/db/drizzle/` 目录
- **根因**：目前仅修改了 `packages/db/src/migrations.ts` 中的内联 `INITIAL_SCHEMA_SQL`，未在 `packages/db/drizzle/` 下创建增量 SQL 文件，导致 Cloudflare D1 执行 `wrangler d1 migrations apply` 时缺少 `node_health` 与 `ip_cache` 表。
- **精确修复要求**：
  - 新增 `packages/db/drizzle/0001_v2_node_health.sql`，写入 `CREATE TABLE IF NOT EXISTS node_health ...`、`CREATE INDEX IF NOT EXISTS idx_node_health_checked_at ...`、`CREATE TABLE IF NOT EXISTS ip_cache ...`、`CREATE INDEX IF NOT EXISTS idx_ip_cache_expires ...`（与 `migrations.ts` 字段和索引严格一致）。

---

### P1-5：前端内置预设「写时自动克隆（Fork-on-Edit）」因控件 `disabled={readOnly}` 死锁而无法触发

- **问题定位**：
  - `apps/web/src/features/templates/TemplatesPage.tsx` L110–145
  - `apps/web/src/features/templates/routing/useUndoableTemplate.ts` L36–46
  - `NodePipelineTab.tsx`、`StrategyRoutingTab.tsx`、`CustomRulesDualEditor.tsx`、`DnsTab.tsx`、`OverridesTab.tsx`
- **根因**：子组件全部传了 `readOnly={isReadOnly}`，内部 `<Switch disabled={readOnly}>`、`<Input disabled={readOnly}>` 以及事件回调首行 `if (readOnly) return;` 直接拦截了所有点击，导致 `useUndoableTemplate` 里的 `onAttemptEditReadOnly` 永远不会被调用；且就算弹窗克隆，用户刚点的那次修改 `nextIr` 也被丢弃了。
- **精确修复要求**：
  1. 在 `useUndoableTemplate` 中：将 `onAttemptEditReadOnly?: (attemptedIr: TemplateIRv1) => void` 改为接收用户刚尝试修改出的 `next: TemplateIRv1`！
  2. 在 `TemplatesPage.tsx` 中：
     - 用 `pendingForkIr` state 暂存 `attemptedIr`；
     - 向 `NodePipelineTab`、`StrategyRoutingTab`、`DnsTab`、`OverridesTab` 传入 `readOnly={false}`（保留顶部的琥珀色“当前正在浏览内置预设”提示横幅！），让用户在内置模板上点任何开关、拖任何规则都能**立即触发弹窗：“内置预设不可直接覆盖，是否立即克隆为新模板并应用刚才的修改？”**；
     - 用户点确认后，调用 `api.createTemplate({ name: `${currentMeta.name} (自定义)`, description: currentMeta.description, ir: pendingForkIr })`（一步直接创建带最新修改的新模板并切换选中！无需先 clone 再调第二次 update！）。

---

## 三、🟡 P2 架构加固、测试补齐与前端瘦身（建议同步完成）

### P2-1：补齐 Iteration 2 的 DB 与 API 自动化集成测试

- 在 `packages/db/test/db.test.ts` 或新增 `packages/api/test/v2-probes-and-sim.test.ts` 中覆盖以下用例：
  1. `node_health` 与 `ip_cache` 的 `upsertNodeHealthBatch` 批量幂等更新、防脏写阈值（≥10 节点且存活率 <10% 时跳过覆盖既有健康记录）；
  2. `POST /api/probes/ingest`：验证未登录无 Token 返回 `401`、管理员 Cookie 登录态返回 `200`、使用 `deriveProbeIngestToken` 派生 Token 返回 `200`、错误 Bearer 返回 `401`；
  3. `POST /api/templates/simulate-route`：验证自定义进程规则跨平台过滤（`desktop` vs `router` vs `mobile`）、`7890` 与 `17890`（`sub-rules`）约定自动路由以及内联/缓存规则集命中返回。

### P2-2：`simulate-route` 远程规则集拉取 SSRF 拦截与内存缓存容量上限

- **定位**：`packages/api/src/routes/templates.ts` L37–95（`fetchRuleSetTexts`）
- **修复**：
  1. 拉取前校验 `url`：仅允许 `https:`（或显式允许的公网 `http:`），解析 `hostname` 严禁为 `localhost`、`127.0.0.1`、`0.0.0.0`、`::1`、`.local` 或用 `ipaddr.js` 判定为非 `unicast` 的私有/链路本地 IP（如 `10.x`、`172.16-31.x`、`192.168.x`、`169.254.169.254`），防止通过构造恶意 `ir.ruleSets` 探测宿主机内网；
  2. 为 `RULESET_TEXT_CACHE` 增加最大容量上限（例如 `MAX_CACHE_ENTRIES = 120`，超出时先清理过期项或淘汰最早插入的 Map 首项 `RULESET_TEXT_CACHE.keys().next().value`）。

### P2-3：多值气泡 `CustomRule` 展开后逐值判定默认平台

- **定位**：`packages/engine/src/rules/custom-rules.ts` L64–74、`packages/engine/src/compilers/mihomo.ts`、`singbox.ts`、`route-simulator.ts`
- **修复**：当一条多值 `CustomRule` 未显式手改锁死 `rule.platforms` 时，在展开 `values[]` 编译时支持按每个具体 `val` 调用 `inferDefaultPlatforms(rule.type, val)` 判断是否适用于目标平台（例如同一张直连进程卡里同时填了 `Weixin.exe` 和 `com.tencent.mm` 时，桌面端输出 `Weixin.exe`，手机端输出 `com.tencent.mm`，互不污染）。

### P2-4：`StrategyRoutingTab.tsx`（1,900 行）拆分与 `App.tsx` 页面级懒加载

- **定位**：`apps/web/src/features/templates/StrategyRoutingTab.tsx`、`apps/web/src/App.tsx`
- **修复**：
  1. 将 `StrategyRoutingTab.tsx` 中的「多端口绑定配置区（PortBindingsSection）」与「策略组列表编辑区（ProxyGroupListSection）」抽离到 `apps/web/src/features/templates/routing/` 独立子文件中，把主文件行数压回清爽可维护的规模；
  2. 在 `apps/web/src/App.tsx` 中使用 `React.lazy` + `<Suspense>` 按需加载 `SourcesPage`、`TemplatesPage`、`ProfilesPage`、`SettingsPage`、`PreviewPage`，将 `vite build` 首屏主 JS chunk 从 `1.19 MB` 降至 `500 KB` 以下，消除构建大包告警。

---

## 四、最终验收门禁命令（全部修复完成后必须执行）

```bash
pnpm -r typecheck
pnpm -r test
pnpm -r build
```

要求以上三条命令全部 `exit code 0`，且 `vite build` 不再出现单 chunk 超过 `1 MB` 的臃肿包警告，`git status` 无多余临时垃圾文件。
