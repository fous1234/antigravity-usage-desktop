# SPEC-v0.7.0：内嵌 Qoder 多 Agent 用量统计支持

> **版本定位**：`v0.7.0`
> **开发分支**：`feat/qoder-agent-support`（基于 `main` 创建，完成后通过 PR Squash 合并并打标签 `v0.7.0` 自动发布）
> **兼容性承诺**：保持应用名称、安装包标识与自动更新通道 `Antigravity Usage Desktop` 完全不变；Antigravity 现有全部 5 个页面、本地数据表与交互零改动。

---

## Problem Statement

用户同时在本地使用 Google Antigravity 与 Qoder 两个 AI 编程 Agent，但目前桌面端仅统计 Google Antigravity 的本地 Token 消耗。为了查看 Qoder 的用量，用户不得不另寻第三方工具或另起一个独立项目，导致桌面工具碎片化、配置与深浅色主题割裂。用户希望直接在现有的 `Antigravity Usage Desktop` 中内嵌 Qoder 统计视图：通过菜单一键在 `Antigravity` 与 `Qoder` 之间切换，保持 Antigravity 原有体验原封不动，共用同一套「设置」与视觉风格，并以本地离线、零风控、不读取对话正文的方式先落地 Qoder 最核心的几项统计能力。

---

## Solution

在 `Antigravity Usage Desktop` 内部引入多 Agent 视图切换与独立 Qoder 后端解析引擎：

1. **左侧导航栏顶部双 Agent 切换器**：紧贴品牌 Logo 下方新增 `[Antigravity | Qoder]` 分段切换胶囊。选中 `Antigravity` 时，下方导航与右侧页面保持原样；选中 `Qoder` 时，下方导航切换为 Qoder 专属的 3 个核心视图（**总览看板**、**项目与模型**、**会话明细**）；底部「设置」固定共用。
2. **共享顶栏与状态栏自动联动**：顶部的时间范围筛选（今日 / 近 7 天 / 近 14 天 / 近 30 天 / 全部 / 自定义）全局同步；「刷新」按钮刷新当前激活 Agent；「导出报告」导出当前 Agent 的 JSON/CSV（Qoder 文件名自动带 `qoder-` 前缀）；左下角状态栏实时展示当前 Agent 的文件监听状态与已索引日志数。
3. **独立 Qoder 增量解析与隔离缓存**：后端新增 Qoder 解析服务，仅以只读方式扫描 `~/.qoder/projects/**/*.jsonl`（涵盖主会话与 `subagents/*.jsonl`）中的结构化数值与元信息字段，按文件大小与修改时间增量同步至同库独立的 `qoder_*` SQLite 表中，与 Antigravity 表物理隔离、互不干扰，并复用防抖文件系统监听器实现自动刷新。
4. **隐私与安全红线**：绝不读取 `~/.qoder/.auth` 等任何账号凭据目录，绝不发起任何 Qoder 远端 API 请求，绝不读取、入库或展示任何对话正文与用户提示词文本。

---

## User Stories

