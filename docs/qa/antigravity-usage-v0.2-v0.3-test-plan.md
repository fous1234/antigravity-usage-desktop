# Antigravity Usage Desktop v0.2.0 + v0.3.0 全量功能与接口测试计划书

## 1. 测试范围与环境
- **待测模块/接口/页面**（完整覆盖 `v0.2.0` 与 `v0.3.0` 全部新增、扩展及关联核心能力，共 13 个 Tauri Command 与 6 个前端核心视图/抽屉）：
  - **全部 Tauri Command（13 个）**：
    - `v0.2.0` 新增：`get_budget_status`、`export_report`
    - `v0.3.0` 新增：`get_project_detail`、`get_session_detail`、`reveal_session_log`
    - `v0.2.0 / v0.3.0` 扩展：`get_settings`、`save_settings`（覆盖 `language`、`closeToTray`、`autoWatchEnabled`、`launchAtLogin`、`startMinimized`、`autoCheckUpdates`、`budget`）、`scan_and_sync`（同步后 `usage-synced` 事件、托盘摘要刷新与预算通知联动）
    - 关联回归基线：`get_overview`、`get_project_breakdown`、`get_model_breakdown`、`get_sessions`、`reset_default_pricing`
  - **后端核心引擎与安全模块**：
    - 文件防抖监听器：`DebouncedWatcher` / `is_relevant_path`
    - 预算评估与同周期去重通知：`evaluate_budget_on_date` / `check_and_record_budget_alerts`
    - 报告导出引擎：`export_report_to_path`（UTF-8 BOM CSV 3 种 + Markdown）
    - 动态托盘悬浮摘要：`format_tray_tooltip` / `build_tray_tooltip_now`
    - 路径穿越防线与只读工具名提取：`validate_session_log_path` / `extract_turn_tool_names_from_transcript`
    - 桌面插件与签名更新配置：`tauri-plugin-single-instance`、`tauri-plugin-autostart`、`tauri-plugin-updater`、`tauri-plugin-process`、`tauri.conf.json`、`capabilities/default.json`、`.github/workflows/ci.yml` & `release.yml`
  - **前端界面与交互模块**：
    - `OverviewTab`、`ProjectsTab`（6 列排序 + 点击项目下钻面板）、`ModelsTab`、`SessionsTab`（树形折叠 + 详情入口）、`SessionDetailDrawer`（逐轮时间线 + 工具名胶囊 + 定位原日志）、`SettingsTab`（数据目录、双语、主题、托盘/监听/开机自启、预算表单、单价表、关于与软件更新）、顶部更新横幅/预算横幅/导出下拉菜单
- **测试环境**：
  - 本地隔离临时测试目录（`tempfile`，所有自造测试会话、目录与临时测试套件均带 `qa_test_` 前缀，测完即删并核验残留为 `0`，**绝不触碰或修改用户原有 `~/.gemini/antigravity` 数据**）
  - 本地前端开发服务器：`http://localhost:1420`（用于页面渲染、无 IPC 降级提示与不白屏校验）
  - 本地 Windows `v0.3.0` Release 产物：`D:\develop\program\antigravity-usage-desktop\src-tauri\target\release\antigravity-usage-desktop.exe` 及签名安装包 `Antigravity Usage Desktop_0.3.0_x64-setup.exe` + `.sig`
- **鉴权方式**：无用户登录鉴权（本地优先桌面应用；唯一可选外联仅限对本仓库 GitHub Releases 公开 `latest.json` 的只读签名版本检查，不涉及任何 Google 账号凭据或 Token）

---

