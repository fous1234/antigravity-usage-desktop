# SPEC-v0.7.4：柱状图 Tooltip 总 Token 汇总与全仓提示文案汉化

> **目标版本**：`v0.7.4`
> **适用范围**：Antigravity Usage Desktop（Antigravity 端 + Qoder 端前端视图与双语词条）
> **性质**：纯前端体验与国际化润色，不涉及后端数据库 Schema 或本地日志解析逻辑变更

---

## Problem Statement

1. **趋势柱状图悬停缺少“总 Token”一眼可读汇总**：在 Antigravity 总览看板、按项目下钻页及 Qoder 总览的「Token 消耗趋势」堆叠柱状图上悬停某一天/周/月时，浮窗只列出「缓存读取 / 新增输入 / 输出」三项拆分数值，用户不得不自己心算三者之和才能知道该周期的总 Token 消耗。
2. **悬停提示中暴露后端字段常量与未汉化英文**：
   - 总览 KPI 卡片右上角 `ⓘ` 悬停公式中直接展示了后端原始下划线字段名（如 `input_tokens`、`cache_read_tokens`、`output_tokens`、`cache_read`），对普通用户不友好，也与界面上的中文业务名称不一致。
   - 账单明细页的排序方向切换按钮悬停提示硬编码为英文缩写 `ASC` / `DESC`，在中文界面下显得割裂。

---

## Solution

1. **统一新增带「总 Token」置顶汇总的堆叠柱状图 Tooltip**：
   - 抽出一个可复用的堆叠 Token 趋势 Tooltip 组件，统一接入全仓全部 3 处 Token 堆叠柱状图（Antigravity 总览趋势图、按项目下钻趋势图、Qoder 总览按 Token 趋势图）。
   - 悬停浮窗采用清晰的视觉层级：顶部为周期日期标签 → 紧接着加粗高亮显示 **「总 Token」精确千分位数值**（直接取三项之和）→ 细水平分割线 → 下方依次列出带对应图例色点的「缓存读取」「新增输入」「输出」精确千分位数值。
   - 保持 Qoder「按调用次数」模式以及两处「面积图」模式行为不受影响。
2. **全仓清理后端字段常量与硬编码英文提示**：
   - 将双语词条中的 4 条 KPI 卡片 `ⓘ` 公式全部改为与界面一致的自然语言表达：中文模式使用「新增输入 / 缓存读取 / 输出」，英文模式同步改为自然英文「New Input / Cache Read / Output」，彻底消除下划线代码字段名。
   - 为账单明细页排序方向按钮新增双语词条（中文「升序 / 降序」，英文「Ascending / Descending」），替换硬编码的 `ASC` / `DESC`。
3. **版本同步发布**：三端版本号（前端包配置、Tauri 配置、Rust 包配置）统一升版至 `v0.7.4`，便于合并打标签后通过应用内自动更新直达桌面端。

---

## User Stories

1. 作为 Antigravity 桌面端用户，我希望把鼠标悬停在总览看板「Token 消耗趋势」柱状图的任意柱子上时，浮窗顶部能直接加粗显示该周期的「总 Token」合计，让我无需心算三项之和就能立刻掌握总量。
2. 作为 Antigravity 桌面端用户，我希望在看到「总 Token」合计的同时，下方仍通过一条细分割线清晰列出带对应色点的「缓存读取」「新增输入」「输出」精确千分位数值，方便对比各部分构成。
3. 作为按项目排查消耗的开发者，我希望进入「按项目」下钻视图后，项目趋势柱状图的悬停浮窗同样置顶显示「总 Token」合计，与总览看板保持一致的交互体验。
4. 作为 Qoder 双 Agent 用户，我希望在 Qoder 总览的「Token 消耗趋势」柱状图（按 Token 模式）悬停时，也能看到置顶的「总 Token」合计与下方三项构成明细。
5. 作为 Qoder 双 Agent 用户，我希望把 Qoder 趋势图切换为「按调用次数」模式时，悬停浮窗仍正常只展示「调用次数」，不会误出现「总 Token」行。
6. 作为习惯使用面积图的用户，我希望切换到「面积图」时保持现有的「总 Token 消耗 + 输出」展示逻辑不被破坏。
7. 作为中文界面用户，我希望悬停在总览 KPI 卡片（总 Token 消耗、总输入 / 缓存命中、输出 Token、参考估算费用）的 `ⓘ` 图标上时，看到的是全中文自然公式（如「缓存命中率 = 缓存读取 / (新增输入 + 缓存读取)」），不再出现 `input_tokens`、`cache_read_tokens`、`output_tokens` 等后端字段名。
8. 作为英文界面用户，我希望切换到英文语言后，KPI 卡片的 `ⓘ` 公式提示同样采用易读的自然英文（`New Input`、`Cache Read`、`Output`），不再暴露下划线变量名。
9. 作为中文界面用户，我希望在「账单明细」页悬停排序方向切换按钮时，看到的是「升序」或「降序」提示，而不是硬编码的 `ASC` 或 `DESC`。
10. 作为已安装桌面端的用户，我希望本次更新发布为 `v0.7.4` 后，可以直接在应用设置页点击检查更新并平滑升级。