1. 作为同时使用 Google Antigravity 和 Qoder 的开发者，我希望在左侧边栏顶部通过 `[Antigravity | Qoder]` 切换器一键切换数据源，以便在同一个桌面应用里统一查看两个 Agent 的消耗，而无需打开多个软件。
2. 作为 Antigravity 现有用户，我希望切换到 `Antigravity` 时所有 5 个页面（总览看板、账单明细、按项目、按模型、会话明细）的布局、数据与交互保持 100% 不变，以便既有使用习惯不受任何破坏。
3. 作为 Qoder 用户，我希望应用自动探测本机默认的 `~/.qoder/projects` 目录并增量索引所有主会话与 `subagents` 子智能体 JSONL 日志，以便开箱即用，无需手动导入文件。
4. 作为未安装或未使用 Qoder 的用户，我希望切换到 `Qoder` 页面时看到清晰的「未检测到 Qoder 日志目录」空态引导（并可跳转共用设置页手动指定路径或关闭 Qoder 监听），而不是报错崩溃。
5. 作为 Qoder 用户，我希望在 Qoder「总览看板」中一眼看到选定时间范围内的总 Token、新增输入、缓存读取、输出、缓存命中率、估算费用（受全局费用开关控制），以及按日 Token 堆叠趋势图与 Top 项目/模型速览，以便快速掌握消耗全貌。
6. 作为 Qoder 用户，我希望系统按真实口径统计 Token（`input_tokens` 已包含 `cache_read_input_tokens`，因此新增输入 `fresh_input = input_tokens - cache_read_input_tokens`，总 Token `total = input_tokens + output_tokens`），且对重复扫描具备幂等性，以便统计结果准确无翻倍。
7. 作为 Qoder 用户，我希望系统自动清洗带长 UUID 前缀的自定义模型名称（如将 `qoder-custom-<uuid>/gpt-6.1-sol` 显示为 `gpt-6.1-sol (自定义)`），以便图表和表格清晰可读。
8. 作为 Qoder 用户，我希望在 Qoder「项目与模型」视图中按真实本地项目路径（`cwd`）和模型名称（如 `auto`、`dfmodel`、自定义模型）切换查看占比分布与详细统计表，以便快速定位哪个项目和模型最耗 Token。
9. 作为 Qoder 用户，我希望在 Qoder「会话明细」视图中按自然日折叠查看所有会话与 `subagents` 子智能体记录，展示项目名、会话短 ID（前 8 位）、时间、调用轮次、模型、Token 构成与日志文件大小，以便追溯高消耗会话。
10. 作为注重隐私的开发者，我希望点击 Qoder 会话后仅展开查看该会话内逐次 LLM 调用的时间线（时间、模型、新增输入、缓存读取、输出、上下文占比），全程不读取也不展示任何对话正文或提问内容。
11. 作为 Qoder 用户，我希望在共用「设置」页中查看和自定义「Qoder 数据目录」及「启用 Qoder 统计/监听」开关，并可通过现有的「模型单价表」为 `auto`、`dfmodel` 或自定义模型配置参考单价（未配置时显示 `--`）。
12. 作为桌面端用户，我希望在 Qoder 视图下使用顶部时间筛选、点击「刷新」增量同步 Qoder 日志、点击「导出报告」导出带 `qoder-` 前缀的 JSON/CSV 报告，以及点击顶栏太阳/月亮按钮即时切换深浅色主题，获得与 Antigravity 一致的操作体验。
13. 作为已安装旧版 `Antigravity Usage Desktop` 的用户，我希望升级到 `v0.7.0` 时直接通过应用内「立即检查更新」原地覆盖安装，不产生重复桌面快捷方式，也不丢失原有的设置与 Antigravity 本地缓存数据。

---

## Implementation Decisions

### 1. 架构分层与数据隔离
- **双 Agent 逻辑隔离、基础设施复用**：
  - Antigravity 现有服务模块、SQLite 表结构（`scanned_files`、`usage_events`、`session_meta`）及 Tauri Commands 保持原样不改，避免引入回归风险。
  - 新增独立的 Qoder 后端服务模块，与 Antigravity 共用同一个本地 SQLite 缓存数据库文件，但写入独立的 `qoder_*` 隔离表，并通过独立的 `qoder_*` Tauri Commands 暴露给前端。
- **增量扫描与防抖监听复用**：
  - 扩展现有防抖文件监听器，支持传入路径匹配器（Antigravity 监听 `transcript.jsonl` 与 `conversation_summaries.db*`，Qoder 监听 `.jsonl`）。
  - 后台可同时维护 Antigravity 与 Qoder 两个独立监听器（当 Qoder 启用且目录存在时自动挂载；目录不存在或被关闭时静默跳过，不阻塞应用启动）。
  - Qoder 文件变更触发防抖增量同步后，向前端派发独立事件（`qoder-usage-updated`），前端按当前激活 Agent 决定是否刷新视图。

