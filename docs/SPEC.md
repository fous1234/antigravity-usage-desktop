# Antigravity Usage Desktop — 产品规格与开发计划书（Spec）

> 状态：已通过需求与环境对齐（待审阅确认后进入编码阶段）  
> 目标落地目录：`D:\develop\program\antigravity-usage-desktop`  
> 开源协议：MIT License

---

## 问题陈述（Problem Statement）

Google Antigravity 用户在日常高频使用 AI 编程与多智能体（Subagent）协作时，缺乏一个独立、直观且安全的方式来掌握自己的实际 Token 消耗情况：

1. **官方界面与公开接口缺失用量统计**：Antigravity 官方内置文档、CLI、SDK 以及本地 `ConversationService` 均未暴露 Token 消耗明细、历史趋势或项目维度汇总。
2. **多智能体消耗黑盒化**：一次主对话往往会派生出多个子智能体与侧边追问，这些调用分散在各自独立的会话日志中，用户无法直观看到“这一轮任务或这个代码仓总共消耗了多少 Token、缓存命中率有多高”。
3. **账号风控顾虑**：任何试图读取 Google 登录态、Cookie 或逆向调用云端私有配额接口的第三方工具，都存在违反服务条款或触发 Google 账号风控的风险。

---

## 解决方案（Solution）

构建一款名为 **Antigravity Usage Desktop** 的独立跨平台桌面应用（首版聚焦 Windows，路径探测保留 macOS/Linux 扩展能力），采用 **Tauri v2（Rust 后端）+ React / TypeScript 前端**，坚持 **100% 纯本地离线、零网络请求、零账号风控** 的设计原则：

- **自动发现与增量扫描**：启动后自动扫描本地 Antigravity 数据目录下的会话日志（`transcript.jsonl`），提取每次模型调用（`PLANNER_RESPONSE`）的精确 `input_tokens`、`output_tokens`、`cache_read_tokens`、`model`、`created_at` 与 `tool_calls` 统计。
- **元数据零锁关联**：以只读模式（`mode=ro` + `busy_timeout`）读取本地 WAL 模式的 `conversation_summaries.db`，将零散的会话 UUID 与会话标题、所属项目/工作区（`workspace_uris`）、主/子智能体及侧边追问的父子层级 100% 关联闭合。
- **四维可视化看板**：提供**总览看板**、**按项目**、**按模型**和**会话明细（支持按主会话折叠并展开子智能体）**四大核心视图，并以精确 Token 与缓存命中率为主指标、内置可自定义的静态单价估算为辅助开关。

---

## 用户故事（User Stories）