---

## Implementation Decisions

1. **共享柱状图 Tooltip 模块**：
   - 新增一个轻量、无外部依赖的共享 Tooltip 渲染组件，专用于 Recharts 堆叠 Token 柱状图（`BarChart`），接收 `active`、`payload`、`label`、总计标签文案与精确数字格式化函数。
   - 合计值直接由当前 `payload` 中实际渲染的堆叠系列（缓存读取、新增输入、输出）数值累加得出，保证浮窗里的「总 Token」与下方三项明细在任何数据下都 100% 严格相等，不存在四舍五入或数据源口径偏差。
   - 视觉样式延续现有深色悬浮卡片风格（深底高对比文字、12px 圆角、细分割线与对应系列色点），在浅色与深色系统主题下都具备清晰可读性。
2. **三处柱状图统一接入**：
   - Antigravity 总览趋势柱状图、按项目下钻趋势柱状图、Qoder 总览趋势柱状图（仅 `trendMode === "tokens"` 时）全部接入该共享 Tooltip 组件。
   - Qoder 总览趋势柱状图在 `trendMode === "calls"` 时继续沿用原有单系列 Tooltip，不显示总 Token 行。
   - 面积图（Antigravity 总览与 Qoder 总览）保持现状不变。
3. **双语词条与硬编码提示清理**：
   - 在国际化模块中更新中文与英文语言包的 4 条 KPI 公式词条：
     - `kpiTotalTokensFormula`：中文 `总 Token = 新增输入 + 缓存读取 + 输出`；英文 `Total Tokens = New Input + Cache Read + Output`
     - `kpiCacheHitFormula`：中文 `缓存命中率 = 缓存读取 / (新增输入 + 缓存读取)`；英文 `Cache Hit Rate = Cache Read / (New Input + Cache Read)`
     - `kpiOutputFormula`：中文 `输出 Token（含模型思考过程与最终回复）`；英文 `Output Tokens (including reasoning and final response)`
     - `kpiEstCostFormula`：中文 `按各模型的新增输入、缓存读取与输出百万 Token 单价离线估算`；英文 `Offline estimate per 1M New Input, Cache Read, and Output tokens`
   - 新增 2 条排序方向词条（`billingSortAsc` / `billingSortDesc`）：中文 `升序` / `降序`，英文 `Ascending` / `Descending`，并替换账单页排序按钮的硬编码 `title`。
   - 保留设置页与会话详情抽屉中指向真实磁盘目录与文件名的标识（如 `brain/`、`transcript.jsonl`、`~/.qoder/projects`），不做失真翻译。
4. **版本同步**：
   - 将前端包配置、Tauri 应用配置与 Rust 包配置的版本号统一更新至 `0.7.4`（设置页版本号已自动读取包配置，无需改代码）。

---

## Testing Decisions

1. **测试原则**：聚焦于用户可见的外部行为与静态类型/编译完整性，不测试组件内部私有实现细节。
2. **构建与编译验证（最高接缝）**：
   - 执行前端 TypeScript 类型检查与生产构建，确认 0 类型错误、0 打包错误，且无残留的未引用变量。
   - 执行后端 `cargo check` 验证版本号同步与 Rust 侧 0 警告。
3. **全仓词条回归核查**：
   - 通过静态检索确认前端词条与组件 `title` 属性中不再出现 `input_tokens`、`cache_read_tokens`、`output_tokens`、`cache_read` 及硬编码 `ASC`/`DESC`。
4. **可视化实景验收**：
   - 启动本地前端开发服务器并通过无头浏览器实景检查：
     - 浅色与深色主题下，Antigravity 总览柱状图、按项目下钻柱状图、Qoder 总览按 Token 柱状图的悬停浮窗均置顶加粗显示「总 Token」且数值等于三项之和；
     - Qoder 切到「按调用次数」模式时浮窗不误显「总 Token」；
     - 悬停 KPI 卡片 `ⓘ` 与账单页排序按钮时显示汉化后的自然提示，控制台 0 报错。

---

## Out of Scope

- 不修改「面积图」的 Tooltip 展示内容与曲线结构。
- 不修改 Markdown / CSV / JSON 导出报告的字段表头与文件结构，避免影响用户已有的表格处理脚本。
- 不修改设置页或详情抽屉中真实磁盘路径、目录名、文件名（如 `brain/`、`conversation_summaries.db`、`transcript.jsonl`、`~/.qoder/projects`）以及通用货币/标识缩写（`USD`、`UUID`）。
- 不涉及 Rust 后端统计聚合逻辑或 SQLite 缓存结构改动。

---

## Further Notes

- 实施时应在独立功能分支（如 `feat/tooltip-total-and-i18n-polish`）开发提交；验收完成后再由用户触发 `/pr` 合并至 `main` 并推送 `v0.7.4` 标签触发自动发版。
