# SPEC-v0.7.1：Qoder 全模型分层 Token 估算、Credits 积分与模式/渠道标注

> **版本定位**：`v0.7.1`（在当前 `fix/qoder-all-models-and-credits` 分支上一次性完整交付）
> **核心目标**：解决 Qoder 本地日志中仅自定义模型有真实 Token、而官方路由（`auto` / `dfmodel`）与 UUID 模型（阿里云 TokenPlan / 免费模型）未写 Token 导致数据不完整的问题——实现「有真实值用真实值、无真实值走分层本地估算」，并支持为模型标注渠道模式与可读名称。

---

## Problem Statement

本机 `~/.qoder/projects/**/*.jsonl` 包含 3 类模型记录：
1. **自定义外部模型**（`qoder-custom-<uuid>/gpt-6.1-sol`）：写入完整真实 `input_tokens` / `cache_read_input_tokens` / `output_tokens`；
2. **官方路由模型**（`auto`、`dfmodel`）：Token 全部写为 `0`，但带有 `credits`（积分）与 `context_usage_ratio`（上下文占比）；
3. **官方/计划 UUID 模型**（如 `b76176d4-...`、`95b367bc-...`，涵盖用户使用的阿里云 TokenPlan 与免费模型）：无 `usage` 字段，流式分片写入，且模型目录 `catalog-v6` 为加密存储无法离线解码真实名称与套餐来源。

用户希望：
- 所有模型、所有日期都有完整的 Token 可视化展示（真实优先，无真实值时使用本地估算算法，不留空白）；
- 能够区分并标注模型的模式/渠道（如「阿里云 TokenPlan」「免费模型」「自定义模型」「官方路由」），并在全局看板中按模式清晰查看。

---

## Solution

1. **三层 Token 口径引擎（真实优先 + 纯内存字符估算）**：
   - **L1 真实上报**：有非零 `usage` Token 时，100% 采用真实 `input_tokens` / `cache_read_input_tokens` / `output_tokens`，标记 `is_estimated = false`；
   - **L2 上下文占比估算**：无真实 Token 但有 `context_usage_ratio`（如部分 `auto`/`dfmodel`）时，输入 Token ≈ `round(context_usage_ratio × contextWindow)`（默认 `200,000`），输出 Token ≈ 内存中按字符类型估算（CJK 字符 × 1.5 + 非 CJK 字符 ÷ 4），标记 `is_estimated = true`；
   - **L3 累计上下文字符估算**：无 `usage` 且无 `context_usage_ratio`（如 5 个 UUID 模型）时，输出 Token 按该次 `assistant` 合并分片的文本/思考/工具入参字符数估算，输入 Token 按同会话截至该轮的累计对话字符数估算（受 `contextWindow` 上限截断，默认 `200,000`），不虚构缓存命中率，标记 `is_estimated = true`。
   - **隐私红线**：字符计数仅在解析循环的内存中瞬时完成，**绝不将任何对话正文写入 SQLite、日志、界面或导出文件**。
2. **合并展示 + 诚实 `~估算` 角标**：
   - Qoder 总览 KPI、按日趋势图（默认展示 Token 堆叠，同时保留「按调用次数」切换）、项目/模型占比图与会话卡片均统一展示总 Token（真实 + 估算）；
   - 凡包含估算成分的卡片与行均附简洁的 **`~估算`** 徽标（悬停提示“真实 XX · 本地估算 XX”），做到全量可视又诚实透明；同时保留官方 **Credits 积分** KPI 与明细列。
3. **模型基础自动归类 + 设置页一键标注模式/别名**：
   - 后端自动识别 3 种默认模式：`自定义模型`（`qoder-custom-*`）、`官方路由`（`auto`/`dfmodel`）、`官方/计划模型`（UUID）；
   - 共用 `AppSettings` 新增 `qoder_model_aliases` 映射表（支持在设置页对已扫描到的 Qoder 模型一键标注「显示名称」和「模式标签」，如 `阿里云 TokenPlan`、`免费模型`、`官方订阅`、`自定义模型`），保存后全站即时生效，无需重新扫描日志。

---

## User Stories

1. 作为 Qoder 用户，我希望所有有真实 Token 的自定义模型（如 `gpt-6.1-sol`）继续 100% 使用真实 Token，不做任何估算改写。
2. 作为 Qoder 用户，我希望对于 Qoder 本地未写入 Token 的官方模型与 UUID 模型（阿里云 TokenPlan / 免费模型），系统自动通过本地算法估算输入与输出 Token，让 9–12 月全部对话在总览、趋势图、项目/模型和会话明细中都有完整的 Token 数值展示。
3. 作为注重数据真实性的用户，我希望界面在合并展示总 Token 时，对包含估算成分的指标清晰标注 `~估算` 角标，并在悬停时能看到真实 Token 与估算 Token 的拆分明细。
4. 作为注重隐私的开发者，我希望本地估算仅在内存中统计字符长度，绝不将任何对话正文存入本地 SQLite 数据库、界面状态或导出报告。
5. 作为同时使用阿里云 TokenPlan、免费模型和自定义模型的用户，我希望在共用「设置」页中看到所有已扫描到的 Qoder 模型（含 5 个 UUID 模型），并能为每个模型配置易读别名与模式标签（如 `阿里云 TokenPlan`、`免费模型`），保存后在总览、项目与模型、会话明细中立刻按新名称与模式徽标展示。
6. 作为 Qoder 用户，我希望官方路由模型（`auto`/`dfmodel`）的 `Credits` 积分消耗依然保留展示，并且总览趋势图支持在「按 Token」与「按调用次数」之间自由切换。