1. 作为一名 Google Antigravity 用户，我希望像打开普通桌面软件一样独立启动本应用（无需安装为 Antigravity 插件），以便随时查看用量而不干扰主编辑器运行。
2. 作为一名注重账号安全的用户，我希望本应用完全离线运行、不发起任何网络请求且不接触任何 Google 账号凭据或登录态，以便彻底规避账号风控风险。
3. 作为一名首次打开应用的用户，我希望应用自动探测本机默认的 Antigravity 数据目录并完成首次扫描，以便零配置即可看到统计数据。
4. 作为一名自定义了环境或备份了历史日志的用户，我希望在设置页手动选择自定义的 Antigravity 数据目录并支持一键恢复默认路径，以便查看指定目录的数据。
5. 作为一名日常高频使用的用户，我希望应用启动时自动执行增量扫描（跳过未变化的历史日志），并能通过手动点击“刷新”按钮即时同步最新对话消耗，以便打开应用几乎秒开且不占用后台常驻资源。
6. 作为一名查看总览看板的用户，我希望看到选定时间范围（今日、近 7 天、近 30 天、全部或自定义日期区间）内的总 Token、总输入 Token、新增输入 Token、缓存读取 Token、输出 Token、总调用次数与缓存命中率，以便一眼掌握整体消耗。
7. 作为一名想直观理解指标的用户，我希望在指标卡片的悬浮提示中看到明确的计算公式（如 `总输入 = input_tokens + cache_read_tokens`、`缓存命中率 = cache_read_tokens / 总输入`），以便消除口径歧义。
8. 作为一名位于非 UTC 时区（如 UTC+8）的用户，我希望“今日”“按日趋势”和“按月趋势”全部按本机操作系统本地时区切分日期，以便凌晨进行的对话准确归入当天而非前一天。
9. 作为一名分析消耗趋势的用户，我希望在总览看板中切换按日 / 按周 / 按月维度的趋势图表，以便识别高消耗时段。
10. 作为一名想大概感知成本价值的用户，我希望应用提供一个可开关的“参考费用估算”功能，按内置静态模型单价表折算参考 USD 金额，而不是把估算费用当成官方账单。
11. 作为一名会用到新发布模型或自定义汇率/单价的用户，我希望在设置页查看并自定义各模型的输入、缓存读取与输出单价（本地保存，不联网拉取），以便新模型出现时无需等软件发版也能自行估算。
12. 作为一名同时开发多个代码仓的开发者，我希望在“按项目”视图中看到按工作区路径归类的消耗排行、调用次数、缓存命中率与趋势对比，以便知道哪个项目最消耗 Token。
13. 作为一名使用多款模型的用户，我希望在“按模型”视图中看到每个模型标识（如 `gemini-4-neon-medium`、`gemini-4-hydrogen-tiered-high` 等）的调用次数、Token 占比与缓存命中率，以便评估不同模型的消耗结构。
14. 作为一名复盘单次任务消耗的用户，我希望在“会话明细”视图中默认按**主会话**折叠展示（显示会话标题、所属项目、最近时间与包含全部子智能体在内的合计 Token），以便列表清晰不被上百条子任务刷屏。
15. 作为一名排查某次对话为什么消耗异常的用户，我希望点击主会话行后可以展开查看其派生出的所有子智能体（含 `agent_name`）与侧边追问各自的模型与 Token 明细，以便定位消耗大户。
16. 作为一名查找历史任务的开发者，我希望在会话明细中支持按标题/项目/模型关键词搜索，以及按时间或总 Token 排序，以便快速定位目标会话。
17. 作为一名在 Antigravity 正在运行并持续写入数据库时查看统计的用户，我希望本应用读取本地 SQLite 数据库时绝不锁库、不影响 Antigravity 正常对话与写入，以便两者可同时安全运行。
18. 作为一名遇到 Antigravity 升级或本地存在损坏/半截日志行的用户，我希望解析器自动跳过异常行并对缺失的元数据列或空标题自动降级（标题为空回退 `preview`，缺失元数据时回退 `conversation_id`），以便单条异常不会导致整个看板崩溃或白屏。
19. 作为一名中文用户，我希望应用默认提供规范清晰的简体中文界面，并支持浅色 / 深色主题切换（默认跟随系统主题），以便在不同光线环境下舒适阅读。
20. 作为一名开源社区用户，我希望项目代码结构干净、采用 MIT 协议且不含私有凭据逻辑，以便安心审计源码、二次开发或自行构建。

---

## 实现决策（Implementation Decisions）

### 1. 总体架构与技术栈
- **应用形态**：独立新建干净的 **Tauri v2** 桌面工程（不直接 Fork/魔改 `codex-usage-desktop`，仅参考其本地优先理念与交互布局）。
- **后端核心**：Rust 原生模块，负责路径解析、并发/流式读取 JSONL、只读查询 Antigravity SQLite 元数据、维护应用自有本地增量缓存库、聚合统计计算以及向前端暴露 Tauri Command IPC 接口。
- **前端界面**：React 19 + TypeScript + Vite + Tailwind CSS + 轻量图表组件（如 Recharts），所有文案集中管理以保留后续英文 i18n 扩展能力。
- **运行约束**：应用严格执行零网络请求策略（不引入任何 HTTP 客户端依赖用于远端拉取），保证纯本地离线与零风控。

### 2. 数据源与元数据映射规范
应用只读取 Antigravity 本地数据目录下的两类受控只读数据源：

1. **用量事实源（`transcript.jsonl`）**：
   - 遍历数据目录下所有会话日志，仅解析 `type == "PLANNER_RESPONSE"` 的有效记录。
   - 提取核心字段：`model`、`input_tokens`、`output_tokens`、`cache_read_tokens`、`created_at`（UTC RFC 3339）、`status`、`tool_calls` 数量。
   - 目录 UUID 作为该日志的 `conversation_id`。
