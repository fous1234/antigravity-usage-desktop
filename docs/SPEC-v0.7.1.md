# SPEC-v0.7.1：Qoder 全模型调用统计、官方 Credits 积分解析与未上报透明展示

> **版本定位**：`v0.7.1`
> **开发分支**：`fix/qoder-all-models-and-credits`（基于 `main` 创建，PR Squash 合并后打标签 `v0.7.1` 自动发布）
> **修复目标**：彻底解决 `v0.7.0` 中 Qoder 仅统计带非零 Token 的自定义模型（如 `gpt-6.1-sol`）、漏掉官方内置模型（`auto`、`dfmodel`）与新版 UUID 模型（9–12 月大量历史会话）的问题。

---

## Problem Statement

在 `v0.7.0` 实机预览中，用户发现 Qoder 总览仅统计了 2 天（11/13–11/14）和 1 个自定义模型（`gpt-6.1-sol`），而 9–12 月的大量 Qoder 对话完全缺失。经对本机 `~/.qoder/projects/**/*.jsonl` 全量排查，根因在于 Qoder 本地日志存在 3 类不同的模型记录模式：
1. **自定义外部模型（BYOK）**：写入完整 `input_tokens` / `cache_read_input_tokens` / `output_tokens`；
2. **官方内置模型（`auto`、`dfmodel`）**：将 `input_tokens` / `output_tokens` 全部写为 `0`，改由 `usage.credits`（官方积分）记录消耗；
3. **新版官方 UUID 模型（如 `b76176d4-...`、`95b367bc-...`）**：流式分片写入多条 `assistant` 记录，均不含 `usage` 与 `credits`，但每条独立请求拥有唯一的 `message.id`（如 `chatcmpl-*`）或 `requestTokenAnchor.requestId`。

`v0.7.0` 解析器丢弃了“无 `usage` 或 Token 全为 0”的记录，导致后两类模型和对应日期的全部会话从统计中消失。

---

## Solution

在不伪造 Token、不触碰账号凭据或官方接口的前提下，升级 Qoder 解析引擎与前端展示：

1. **纳入全部模型与全部日期**：解析所有 `type == "assistant"` 的有效请求（跳过 `<synthetic>` 占位消息），按 `usage.request_id` → `requestTokenAnchor.requestId` → `message.id` → 行号 优先级去重，将同一请求的多条流式分片合并为 1 次独立调用，保留全部 9–12 月会话、项目、调用次数与日志大小。
2. **新增官方 Credits（积分）统计维度**：在 `qoder_usage_events` 与响应模型中增加 `credits`（浮点数）及 `has_token_usage`（布尔标记），完整汇总 `auto` / `dfmodel` 等官方模型的积分消耗。
3. **透明展示未上报 Token 的模型与趋势切换**：
   - Qoder 总览 KPI 新增「官方积分 (Credits)」卡片/副指标，并允许趋势图在「按 Token」与「按调用次数」之间一键切换（让无 Token 上报的日期同样清晰可见）；
   - 项目与模型分布页、会话明细页对 `total_tokens == 0 && !has_token_usage` 的条目明确显示 `未上报`（hover 提示原因），支持按「调用次数 / Token / Credits / 费用」排序，默认优先按有数据的维度呈现完整列表。

---

## User Stories

1. 作为 Qoder 用户，我希望在 Qoder 总览中看到全部历史日期（包括 9–12 月所有使用官方内置模型与新版 UUID 模型的对话）的真实调用次数、会话数与活跃天数，而不仅仅局限于自定义 GPT 模型。
2. 作为 Qoder 用户，我希望在总览、项目与模型、会话明细中看到官方模型（如 `auto`、`dfmodel`）的精确 `Credits` 积分消耗统计，以便了解官方订阅积分去向。
3. 作为 Qoder 用户，我希望在 Qoder 总览趋势图中能够一键切换「Token 趋势」与「调用次数趋势」，以便即使某段时期使用官方未上报 Token 的模型，也能在时间轴上完整看到每日活跃度。
4. 作为 Qoder 用户，我希望在「项目与模型」视图中看到全部项目和全部模型（含自定义模型、官方路由模型与 UUID 模型），并能按调用次数、Token 或 Credits 排序；对于 Qoder 本地未上报 Token 的模型，Token 列清晰标注 `未上报` 而非误导性地显示 `0` 或整行消失。
5. 作为 Qoder 用户，我希望在「会话明细」中能看到全部 42+ 个本地日志对应的所有自然日会话与子智能体，点击进入逐次调用时间线时能看到每次请求的模型、Token（若上报）、Credits（若上报）与上下文占比，全程仍保持严格零对话文本。
6. 作为升级用户，我希望从 `v0.7.0` 升级到 `v0.7.1` 时，系统自动触发一次平滑表结构兼容升级与缓存重扫，无需手动清空数据库即可立刻看到完整历史数据。

---

## Implementation Decisions

### 1. 解析与去重升级（`qoder_service`）
- **放宽事件纳入条件**：
  - 凡 `type == "assistant"` 的行，只要其 `message.model`（或顶层 `model`）不是 `<synthetic>`，即纳入解析，不再要求必须存在 `message.usage` 或非零 Token。
