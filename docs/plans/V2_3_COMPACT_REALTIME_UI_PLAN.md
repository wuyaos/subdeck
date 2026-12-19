# SubDeck V2.3 高密度控制台与全链路实时反馈升级计划（面向 Coding Agent 高执行度优化版）

**基线分支 / Commit**：`main` @ `8168ce622eee2d77a264a6525c86c54716cab239`
**优化目标**：针对大模型 Coding Agent 在跨 15+ 文件重构中极易出现的**上下文衰减（Context Rot）、样式盲改翻车、React 定时器竞态、单文件 320 行超标以及组件重挂载失焦**五大执行短板，将原 3 阶段宽泛方案重构为 **4 个微创原子阶段（Atomic Stages）+ 确定性代码契约（Deterministic Contracts）**。每个 Stage 控制在 **3～8 个核心文件**，独立验收、独立 Commit，支持在每个 Stage 之间执行 `/clear` 清空上下文以保持模型最高注意力。

## 一、模型执行护栏与防翻车铁律（Agent Guardrails）

1. **严禁跨 Stage 混改（Zero Cross-Stage Drift）**：
   - 严格按 **Stage 1 → Stage 2 → Stage 3 → Stage 4** 顺序执行。
   - 每完成一个 Stage，必须先跑快速行数/边界自检，再跑四大总门禁并创建独立 Commit；未绿灯前严禁进入下一 Stage。
2. **单文件物理行数硬预算（由 `packages/engine/src/__tests__/architecture.test.ts` 强校验）**：
   - `apps/web/src/**/*.tsx` ≤ **`320` 行**（所有新建/修改组件目标控制在 `260` 行以内）
   - `apps/web/src/**/*.ts` ≤ **`280` 行**
   - `packages/api/src/routes/**` ≤ **`200` 行**
   - `packages/shared/src/presets/**` ≤ **`400` 行**
   - `packages/*/src/**/*.ts` ≤ **`350` 行**
   - `apps/server-{node,cf}/src/**/*.ts` ≤ **`300` 行**
   - **1.5 秒快速自检命令**（每次改完文件第一时间运行）：
     `pnpm --filter @subdeck/engine exec vitest run src/__tests__/architecture.test.ts`
3. **双运行时与领域不变量**：
   - `packages/shared` 与 `packages/engine` 严禁引入 `node:*`、`better-sqlite3`、`@subdeck/db`、`@subdeck/engine-adapters`。
   - `apps/web` 与 `apps/server-cf` 严禁引入 `@subdeck/engine-adapters` 或 `better-sqlite3`。
   - 严禁将波动数值（`ms`、`MB/s`、欺诈分数字面量）写入节点名称字符串；`isManual: true` 自建节点默认保持原名；保持 `7890` / `17890`（含 `17890-AI` 对 `custom_direct` 的子规则镜像）/ `27890` 多端口分流及 `yaml.parseDocument` 对 `+rules` 注释的无损保留。
4. **先读后改原则（Read-Before-Edit）**：
   - 修改任何已有文件前必须先完整读取该文件与 `apps/web/src/lib/query-keys.ts`，严禁凭猜测拼写缓存 Key 或误删既有快捷键（`Ctrl+S` / `Ctrl+Z`）与弹窗逻辑。

## 二、4 阶段微创执行路线图（爆炸半径隔离）

| 阶段        | 核心任务                                             |   触碰源码文件数    | 上下文与风险隔离策略                                         |
| :---------- | :--------------------------------------------------- | :-----------------: | :----------------------------------------------------------- |
| **Stage 1** | **纯数据流与状态同步 4 个真 Bug 修复**               | 6 个源码 + 2 个单测 | **零布局重构**，仅修 API 参数、SSE 增量缓存合并与防抖重算    |
| **Stage 2** | **全局紧凑控制台密度 + 订阅源直跳体检**              | 8 个源码 + 1 个单测 | 给出**精确 Tailwind 类名映射表**，完全不碰 `TemplatesPage`   |
| **Stage 3** | **节点清洗沙盒默认真实源 + 全量可检索对照**          | 3 个源码 + 1 个单测 | 100% 封闭在 `features/templates/pipeline-sandbox/` 目录内    |
| **Stage 4** | **`TemplatesPage` 单行吸顶工作台 + 全 Tab 实时检视** |      6 个源码       | 复用既有 `TemplateSidebarList` 进抽屉，固定 JSX 树防输入失焦 |

## 三、Stage 1：纯数据流与状态同步 4 个真 Bug 修复（零布局改动）

### 1.1 Bug 1（P0）：实时预览与导出 JS 在默认“全部启用源”时传了 `sourceIds: []`

- **根因**：后端 `packages/api/src/services/compile.ts` 的 `gatherNodesForCompile` 仅在 `options.sourceIds.length > 0` 时读取机场订阅快照。前端 `ClientVisualGraph.tsx` 在默认 `sourceFilter === 'all'` 时传了 `sourceIds: []`，`useTemplateEditorActions.ts` 的 `exportJsMutation` 传了 `sourceIds: []` 与 `includeAllManualNodes: false`。
- **确定性实现契约**：
  1. **新建** `apps/web/src/features/templates/lib/resolve-preview-sources.ts`（预算 ≤ 40 行）：`sourceFilter === 'all'` 时返回全部 `s.enabled` 的 `s.id` 数组，否则返回 `[sourceFilter]`。
  2. **修改** `apps/web/src/features/templates/visual-graph/ClientVisualGraph.tsx`：`queryKey` 加入 `effectiveSourceIds`；`enabled` 改为 `Boolean(templateId) && sourcesQuery.isSuccess`；`api.previewTemplate` 传入 `sourceIds: effectiveSourceIds, includeAllManualNodes: true`。
  3. **修改** `apps/web/src/features/templates/hooks/useTemplateEditorActions.ts`（`exportJsMutation`）：读取缓存或 `await api.listSources()`，传入 `sourceIds: resolveEffectiveSourceIds(sources, 'all')` 与 `includeAllManualNodes: true`。