---

## Implementation Decisions

### 1. 纯内存字符 Token 估算函数
- 在 Qoder 后端服务模块中实现 `estimate_tokens_from_text(text: &str) -> u64`：
  - 遍历字符，CJK 统一表意文字（含中文标点）按 `1.5` Token/字计，其余 ASCII/代码字符按 `0.25` Token/字符（即 4 字符 ≈ 1 Token）计，结果向上取整。
  - 从 `user` 行与 `assistant` 行的 `message.content`（字符串或内容块数组中的 `text` / `thinking` / `input` JSON 长度）仅提取整型 Token 估算值并立即丢弃原文本引用。
  - 会话内维护 `running_context_tokens`（受当前会话 `runtime-config.contextWindow` 上限截断，默认 `200,000`，遇到 `compactBoundaryUuid` / `isCompactSummary` 时按压缩后重置），作为 L3 估算的输入 Token 基准。

### 2. SQLite 隔离表扩展与自动重扫
- `qoder_usage_events` 新增 `is_estimated INTEGER NOT NULL DEFAULT 0`（连同 `credits`、`has_token_usage`），表结构检测若缺少 `is_estimated` 列，自动执行 `ALTER TABLE` 补列并清空 `qoder_scanned_files` 触发一次完整增量重扫，零手工干预且绝不影响 Antigravity 表。

### 3. 设置页模型模式与别名配置
- `AppSettings` 新增向后兼容字段 `qoder_model_aliases: Vec<QoderModelAlias>`（`#[serde(default)]`），每项包含：
  - `model_key: String`（原始模型标识，如 UUID 或 `auto`）
  - `display_name: String`（用户自定义可读名，如 `Qwen3-Coder`）
  - `plan_mode: String`（`"tokenplan"` | `"free"` | `"official"` | `"custom"` | 自定义短文本）
- 聚合查询时实时应用 `qoder_model_aliases`（无需重扫磁盘）：
  - 优先展示用户标注的 `display_name` 与 `plan_mode` 徽标；
  - 未标注时按规则自动归类默认模式（`qoder-custom-*` → `custom`，`auto`/`dfmodel` → `official`，UUID → `unclassified`）。
- 费用估算严格规则：**仅对非估算的真实 Token（`!is_estimated`）按单价表计算参考 USD**，避免把估算 Token 误算成真实账单金额。

### 4. 接口契约与前端交互
- 响应结构补充：
  - `QoderOverviewResponse`：`real_tokens: u64`、`estimated_tokens: u64`、`has_estimated: bool`；
  - `QoderBreakdownItem`：`plan_mode: String`、`real_tokens: u64`、`estimated_tokens: u64`、`has_estimated: bool`；
  - `QoderSessionRow` / `QoderSubagentSummary` / `QoderSessionCallEvent`：`is_estimated: bool`、`plan_mode: String`。
- 前端展示：
  - **Qoder 总览**：趋势图默认恢复为「按 Token」（现在 9–12 月全部日期都有完整 Token 柱状图！），仍保留「按调用次数」切换；总 Token KPI 附 `~估算` 角标与真实/估算拆分提示；
  - **项目与模型**：环形图按总 Token（真实 + 估算）展示全部模型/项目，表格新增「模式」徽标列（如 `阿里云 TokenPlan` / `免费模型` / `自定义` / `官方路由`），估算项旁带 `~估算` 角标；
  - **会话明细**：全部会话展示合并 Token + 占比条 + `~估算` 角标 + 模式徽标；
  - **共用设置页**：在「Qoder 本地数据源」卡片下方新增「Qoder 模型别名与模式标注」编辑区，自动拉取已发现的模型列表，支持下拉选择模式（`阿里云 TokenPlan` / `免费模型` / `官方订阅` / `自定义`）并填写别名，保存即刻生效。

---

## Testing Decisions

沿用 [qoder_integration.rs](file:///D:/develop/program/antigravity-usage-desktop/src-tauri/tests/qoder_integration.rs) 在后端服务层验证外部行为：
1. **三层估算口径验证**：
   - L1 自定义模型有真实 `usage` → 保持精确真实值，`is_estimated == false`、`real_tokens == 5200`；
   - L2 `auto` 有 `context_usage_ratio=0.05` + `contextWindow=200000` → 估算输入为 `10000`，输出按字符估算 > 0，`is_estimated == true`，同时保留 `credits = 0.75`；
   - L3 UUID 模型无 `usage` 且多片流式合并 → 合并为 1 次调用，估算输入与输出均 > 0，`is_estimated == true`；
2. **模式别名与隐私验证**：
   - 传入 `QoderModelAlias`（将 UUID 标注为 `plan_mode = "tokenplan"`、`display_name = "Qwen3-Coder"`），断言 `breakdown.models` 与 `sessions` 即刻返回标注名与 `"tokenplan"`；
   - 断言估算 Token 不会计入估算费用（`pricing_matched == false`）；
   - 断言数据库、响应对象与 JSON/CSV 导出文件中**绝不包含任何对话原文**；
3. **旧表自动迁移与全量回归**：
   - 验证旧表（无 `is_estimated` 列）自动 `ALTER TABLE` 并重扫；
   - `cargo test --tests` 与 `pnpm build` 全部通过。

---

## Out of Scope

- 不破解或解密 `~/.qoder/.models/` 下的加密二进制文件（`catalog-v6`、`customs`）。
- 不调用任何 Qoder / 阿里云云端 API 或读取 `.auth` 凭据。
- 不对估算 Token 虚构缓存命中率或计算 USD 费用。
- 不改动 Antigravity 现有 5 个视图与数据表。
