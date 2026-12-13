# Antigravity Usage Desktop v0.1.0 测试计划书（全接口与全模块覆盖版）

## 1. 测试范围与环境
- **全量后端接口清单（8 / 8 Tauri Commands 全部覆盖）**：
  1. `scan_and_sync(forceRebuild?: boolean)`
  2. `get_overview(startDate?, endDate?, granularity?)`
  3. `get_project_breakdown(startDate?, endDate?)`
  4. `get_model_breakdown(startDate?, endDate?)`
  5. `get_sessions(startDate?, endDate?, search?, sortBy?)`
  6. `get_settings()`
  7. `save_settings(newSettings)`
  8. `reset_default_pricing()`
- **全量前端功能模块清单（6 / 6 模块全部覆盖）**：
  1. 全局框架（`App`：5 项侧边导航、同步状态与坏行告警、日期预设与自定义范围、刷新加载态、错误横幅、系统/手动主题监听）
  2. 总览看板（`OverviewTab`：4 张 KPI 卡片含费用开关动态切换、公式 Tooltip、Token 构成条、日/周/月趋势堆叠柱状图）
  3. 按项目视图（`ProjectsTab`：工作区排行表、占比条、路径提示、可选费用列、空态）
  4. 按模型视图（`ModelsTab`：模型排行表、未匹配单价提示横幅与跳转、未配置状态、空态）
  5. 会话明细视图（`SessionsTab`：关键词搜索、时间/Token 排序、主会话折叠与子智能体/侧边追问展开、无子任务行样式）
  6. 设置页（`SettingsTab`：离线安全声明、数据目录探测/输入/系统弹窗选择/恢复默认/健康状态灯、主题与费用开关、静态单价表增删改重置、强制全量重建缓存）
- **测试环境**：
  - 本地 Windows 开发/测试环境（所有新造测试数据与隔离缓存均放在带 `qa_test_` 前缀的临时目录；本机 `~/.gemini/antigravity` 仅作只读抽检，绝不写入或删除任何原有业务数据）
  - 前端服务与桌面端联调：本地 Vite (`http://localhost:1420`) 及本地编译产物 `antigravity-usage-desktop.exe`
- **鉴权方式**：不适用（纯本地离线应用，无登录态、无账号凭据、无网络请求）

---

## 2. 5 维度适用性评估
1. **正常与等价类 / 边界值**：**必测**（覆盖全部 8 个接口的正常流、空值/空目录/0 值、坏 JSON 与缺字段、跨午夜 UTC 本地时区、日期逆序区间、URL 编码中文路径、父子环路引用、最长前缀单价匹配、UUID/项目/模型/标题搜索）。
2. **状态流转、异常分支与数据落库一致性**：**必测**（覆盖增量同步全状态机：首次全量 -> 无改动跳过 -> 追加更新 -> 删除清理 -> 强制全量重建；`conversation_summaries.db` 缺失与列缺失动态降级；`settings.json` 缺失/损坏回退与落盘持久化；目录变更触发全量重扫；源目录只读零写入）。
3. **权限与安全基线**：**必测（本地离线安全基线）**（无登录与角色体系，接口越权项不适用；重点核验零网络请求依赖、不触碰凭据、只读打开 WAL 库不阻塞主进程、Tauri `capabilities/default.json` 最小权限原则）。
4. **前后端联调与交互体验**：**必测**（覆盖全部 6 个前端模块、所有筛选/排序/折叠/编辑交互、无效目录与报错提示不白屏、刷新/重启持久化一致）。
5. **数据量 / 分页 / 批量抽检**：**必测（批量聚合性能抽检）**（v0.1 未实现分页故跳过分页边界；构造 `qa_test_` 500 会话 / 10,000 条调用事件及本机 178+ 真实会话抽检，验证全量/增量耗时与无溢出）。

---

## 3. 后端接口与核心引擎测试数据表（全接口 19 条用例）