### 2. Qoder JSONL 解析口径与字段契约（基于本机实测）
- **数据源范围**：递归扫描 Qoder 数据目录（默认 `~/.qoder/projects`）下的全部 `.jsonl` 文件，区分主会话（`<project>/<session-uuid>.jsonl`）与子智能体（`<project>/<session-uuid>/subagents/<agent-id>.jsonl`）。
- **逐行解析规则**：
  - 仅解析 `type == "assistant"` 且存在 `message.usage` 对象的记录，外加提取该会话文件内出现的首个非空 `cwd` 作为真实项目路径（若无 `cwd`，回退使用上级项目目录名）。
  - 严禁读取或存储 `message.content`、`lastPrompt`、`humanInput` 等任何对话文本字段。
  - **去重与幂等**：以 `message.usage.request_id`（缺失时回退 `message.id` 或行号）作为文件内事件唯一键，确保重扫或文件追加时零重复。
  - **Token 统计口径**：
    - `cache_read_tokens = usage.cache_read_input_tokens`
    - `cache_creation_tokens = usage.cache_creation_input_tokens`（记录入库供后续扩展）
    - `raw_input_tokens = usage.input_tokens`
    - `input_tokens (新增输入) = raw_input_tokens.saturating_sub(cache_read_tokens)`
    - `output_tokens = usage.output_tokens`
    - `total_tokens = raw_input_tokens + output_tokens`
    - `context_usage_ratio = usage.context_usage_ratio`（可选浮点数，供会话逐次调用时间线展示）
  - **模型名称清洗规则**：
    - 保留原始模型标识供单价表匹配；展示名称若匹配 `qoder-custom-<uuid>/<name>` 格式，自动清洗为 `<name> (自定义)`；其余保留原名（如 `auto`、`dfmodel`）。
  - **费用估算**：复用共用 `AppSettings.model_pricing` 的最长前缀匹配估算逻辑；匹配到单价时返回估算 USD，未匹配到时标记 `pricing_matched = false` 并在前端显示 `--`。

### 3. SQLite 新增独立表 Schema
在现有缓存数据库初始化流程中以 `CREATE TABLE IF NOT EXISTS` 幂等创建 3 张 Qoder 专属表（无需破坏性迁移）：
- `qoder_scanned_files`：`file_path`（主键）、`session_id`、`is_subagent`、`project_path`、`file_size`、`mtime_ms`、`parsed_events`。
- `qoder_usage_events`：`event_key`（主键，由 `session_id + request_id/行号` 构成）、`file_path`、`session_id`、`parent_session_id`、`is_subagent`、`project_path`、`model_raw`、`model_display`、`timestamp_ms`、`local_date`、`input_tokens`（新增输入）、`cache_read_tokens`、`cache_creation_tokens`、`output_tokens`、`total_tokens`、`context_usage_ratio`。
- 配套索引：按 `(timestamp_ms)`、`(local_date)`、`(session_id)`、`(project_path)` 建索引，确保时间范围聚合与会话查询毫秒级响应。

### 4. 共用设置扩展
- `AppSettings` 新增两个带默认值的向后兼容字段（`#[serde(default)]`）：
  - `qoder_data_dir: Option<String>`（为空时自动解析为 `~/.qoder/projects`）
  - `qoder_enabled: bool`（默认 `true`）
- `SettingsResponse` 同步返回 `resolved_qoder_data_dir` 与 `qoder_dir_detected`（布尔值，标识目录是否存在）。
- 共用「设置」页新增独立的「Qoder 数据源」配置卡片：展示探测状态徽标、允许开关 Qoder 统计与自定义目录、提供「重建 Qoder 本地缓存」按钮（与 Antigravity 重建缓存相互独立）。

### 5. Tauri Commands 接口契约
新增 Qoder 专属后端指令（均接收与 Antigravity 一致的时间范围参数 `start_date` / `end_date`）：
- `refresh_qoder_usage(force: bool)`：增量或全量同步 `~/.qoder/projects/**/*.jsonl`，返回扫描统计（文件数、本次解析数、跳过数、耗时、事件总数、目录是否检测到）。
- `get_qoder_overview(range)`：返回 KPI 汇总、按日 Token/费用趋势序列、Top 项目与 Top 模型速览。
- `get_qoder_breakdown(range)`：返回按项目（`cwd`）与按模型的完整统计列表（调用数、总 Token、占比、新增输入、缓存读取、输出、缓存命中率、估算费用与是否命中单价）。
- `get_qoder_sessions(range, query)`：返回按自然日倒序分组的会话列表（支持按项目/模型筛选、分页，包含主会话下挂载的 `subagents` 子智能体汇总与日志文件大小）。
- `get_qoder_session_detail(session_id)`：返回单个会话（含其子智能体）的逐次 LLM 调用时间线（时间、模型、新增输入、缓存读取、输出、上下文占比、估算费用，不含对话文本）。
- `export_qoder_report(range, format)`：复用现有报告导出模块导出 JSON / CSV，默认文件名为 `qoder-usage-report-<date>.<ext>`。