## 2. 5 维度适用性评估
1. **正常与等价类/边界值**：**必测** — 覆盖日/月预算 `none`/`tokens`/`cost` 与 0/负数/79.9%/80%/99.9%/100% 边界、4 种导出格式（中英文/空数据/非法格式/特殊字符转义）、托盘摘要格式化（K/M/B 数量级、隐藏费用、预算超限、中英文）、项目下钻（含空路径未归类项目与日期粒度 `day`/`week`/`month`）、会话逐轮时间线（多格式 `tool_calls`、0 工具轮次、空时间范围）、文件监听路径过滤与不存在目录降级。
2. **状态流转、异常分支与数据落库一致性**：**必测** — 覆盖 `v0.1.0` / `v0.2.0` 旧版 `settings.json` 无损升级、新设置字段落盘一致性、`budget_notified.json` 同周期去重/级别升级（`warning → exceeded`）/64 条上限裁剪、防抖监听器高频写入合并与干净退出、删除原始 `transcript.jsonl` 后 `get_session_detail` 从缓存平滑降级且不崩溃。
3. **权限与安全基线**：**必测** — 校验 `capabilities/default.json` 仅开放 6 项最小必要权限（`core:default`、`dialog:allow-open`、`dialog:allow-save`、`notification:default`、`updater:default`、`process:allow-restart`）；校验 `tauri.conf.json` 更新源唯一锁定本仓库 `releases/latest/download/latest.json` 且含有效 Ed25519 公钥；校验 `validate_session_log_path` 拦截 `../`、反斜杠、空 ID、越界目录与非 `transcript.jsonl` 文件；校验 `get_session_detail` 响应体零 Prompt 正文/模型回复/工具参数泄露；校验全程测试对模拟 Antigravity 原生目录零写入。
4. **前后端联调与交互体验**：**必测** — 覆盖 `tsc && vite build` 强类型编译与全量中英文词典键对齐、开发服页面加载与非 Tauri 环境友好提示不白屏、`v0.3.0` Release 产物冷启动存活及 `.sig` 签名文件存在性校验；浏览器沙箱无法模拟 Tauri 原生桌面事件（托盘、自启注册项、资源管理器拉起、真实弹窗与重启升级），相关实机项在清单中单独列明并在报告中如实标记。
5. **数据量/分页/批量抽检**：**必测** — 覆盖 500 会话 / 5,000 条记录的批量同步、项目下钻聚合与 CSV/Markdown 导出耗时及行数完整性抽检，以及单会话 300 轮调用的 `get_session_detail` 逐轮读取与工具名提取性能抽检。

---

## 3. 后端接口与核心引擎测试数据表

> 执行方式：在阶段 2 获确认后，编写临时隔离集成测试套件 `qa_test_v02_v03_suite.rs`（测完彻底删除并清理编译残留），全面驱动 `v0.2.0` + `v0.3.0` 全部接口与核心引擎，所有构造会话与路径均带 `qa_test_` 前缀。