| 用例 ID | 所属维度 | 接口 / 模块 | 测试数据 / 入参（新造数据带 `qa_test_` 前缀） | 预期返回与落库状态 |
| :--- | :--- | :--- | :--- | :--- |
| TC-01 | 维度 1 | `scan_and_sync` + `get_overview` | `qa_test_root_1`（`USER_INPUT` + 2 条 `PLANNER_RESPONSE`）+ `qa_test_sub_1`（子智能体），`granularity="day"` | 仅统计 `PLANNER_RESPONSE`；`totalInput=input+cacheRead`、`totalTokens=totalInput+output`、`cacheHitRate=cacheRead/totalInput` 精确一致；`usage_events` / `scanned_files` 落库一致 |
| TC-02 | 维度 1 | `scan_and_sync` + `get_overview` | 空目录 `qa_test_empty_dir`（无 `brain/`）与空日志文件 `qa_test_empty_conv` | 不报错，返回 `totalTokens=0`、`cacheHitRate=0.0`（无除零 NaN） |
| TC-03 | 维度 1 | `scan_and_sync` | `qa_test_bad_lines` 含截断 JSON、缺 `input_tokens`、非法 `created_at` 及 1 条正常记录 | 不崩溃；`skippedBadLines=3`，正常记录准确落库 |
| TC-04 | 维度 1 | `get_overview`（本地时区与边界） | 注入 UTC+8，含 `2026-12-12T15:59:59Z` 与 `2026-12-12T16:00:00Z`；分别测正常日期区间与逆序区间（`startDate > endDate`） | 按本地时区切分为 `2026-12-12` 与 `2026-12-13`；逆序区间返回 `calls=0`、`trend=[]` |
| TC-05 | 维度 1 | `get_overview`（粒度与非法值兜底） | 跨周跨月数据 `qa_test_granularity`，传 `granularity="week"`、`"month"` 与非法值 `"invalid"` | `week` 为 `YYYY-Www`、`month` 为 `YYYY-MM`、非法值回退 `"day"`，总和均一致 |
| TC-06 | 维度 1 | `get_project_breakdown` | 构造 `workspace_uris` 含：`file:///d%3A/dev/%E4%B8%AD%E6%96%87%20proj`（URL 编码中文+空格）、普通路径 `D:\qa_test_plain`、空数组 `[]`；并测试按日期过滤 | 正确解码为 `中文 proj`、`qa_test_plain` 与 `未归类工作区`；按总 Token 降序；日期过滤准确生效 |
| TC-07 | 维度 1 | `get_model_breakdown` | 同时配置 `gemini-4` 与 `gemini-4-neon` 两条单价，输入 `GEMINI-4-NEON-MEDIUM` 与未知模型 `qa_test_unknown_llm`；并测日期过滤 | 大小写不敏感且命中更长前缀 `gemini-4-neon`；未知模型 `pricingMatched=false`、费用 `0`；日期过滤生效 |
| TC-08 | 维度 1 | `get_sessions`（三层折叠与兜底标题） | `qa_test_root`（`title=""`, `preview="qa_test_预览兜底"`）-> `qa_test_sub_1` -> `qa_test_sub_2` + 侧边追问 `qa_test_side`（仅在 `conversation_parents`） | 折叠为 1 条主会话，标题取 `qa_test_预览兜底`，`subagentCount=2`、`sideQuestionCount=1`、`children.length=3`；子任务均继承主会话项目 |
| TC-09 | 维度 1 | `get_sessions`（环路防死循环 & 仅子活跃） | 场景 A：`qa_test_loop_a <-> qa_test_loop_b` 互为父会话；场景 B：主会话日期在范围外、仅子智能体在范围内 | 场景 A 在 16 层内终止不死循环；场景 B 仍按主会话标题展示且 `ownMetrics.calls=0, totalMetrics.calls>0` |
| TC-10 | 维度 1 | `get_sessions`（全维度搜索与排序） | 分别按标题、项目名、模型名、UUID 片段与不存在关键词搜索；分别传 `sortBy="time"` 与 `"tokens"` | 4 类关键词均命中（不区分大小写）；无匹配返回 `[]`；排序严格按指定字段降序 |
| TC-11 | 维度 2 | `scan_and_sync`（增量状态机） | 首次同步 -> 无改动二次同步（`forceRebuild=false`）-> `qa_test_a` 追加 1 行 & 删除 `qa_test_b` 后三次同步 -> `forceRebuild=true` 四次同步 | 二次 `parsed=0, skipped=2`；三次 `parsed=1, removed=1` 不重复累加且清理已删记录；四次全量重算结果一致 |
| TC-12 | 维度 2 | `scan_and_sync`（元数据 DB 降级） | 场景 A：无 `conversation_summaries.db`；场景 B：DB 缺少 `agent_name`/`preview` 列；场景 C：缺少 `conversation_parents` 表 | 均不报错；场景 A 降级 `metadataAvailable=false`、`conversation_id` 作标题；场景 B/C 动态探测跳过缺失列/表 |
| TC-13 | 维度 2 | `get_settings`（缺失与损坏回退） | 场景 A：全新空白 `app_data_dir`（无 `settings.json`）；场景 B：`settings.json` 写入损坏 JSON `{broken` | 均平滑回退默认 `AppSettings`（`theme="system"`、`showEstimatedCost=true`、含 6 条内置单价） |
| TC-14 | 维度 2 | `save_settings`（持久化与空白路径校验） | 保存 `customDataDir="   "`、非法目录 `D:\qa_test_missing`、有效目录 + `theme="dark"` + `showEstimatedCost=false` + 空单价 `[]` | 空白目录规范化回退默认目录；非法目录 `dataDirValid=false`；空单价自动补齐默认单价；重载与落盘文件一致 |
| TC-15 | 维度 2 | `reset_default_pricing` | 调用 `reset_default_pricing` | 返回全部 6 个内置模型前缀（`gemini-4-neon`、`gemini-4-hydrogen`、`gemini-2.5-pro`、`gemini-2.5-flash`、`claude-opus`、`claude-sonnet`），各单价均 `> 0` |
| TC-16 | 维度 3 | 离线安全与只读基线审计 | 审计 `Cargo.toml`、`capabilities/default.json`、前端 `src/`；校验 `qa_test_` 源目录与 WAL 库扫描前后哈希/mtime | 无任何网络/HTTP 客户端依赖或请求调用；`capabilities` 仅含 `core:default` 与 `dialog:allow-open`；源目录零写入零修改 |
| TC-17 | 维度 5 | `scan_and_sync` + 全查询（批量性能） | 构造 `qa_test_perf`：500 会话、10,000 条调用事件；测量首次全量扫描、二次增量扫描与 4 个查询接口耗时 | 首次全量耗时合理（Release < 5s / Debug < 15s），二次增量 < 500ms，统计总和无溢出 |
| TC-18 | 维度 5 | 本机真实数据只读抽检 | 使用独立临时缓存库只读扫描本机 `~/.gemini/antigravity`（原目录只读零修改） | Antigravity 运行状态下无锁读取成功，`metadataAvailable=true`，总览/项目/模型/会话 4 视图总 Token 完全守恒一致 |
| TC-19 | 维度 1/4 | 前端类型检查与生产构建基线 | 执行 `pnpm build`（`tsc && vite build`） | 严格 TypeScript 检查 0 错误，生产静态资源完整产出 |