### 1.2 Bug 2（P1）：SSE 体检流丢弃 `ev.result` 导致表格静止 + 单源体检分母失真

- **确定性实现契约（严防定时器竞态、Pass 1 存活徽章闪白与离线徽章残留）**：
  1. **新建** `apps/web/src/features/probes/lib/merge-probe-stream.ts`（预算 ≤ 165 行）：
     - **`liveness` 帧**：`result.alive === false` 时置 `alive: false, latencyMs: null, checks: result.checks, checkedAt: result.checkedAt`（对齐后端 `health.repo.ts` 清空失效解锁徽章）；`result.alive === true` 且旧 `node.health` 存在时仅刷新 `alive: true, latencyMs, checkedAt`，100% 保留旧 `checks`、`ispType`、`isNativeIp`、`fraudScore`、`exitIp`、`speedKbps`、`uptimeScore`。
     - **`progress` 帧**：替换完整 `result`，若 `result.speedKbps === null` 则保留历史有效 `speedKbps`。
     - 基于更新后的 `nodes` 按 `sourceId` 实时重算 `scorecards`。
  2. **修改** `apps/web/src/features/probes/hooks/useProbeStream.ts`（预算 ≤ 210 行）：120ms 批量 `qc.setQueryData`；在 `finally` 中**先同步执行 `flushPatches()`**，随后再执行 `qc.invalidateQueries({ queryKey: queryKeys.probes.health() })`。
  3. **修改** `apps/web/src/features/probes/components/NodeQualityExplorer.tsx`：`onProbeSource` 传入单源 `totalNodes`。

### 1.3 Bug 3（P1）：`InlineRouteSimulator` 修改规则/端口后残留过期结果

- **修改** `apps/web/src/features/templates/routing/InlineRouteSimulator.tsx`（预算 ≤ 180 行）：引入 `reqSeqRef` 单调序号与 `hasSimulatedRef`，监听 `[ir, portId, platform]` 以 250ms 防抖自动重新请求 `api.simulateRoute`。

### 1.4 Bug 4（P2）：`TemplateEditorTabs` 显式透传 `isReadOnly` 提示

- **修改** `TemplateEditorTabs.tsx` 与 `TemplatesPage.tsx`：显式展示内置只读预设提示与 `[立即克隆]` 按钮。

## 四、Stage 2：全局紧凑控制台密度 + 订阅源直跳体检闭环

1. **UI 原语与布局紧凑化**：
   - `ButtonCard.tsx` / `FormControls.tsx` 收敛至 `h-6` / `h-7` / `h-8` 与 `12px` 字号、`rounded-lg` / `rounded-xl`。
   - `AppShell.tsx` + `AppSidebar.tsx` 支持 `lg:w-48` / `lg:w-14` 折叠记忆，主容器扩至 `max-w-[1720px] p-3 sm:p-4 lg:px-5 lg:py-4`。
   - `NodeQualityVirtualTable.tsx` 行高压至 `38px`，5 大页面顶栏收敛为紧凑单行工具条。
2. **订阅源直跳体检闭环**：
   - `SourceHealthSummaryStrip.tsx` + `SourceCardList.tsx` 内联展示体检摘要，点击“节点与体检”跳入按 `sourceId` 预过滤的 `NodeQualityExplorer`（已禁用源禁用体检直跳；点击顶部全局“质量体检”Tab 重置 `focusSourceId` 回到 `ALL`）。

## 五、Stage 3：节点清洗沙盒默认真实源 + 全量可检索对照

1. `use-pipeline-sandbox.ts`：存在启用订阅源节点或启用自建节点时首次自动切入 `'real'` 模式（`userToggledModeRef` 保护用户手选）。
2. `sandbox-view.ts` + `sandbox-panel.tsx`：移除 8 条截断，提供全量可搜索、`[仅看已改名]`、`[仅看含徽章]` 过滤与 `体检徽章注入 N` 统计。

## 六、Stage 4：`TemplatesPage` 单行吸顶工作台 + 全 Tab 常驻实时检视器

1. **单行吸顶工作台 + 按需模板库**：`TemplateWorkbenchBar.tsx` + `WorkbenchActionsGroup.tsx` + `TemplateMetaPopover.tsx` + `TemplateLibraryDrawer.tsx`（复用 `TemplateSidebarList`）。
2. **跨全 Tab 实时检视器**：`TemplateEditorTabs.tsx` 固定 Grid JSX 树防输入失焦（并在 `inspectorOpen` 开启时将 `NodePipelineTab` 内部沙盒双栏断点上调至 `2xl:grid-cols-12` 防止 1366px–1535px 屏幕三栏挤压）；`YAML IR` Tab 在切换模板、撤销/重做及外部改 IR 时双向同步 `irYamlDraft`。
3. **实时编译源码面板**：`LiveCompiledCodePane.tsx` 支持编译产物实时渲染、关键字搜索、`Enter/Shift+Enter` 与 `↑/↓` 自动 `scrollIntoView` 视口定位及一键复制。