2. **元数据关联源（`conversation_summaries.db`）**：
   - 以 SQLite 只读模式（`mode=ro` 配合合理 `busy_timeout`）打开，兼容 Antigravity 运行时的 WAL 并发写入；严禁使用忽略 WAL 的 `immutable=1` 模式。
   - 查询 `conversation_summaries` 表：获取 `conversation_id`、`title`、`preview`、`workspace_uris`（JSON 字符串数组）、`parent_conversation_id`、`nesting_depth`、`agent_name`、`last_modified_time`、`step_count`。
   - 查询 `conversation_parents` 表：补齐侧边追问会话与主会话的 `parent_id` 映射；其所属工作区自动继承主会话。
   - 标题取值优先级：`title` 非空 -> `preview` 截断兜底 -> `conversation_id` 兜底。

### 3. 核心指标与聚合口径
- **Token 口径**：
  - `新增输入` = `input_tokens`
  - `缓存读取` = `cache_read_tokens`
  - `总输入` = `input_tokens + cache_read_tokens`
  - `输出` = `output_tokens`
  - `总 Token` = `input_tokens + cache_read_tokens + output_tokens`
  - `缓存命中率` = `总输入 > 0 ? cache_read_tokens / 总输入 : 0`
- **时间切分口径**：所有 `created_at` UTC 时间戳在聚合前统一转换为本机操作系统本地时区后再提取年/月/周/日键。
- **会话聚合口径**：
  - 总览、按日/周/月、按项目、按模型视图均汇总全部有效 `PLANNER_RESPONSE`（包含主会话、所有嵌套深度子智能体及侧边追问，绝不重复计算也不漏算）。
  - 会话明细视图通过向上追溯 `parent_conversation_id` / `parent_id` 找到根主会话（`root_conversation_id`），默认按根主会话折叠聚合，支持展开查看子智能体与侧边追问列表。
- **参考费用估算**：
  - 基于内置静态模型单价表（每百万 Token 的 `input`、`cache_read`、`output` 单价，USD）计算，支持模糊前缀匹配与设置页自定义覆盖；未匹配到单价的模型费用记为未配置/0 且在 UI 标注提示。

### 4. 本地增量缓存与容错机制
- **应用自有缓存库**：存放在 Tauri 标准 `app_data_dir` 下的独立 SQLite 数据库与用户设置文件，与 Antigravity 原生目录完全物理隔离（绝不向 Antigravity 目录写入任何文件）。
- **增量扫描策略**：缓存表记录每个 `transcript.jsonl` 的文件大小（`file_size`）与最后修改时间（`mtime`）；启动或手动刷新时，仅重新解析新增或变更的日志文件，并移除已从磁盘消失的会话缓存记录。
- **多层降级容错**：
  - 单行 JSON 损坏、缺少 `input_tokens` 或时间戳解析失败：跳过该坏行并累计告警计数，不中断当前文件和其他文件解析。
  - `conversation_summaries.db` 缺失、暂时被锁或未来 Antigravity 升级导致部分列名变更：按动态列探测或降级模式运行，仍完整展示 Token 统计，仅会话标题/项目名降级为 `未归类` / `conversation_id`。

### 5. 前后端核心模块与 IPC 契约
Rust 后端向前端暴露一组精简、强类型的 Tauri Command：
- `scan_and_sync`：触发增量扫描（支持强制全量重建标志），返回扫描耗时、新增/更新文件数与容错告警摘要。
- `get_overview`：按日期范围与时间粒度（日/周/月）返回总览汇总指标与时间序列数据。
- `get_project_breakdown`：按日期范围返回各工作区/项目的聚合统计与排序列表。
- `get_model_breakdown`：按日期范围返回各模型的调用次数、Token 拆解、缓存命中率与参考费用。
- `get_sessions`：按日期范围、关键词与排序条件返回按主会话折叠的列表；`get_session_children`（或内嵌明细）返回指定主会话下全部子智能体与侧边追问的拆解。
- `get_settings` / `save_settings`：读写数据目录配置、默认/自定义路径校验、主题偏好、费用估算开关与静态单价覆盖表。