---

## 4. 前后端联调与桌面交互清单（全模块 10 条用例）

| 步骤编号 | 覆盖模块 | 操作步骤 | 页面预期展示 | 报错提示与刷新持久化验证 |
| :--- | :--- | :--- | :--- | :--- |
| UI-01 | 全局框架 + 总览看板 | 启动桌面应用进入默认「总览看板」 | 自动增量扫描；左侧显示“纯本地离线 · 零风控”与已索引日志数/耗时；右侧显示 4 张 KPI 卡片、结构分布条与柱状图 | 悬浮 `(i)` 显示准确计算公式；若有坏行则左下角显示黄色告警条；无白屏无控制台异常 |
| UI-02 | 全局日期与粒度筛选 | 依次切换「今日 / 近 7 天 / 近 30 天 / 全部 / 自定义」及「按日 / 按周 / 按月」 | KPI 数值与柱状图即时更新；进入「设置」页时顶部日期筛选栏自动隐藏 | 自定义输入逆序区间显示“当前时间范围内无调用记录”，不报错 |
| UI-03 | 总览看板（费用开关联动） | 在「设置」页关闭“显示参考估算费用”并保存，返回「总览看板」 | 第 4 张 KPI 卡片由“参考估算费用”自动切换为“活跃主会话（含平均每会话 Token）” | 重新开启后恢复“参考估算费用”卡片 |
| UI-04 | 按项目视图 | 切换到「按项目」页查看排行、占比条与路径提示 | 项目按总 Token 降序；鼠标悬浮路径可看完整目录；费用列随开关显隐 | 筛选无数据日期时展示“当前时间范围内暂无项目消耗记录” |
| UI-05 | 按模型视图 | 切换到「按模型」页，验证已匹配与未匹配单价模型 | 未匹配模型费用列显示“未配置”，且开启费用估算时顶部显示黄色提醒横幅；点击“去配置单价”跳转设置页 | 关闭费用估算后隐藏黄色提醒横幅与费用列 |
| UI-06 | 会话明细（折叠与展开） | 切换到「会话明细」页，分别点击“含子智能体/追问”的主会话与“纯主会话” | 含子任务行显示 `子智能体 ×N` / `侧边追问 ×M` 徽标，点击平滑展开「主会话自身」+ 子任务明细（紫色/靛蓝图标区分）；无子任务行不可展开 | 搜索关键词（标题/项目/模型/UUID）与切换排序（最近活跃/总 Token）即时生效；无结果展示友好空态 |
| UI-07 | 设置页（目录与弹窗） | 点击「选择目录」弹窗、手动输入不存在目录 `D:\qa_test_not_exist` 保存、再点「恢复默认」保存 | 无效目录时 `brain/` 状态灯变红“未找到”，且目录变化自动触发全量重扫，各视图友好显示空态不白屏 | 点“恢复默认”保存后状态灯恢复绿勾且数据立即回归 |
| UI-08 | 设置页（单价表与重置） | 新增一条 `qa_test_model` 单价、修改数值、删除某行、点击「重置默认」并保存 | 表格交互正常，“重置默认”恢复 6 条内置单价并提示“请点击保存生效” | 保存后重启应用，自定义单价、主题与费用开关持久化一致（测试后恢复原设置） |
| UI-09 | 设置页（主题切换） | 依次切换「浅色 / 深色 / 跟随系统」并保存 | 界面配色与对比度即时切换正常，图表与表格文字清晰可读 | 重启后保持所选主题 |
| UI-10 | 顶部刷新与强制重建 | 点击顶部「刷新」按钮与设置页「强制全量重建本地缓存」按钮 | 按钮进入加载/禁用态防重复点击，完成后左下角统计更新 | 刷新前后各视图总 Token 数值 100% 幂等一致 |

---

## 5. 验收标准与不做范围
- **验收标准**：
  - 后端全接口与核心引擎用例（TC-01 ~ TC-19）**100% PASS**；
  - 前端全模块联调清单（UI-01 ~ UI-10）**全部验证通过**，无白屏、无控制台报错；
  - 全部 `qa_test_` 临时数据与缓存文件在测试结束后**彻底清理**，本机 `~/.gemini/antigravity` 源目录零改动；
  - 严格遵守 `/qa-test` 红线：测试期间**不修改任何业务源码**，发现问题记录入测试报告交由 `/diagnosing-bugs` 处理。
- **不做范围**：
  - v0.2+ TODO 规划功能（实时配额、托盘常驻、导出 Excel/Markdown、预算提醒、文件实时监听、自动更新、英文 i18n）；
  - macOS / Linux 打包测试与 Windows 商业代码签名。