| 用例 ID | 所属维度 | 接口 / 模块 | 测试数据 / 入参（均带 `qa_test_` 前缀） | 预期返回与落库状态 |
| :--- | :--- | :--- | :--- | :--- |
| TC-01 | 维度 1 | `get_budget_status` (`evaluate_budget_on_date`) | `dailyMetric="none", dailyLimit=1000`；`tokens` 模式下 `dailyLimit=0` / `-100` | 均返回 `enabled=false, level="normal", ratio=0.0`，不报错 |
| TC-02 | 维度 1 | `get_budget_status` (`evaluate_budget_on_date`) | `dailyLimit=1000` 下当日消耗 799 / 800 / 999 / 1000 Tokens 阶梯边界 | 799 -> `normal`；800 -> `warning`；999 -> `warning`；1000 -> `exceeded` |
| TC-03 | 维度 1 | `get_budget_status` (`evaluate_budget_on_date`) | `cost`（USD）模式配置日/月上限，跨日与跨月构造 `qa_test_` 历史日志 | `used` 精确等于对应本机日/月 `estimated_cost_usd`，跨日/跨月数据严格隔离 |
| TC-04 | 维度 2 | `check_and_record_budget_alerts` | 首次日 `warning` + 月 `exceeded` → 二次重复检查 → 日上限下调升级 `exceeded` → 写入 70 个历史键 | 首次 2 条；二次 0 条（去重）；升级补发 1 条；`budget_notified.json` 落盘且键数 `<= 64` |
| TC-05 | 维度 1 | `check_and_record_budget_alerts` | 分别传入 `lang="zh-CN"` 与 `lang="en-US"` | 文案严格匹配对应中/英文标题与正文 |
| TC-06 | 维度 1 | `export_report` (`csv-sessions` / `csv-projects` / `csv-models`) | 构造标题含 `,`、`"`、换行的 `qa_test_` 会话及未匹配单价模型，分 `zh-CN` / `en-US` 导出 | 均以 `\u{FEFF}` UTF-8 BOM 开头，RFC 4180 转义正确，汇总数值与查询接口守恒 |
| TC-07 | 维度 1 | `export_report` (`markdown`) 与异常边界 | ① 含 `\|` 项目名导出 MD（中英文）；② 空日期范围导出；③ 非法格式 `"xlsx"`；④ 不存在的父目录 | ① `\|` 正确转义为 `\\\|`；② 正常出表头 `rows=0`；③ 返回明确错误；④ 自动建父目录写入 |
| TC-08 | 维度 1 | `watcher::is_relevant_path` & `DebouncedWatcher` | ① 过滤 `transcript.jsonl` / `conversation_summaries.db` / `-wal` / `-shm` 与无关 `.txt`/`.tmp`；② 监听不存在目录；③ 连续 5 次高频写入 `transcript.jsonl` + 3 次无关写入 | ① 仅前 4 类返回 `true`；② 不存在目录返回错误不 panic；③ 无关写入不触发，5 次写入防抖合并为 1~2 次增量同步且 Token 精确，`stop()` 干净释放 |
| TC-09 | 维度 2 | `get_settings` / `save_settings` / `reset_default_pricing` | ① 加载 `v0.1.0` JSON；② 加载 `v0.2.0` JSON；③ 保存全量 `v0.3.0` 字段（`language="en-US"`、`launchAtLogin=true`、`startMinimized=false`、`autoCheckUpdates=false`、`budget`）后重读；④ 调用 `reset_default_pricing` | ①② 无损补全全部默认值（`launchAtLogin=false`、`startMinimized=true`、`autoCheckUpdates=true` 等）；③ 落盘与重读 100% 一致；④ 返回内置非空单价表 |
| TC-10 | 维度 1 | `format_tray_tooltip` & `build_tray_tooltip_now` | 覆盖 `0` / `K` / `M` / `B` Token、`showEstimatedCost=true/false`、无预算/正常进度/超限、`zh-CN`/`en-US` | 文本格式准确、隐藏费用时不泄露 `$`、预算超限带“超限 / Exceeded”标识 |
| TC-11 | 维度 1 | `get_project_detail` & `get_project_breakdown` | 构造 `qa_test_proj_a`、`qa_test_proj_b` 与空工作区 `""` 跨多日/多周/多月数据，分别按 `day`/`week`/`month` 下钻查询 | 各项目 KPI、趋势桶、会话数与关联会话树严格隔离不串项目，与总览汇总守恒；空路径正确归入“未归类工作区” |
| TC-12 | 维度 1 | `get_session_detail` & `get_sessions` | 构造多轮 `qa_test_` 会话（含扁平 `tool_calls[].name`、嵌套 `tool_calls[].function.name`、空工具数组、子智能体），按日期区间与全量查询 | 按 `seq` 升序返回每轮时间/模型/Token/费用/状态，工具名精准对齐，日期过滤生效 |
| TC-13 | 维度 2 | `get_session_detail` 原始日志缺失降级 | 同步入库后删除磁盘上 `qa_test_` 的 `transcript.jsonl`，再次调用 `get_session_detail` | 不报错崩溃，返回 `log_exists=false`，SQLite 逐轮指标完整保留，`tool_names` 平滑降级为空数组 |
| TC-14 | 维度 3 | `get_session_detail` 零正文隐私红线 | 在模拟 `transcript.jsonl` 埋入 `qa_test_SECRET_PROMPT`、`qa_test_SECRET_REPLY`、`qa_test_SECRET_ARG` | 序列化后的完整响应 JSON 中**绝对不包含**上述任何敏感正文或工具参数字符串 |
| TC-15 | 维度 3 | `reveal_session_log` (`validate_session_log_path`) | 分别传入 `""`、`"."`、`"../etc/passwd"`、`"..\\secret"`、不存在的会话 ID、合法 `qa_test_` 会话 ID、以及同目录下非 `transcript.jsonl` 文件 | 仅合法且存在的 `brain/<id>/.system_generated/logs/transcript.jsonl` 返回 `Ok`，其余全部拒绝 |
| TC-16 | 维度 3 | 权限最小化、更新源锁定与只读隔离基线 | ① 校验 `capabilities/default.json` 权限集；② 校验 `tauri.conf.json` 的 `endpoints` 与 `pubkey`；③ 核验全过程模拟 Antigravity 原生目录零新增/零篡改 | ① 仅 6 项最小权限；② 更新源唯一锁定本仓库 `latest.json` 且公钥有效；③ 原生目录零写入 |
| TC-17 | 维度 5 | 批量与高轮次性能抽检 | ① 500 个 `qa_test_` 会话（5,000 条事件）批量导出 CSV/MD 与项目下钻；② 单会话 300 轮调用的 `get_session_detail` 逐轮读取与工具名提取 | ① 批量导出 `< 2000 ms` 且 `rows == 500`；② 300 轮详情读取 `< 500 ms` 且轮次与工具名完整无截断 |
| TC-18 | 维度 4 | 工程版本一致性、签名产物与 CI/Release 配置校验 | 校验 `package.json` / `Cargo.toml` / `tauri.conf.json` 版本号均为 `0.3.0`、`bundle.targets=="all"`、`createUpdaterArtifacts==true`、`release.yml` 含 `TAURI_SIGNING_PRIVATE_KEY` 与 `releaseDraft: true`、本地 `v0.3.0` NSIS 安装包与 `.sig` 文件存在且非空、`pnpm build` 0 错误 | 全部配置、版本与签名产物 100% 匹配，`tsc && vite build` 0 错误 |