### 6. 分阶段开发计划（Milestones）
- **M1 工程初始化与核心解析引擎**：初始化干净的 Tauri v2 + React/TS/Tailwind 脚手架、配置 MIT 协议与目录结构；实现 Rust 扫描器、JSONL 容错解析、SQLite 只读元数据关联、自有增量缓存库及完整集成测试。
- **M2 聚合查询接口与看板 UI 骨架**：完成全部统计查询 Command；搭建侧边导航、主题切换（浅/深/跟随系统）、日期范围选择器、顶部全局刷新与总览看板（核心卡片 + 趋势图）。
- **M3 项目 / 模型 / 会话明细与设置页**：完成按项目、按模型、会话明细（主会话折叠 + 子智能体展开 + 搜索排序）及设置页（自定义数据目录、静态单价表编辑、费用开关）。
- **M4 本机真机联调与 Windows 打包验收**：接入用户本机真实 Antigravity 数据验证数据准确性、启动速度与无锁并发安全性；完成 `pnpm tauri build` 生成 Windows 安装包并实测桌面安装启动。

---

## 测试决策（Testing Decisions）

### 好测试的标准
- **只测外部行为与业务契约，不测内部私有函数细节**：测试应当关注“给定一组本地磁盘日志文件与元数据数据库，引擎产出的统计总量、趋势切分、父子聚合和容错降级结果是否正确”，这样未来重构内部解析或 SQL 查询时测试不会脆弱失效。

### 核心测试接缝（Seam）
采用**单一最高层接缝**：直接面向 Rust 后端的**数据同步与查询服务层（Sync & Query Service）**编写端到端集成测试。每个测试用例在临时目录中构造隔离的模拟 Antigravity 数据目录（包含真实结构的 `brain/<uuid>/.system_generated/logs/transcript.jsonl` 和模拟 WAL 模式的 `conversation_summaries.db`）以及临时应用缓存目录，通过公开的服务入口驱动全流程并断言返回结果。

### 核心测试覆盖模块与场景
1. **日志解析与容错**：正常多轮 `PLANNER_RESPONSE` 提取；`USER_INPUT`/`SYSTEM_MESSAGE` 过滤；坏 JSON 行与缺失数值字段跳过不崩溃；空会话目录处理。
2. **元数据关联与父子折叠**：主会话 + 多层子智能体（`parent_conversation_id`）+ 侧边追问（`conversation_parents`）100% 折叠到根主会话；工作区继承；标题为空回退 `preview`；DB 缺失或表结构异常时的降级行为。
3. **指标公式与本地时区切分**：总输入、总 Token、缓存命中率精度验证；跨午夜 UTC 时间戳按指定本地时区正确归类到前一天/当天；静态单价表默认与自定义覆盖计算。
4. **增量缓存一致性**：二次扫描跳过未修改文件；日志文件追加新轮次后触发增量更新且不重复累加；文件删除后缓存同步清理。
5. **前端类型与构建校验**：TypeScript 严格类型检查与生产构建通过（首版不引入重型浏览器 E2E 测试框架，关键计算统一收口在 Rust 后端测试覆盖）。

---

## 范围之外（Out of Scope / v0.2+ TODO）

以下能力**明确不包含在 v0.1 首版中**，后续迭代规划详见 `docs/SPEC-v0.2.md`：

- **系统托盘常驻与桌面悬浮小组件**
- **后台文件系统实时监听（File Watcher）自动推送刷新**
- **数据导出为 Excel / CSV / Markdown 报告**
- **自定义本地 Token/费用软上限预算提醒**
- **应用内置自动更新（Auto Updater）**
- **多语言界面（英文 i18n 切换）**
- **macOS 与 Linux 官方安装包构建与签名发布**（v0.1 仅保留跨平台路径抽象）
- **远端拉取模型定价表或任何形式的云端遥测**

---

## 补充说明（Further Notes）

1. **开源致敬与边界**：本项目灵感来源于 `itvincent-git/codex-usage-desktop`（MIT 协议），但为从零编写的独立干净实现，专注 Google Antigravity 本地日志生态，无任何 Codex 历史代码耦合。
2. **上游格式变更风险**：`.system_generated/logs/transcript.jsonl` 与 `conversation_summaries.db` 均属于 Antigravity 内部存储结构，官方未承诺格式永久兼容。代码实现中必须始终坚持只读访问、字段缺省容错与数据库列降级策略，确保上游版本更新时应用依然可用且可快速适配。
3. **本机开发环境状态**：前置工具链（`Rust 1.100.1`、`MSVC 2022 Build Tools`、`Node.js v24.21.0`、`pnpm v10.11.0`、`WebView2 158.0`）已全部部署在 D 盘并通过 Tauri v2 端到端编译验收，规格确认后即可直接进入 M1 里程碑。