- **多片流式请求合并去重**：
  - 实测发现 UUID 模型单次 LLM 响应会拆成多条 `assistant` JSONL 行（共享同一 `message.id` 如 `chatcmpl-...` 和 `requestTokenAnchor.requestId`）。
  - 去重键按优先级确定：`usage.request_id` → `top.requestTokenAnchor.requestId` → `message.id` → `line-{idx}`。
  - 当同一 `event_key` 出现多条记录时，合并保留带非零 Token / 非零 Credits / 最新 `timestamp` 的有效快照，确保一次真实 LLM 请求只计为 `1` 次调用。
- **新增字段提取**：
  - `credits`: 读取 `usage.credits`（缺失时为 `0.0`）；
  - `has_token_usage`: 当 `raw_input > 0 || output_tokens > 0 || cache_read > 0` 时为 `true`，否则为 `false`。
- **模型名可读性优化**：
  - `qoder-custom-<uuid>/<name>` → `<name> (自定义)`；
  - 纯 UUID 模型（36 位标准 UUID）→ 展示为 `Qoder 官方模型 (<前8位>)`，保留完整 UUID 在 `subtitle` 供悬停查看与单价匹配。

### 2. SQLite 隔离表向后兼容升级
- 在 `qoder_usage_events` 中新增 `credits REAL NOT NULL DEFAULT 0` 与 `has_token_usage INTEGER NOT NULL DEFAULT 0` 两列。
- 初始化时检查表结构（`PRAGMA table_info(qoder_usage_events)`）：若缺少 `credits` 列（旧版 `v0.7.0` 升级场景），自动执行 `ALTER TABLE` 补齐两列并清空 `qoder_scanned_files` 触发一次增量全量重扫，确保用户升级即见完整历史数据，零手工干预，且绝不触碰 Antigravity 表。

### 3. 接口契约增量
- `QoderOverviewResponse`、`QoderBreakdownItem`、`QoderSessionRow`、`QoderSubagentSummary`、`QoderSessionCallEvent`、`QoderSessionDetailResponse` 均增量补充 `credits: f64` 与 `has_token_usage: bool`（或 `token_reported_calls: u64`）；
- `TrendPoint` 已有 `calls: u64`，无需改动即可支撑总览趋势图的「按 Token / 按调用次数」切换；
- `QoderOverviewResponse.top_projects` / `top_models` 与 `QoderBreakdownResponse` 在 Token 相同时（均为 0）按 `credits` 降序、再按 `calls` 降序排列，确保所有活跃项目与模型都有合理排序。

### 4. 前端展示更新
- **Qoder 总览看板**：
  - KPI 区保留总 Token、缓存命中率、输出/活跃天数，同时清晰展示 **官方积分（Credits）** 与总调用次数（区分已上报 Token 调用数与总调用数）；
  - 趋势图右上角增加 `[Token | 调用次数]` 分段切换（若当前区间内有大量未上报 Token 的调用，用户一键即可看清全周期每日调用活跃度）；
  - Top 项目 / Top 模型卡片对 `totalTokens == 0` 的条目自动按 Credits 或 Calls 展示进度条与数值，不再出现空条。
- **项目与模型双视图**：
  - 环形图与明细表支持按「调用次数 / Token / Credits / 费用」切换与排序；
  - 对 `!hasTokenUsage` 的行，Token 列显示 `未上报`（带 tooltip 说明 Qoder 本地日志未记录该模型 Token）。
- **会话明细**：
  - 展示全部日期的全部会话；每张会话卡片同步显示 Credits 徽标（当 `credits > 0` 时）或 `未上报 Token` 轻标签；逐次调用时间线同步展示每次请求的 `credits` 字段。

---

## Testing Decisions

### 测试接缝
沿用 [qoder_integration.rs](file:///D:/develop/program/antigravity-usage-desktop/src-tauri/tests/qoder_integration.rs) 在后端服务层做端到端集成测试：
1. **三类模型混合测试**：在同一测试目录构造 ① 带 Token 的 `qoder-custom-.../gpt-6.1-sol`、② `input_tokens=0` 但 `credits=0.75` 的 `auto`、③ 同一 `chatcmpl-1` 拆为 3 条流式分片且无 `usage` 的 UUID 模型、④ `<synthetic>` 占位消息；
   - 断言总调用数为 `3`（UUID 的 3 个分片合并为 1 次，`<synthetic>` 被忽略）；
   - 断言总 `credits` 精确等于 `0.75`；
   - 断言 3 个模型均出现在 `breakdown.models` 中，且 UUID 模型 `has_token_usage == false`、展示名含前 8 位短码；
2. **旧表自动迁移测试**：先按 `v0.7.0` 建表（不含 `credits` 列），再用新版 `QoderService` 同步，断言自动补齐列并重扫成功，且不污染 Antigravity 表；
3. **前端构建与全量回归**：`pnpm build` 0 errors，`cargo test --tests` 全部通过。

---

## Out of Scope

- 不调用任何 Qoder 云端 API 或破解/读取 `.auth` 凭据来反查官方隐藏的 Token 明细。
- 不基于字符长度估算或伪造 UUID 模型的 Token 数量（保持 100% 真实数据原则）。
- 不改动 Antigravity 现有 5 个视图与后端逻辑。

---

## Further Notes

- 版本号同步更新至 `0.7.1`（`package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`src/App.tsx`）。
- 完成后直接在当前本地开发预览中验证真实 `~/.qoder/projects` 数据效果，再通过 `/pr` 合并发布 `v0.7.1`。