### 6. 前端交互与深浅色主题规范
- **导航与状态管理**：
  - 顶层状态新增 `activeAgent: "antigravity" | "qoder"`（记忆上次选择或默认 `antigravity`），`activeTab` 按 Agent 分别维护或自动回落到对应总览页。
  - 左侧导航栏顶部（Logo 下方）放置分段胶囊 `[Antigravity | Qoder]`；底部「设置」入口始终固定，点击「设置」后无论从哪个 Agent 进入都展示同一份设置页。
- **Qoder 3 个核心视图**：
  - **总览看板**：复用 Antigravity 的 KPI 卡片网格、Recharts 堆叠柱状/面积趋势图（严格沿用 `v0.6.1` 高对比度白字 Tooltip 规范）及 Top 模型/项目速览卡。
  - **项目与模型**：顶部提供 `[按项目 | 按模型]` 分段切换，内置分布环形图/排行条 + 可排序明细表（风格与 Antigravity 保持完全一致）。
  - **会话明细**：按自然日折叠展示单日汇总头部 + 精简会话卡片（项目名、会话短 ID、模型标签、轮次、日志大小、Token 构成条、可选估算费用），支持子智能体展开与点击打开右侧抽屉查看逐次调用时间线。
- **空态与双语**：所有新增文案完整接入现有 `zh-CN` / `en-US` 双语词典；所有新增组件完整适配浅色/深色模式（`dark:` 语义类）与深色高对比度 Tooltip。

---

## Testing Decisions

### 测试原则
- **只测外部行为与业务口径，不绑死内部私有函数**：优先在后端服务层（直接驱动真实临时目录 JSONL + 临时 SQLite）做集成测试，验证从磁盘扫描 -> 增量缓存 -> 聚合查询 -> 导出报告的完整闭环。

### 测试接缝（Testing Seams）
1. **后端集成测试（沿用现有集成测试风格）**：
   - 构造临时 Qoder 目录，包含：主会话 JSONL、`subagents/*.jsonl`、带 `qoder-custom-<uuid>/model` 前缀的模型、`input_tokens >= cache_read_input_tokens` 真实口径样例、含对话正文 `content`/`lastPrompt` 字段的记录、以及损坏行。
   - 验证点：
     1. 增量扫描幂等性：首次解析全部文件，二次刷新全部跳过（`parsed = 0, skipped = N`），修改文件后仅重扫变更文件；
     2. Token 口径准确性：`fresh_input = input_tokens - cache_read_input_tokens`、`total_tokens = input_tokens + output_tokens`、重复 `request_id` 去重；
     3. 模型名清洗与费用匹配：`qoder-custom-<uuid>/gpt-6.1-sol` 清洗为 `gpt-6.1-sol (自定义)`，命中单价表计算 USD，未命中返回 `pricing_matched = false`；
     4. 隔离性与隐私性：写入 `qoder_*` 表绝不影响 Antigravity 表数据；返回结构与导出报告中不包含任何对话正文文本；
     5. 空目录/不存在目录容错：返回 `dir_detected = false` 与空聚合结果，不抛致命错误。
2. **前端静态类型与构建校验**：
   - `pnpm build`（`tsc && vite build`）0 errors，确保双语词典 key、类型定义与深浅色样式全部通过编译检查。
3. **回归验证**：
   - 运行既有全部 Antigravity 集成测试（确保原有 12 个用例 100% 通过无退化）。

---

## Out of Scope

- **不实现 Qoder 5 小时 / 自然周参考额度估算与按月环比账单页**（首版聚焦总览、项目与模型、会话明细 3 个核心视图，后续如需可单独迭代）。
- **不读取 Qoder 账号凭据（`.auth`）、不探测任何 Qoder 官方接口或云端积分余额**。
- **不读取、不存储、不展示任何对话正文或 `last-prompt` 提问文本**。
- **不更改应用名称、安装包标识或仓库名称**（确保自动更新原地平滑升级）。
- **不处理跨平台尚未实测的非常规 Qoder 安装路径**（统一通过设置页自定义目录兼容）。
- **本次不包含品牌 Logo 替换**（Logo 替换仍按独立计划书 `SPEC-v0.4.1.md` 后续执行）。

---

## Further Notes

- **版本同步清单**：执行落地时需同步将版本号更新至 `0.7.0`（`package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`src/App.tsx`）。
- **Git 协作流**：在独立分支 `feat/qoder-agent-support` 上完成全部开发、自测与回归，随后等待用户触发 `/pr` 生成 PR 描述并执行 Squash 合并与 `v0.7.0` 标签自动发布。