---

## 4. 浏览器与桌面端前后端联调清单

| 步骤编号 | 操作步骤 | 页面预期展示 | 报错提示与刷新持久化验证 |
| :--- | :--- | :--- | :--- |
| UI-01 | 启动前端开发服 `http://localhost:1420` 并在浏览器访问 | 正常渲染左侧 5 个导航入口、顶部日期控件、导出菜单与刷新按钮，无 JS 崩溃 | 无 Tauri 原生 IPC 时顶部展示友好错误提示，不白屏 |
| UI-02 | 冷启动 `v0.3.0` Release 产物 `antigravity-usage-desktop.exe` 并观察进程存活 3 秒 | 进程正常拉起、版本信息为 `0.3.0.0`，无崩溃退出码 | 退出清理测试进程，不残留僵尸进程 |
| UI-03 | （桌面实机项 · `v0.2`）切换 `简体中文 ↔ English` 并保存 | 全部视图、导出菜单、托盘右键菜单与托盘悬停摘要同步切换语言 | 重启后语言持久化保持 |
| UI-04 | （桌面实机项 · `v0.2`）开启后台实时监听，在 Antigravity 发起新对话 | 侧栏显示绿色实时监听状态，1.5s 防抖后看板与托盘摘要自动更新 | 不打断当前 Tab 与日期筛选 |
| UI-05 | （桌面实机项 · `v0.2` + `v0.3`）点击关闭按钮最小化到托盘 → 鼠标悬停托盘图标 → 再次双击 `.exe` | 窗口隐藏至托盘不退出；悬停显示今日 Token/费用/预算摘要；再次双击直接唤醒并聚焦原窗口（不启动第二个进程） | 设置页关闭“最小化到托盘”后点 `×` 彻底退出 |
| UI-06 | （桌面实机项 · `v0.3`）在设置页开启“开机自动启动”与“自启时静默隐藏到托盘”并保存 | 系统启动项成功注册（带 `--autostart`）；关闭开关后启动项移除 | 重启应用配置持久化一致 |
| UI-07 | （桌面实机项 · `v0.2`）配置极小日预算触发 80%/100% 并导出 CSV / Markdown | 顶部出现黄/红预警横幅且同周期仅弹一次系统通知；原生保存对话框导出成功，Excel 打开 CSV 无中文乱码 | 取消保存对话框静默无报错 |
| UI-08 | （桌面实机项 · `v0.3`）在“按项目”点击列头排序 → 点击任意项目下钻 → 点击关联会话打开抽屉 → 点击“定位原始日志” | 列头升降序切换流畅；项目下钻展示独立趋势图与会话列表；右侧抽屉展示逐轮时间线与工具名胶囊（无正文）；点击定位唤起 Windows 资源管理器选中 `transcript.jsonl` | 点击遮罩或 `×` 平滑关闭抽屉 |
| UI-09 | （桌面实机项 · `v0.3`）在设置页“关于与软件更新”查看版本号并点击“立即检查更新” | 显示 `当前版本: v0.3.0`；联网且有 Published Release 时返回最新/可升级状态，断网时展示友好错误提示不崩溃 | 关闭“启动时自动检查更新”并保存后持久化生效 |

---

## 5. 验收标准与不做范围
- **验收标准**：
  - 后端与工程自动化用例（`TC-01 ~ TC-18`）100% `PASS`。
  - `UI-01`、`UI-02` 实测 `PASS`；`UI-03 ~ UI-09` 因无头浏览器无法模拟 Tauri 原生桌面事件，在报告中如实标记 `SKIPPED` 并给出实机核验清单。
  - 所有临时测试套件、编译产物与 `qa_test_` 数据 100% 清理完毕，仓库无业务代码改动。
- **不做范围**：
  - 严禁修改任何业务源代码；如发现缺陷，按规范记录至测试报告第 3 板块交由 `/diagnosing-bugs` 处理。
  - 不实测 macOS / Linux 原生桌面 UI（由 GitHub Actions `release.yml` 负责跨平台构建）。
  - 不在测试期间触发真实应用覆盖安装重启（避免中断当前测试会话）。
