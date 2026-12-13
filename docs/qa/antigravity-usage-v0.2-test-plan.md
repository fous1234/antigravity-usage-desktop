# Antigravity Usage Desktop v0.2.0 新增功能与接口测试计划书

## 1. 测试范围与环境
- **待测模块/接口/页面**（覆盖 `v0.1.0 → v0.2.0` 全部新增与扩展能力）：
  - **新增 Tauri Command 接口**：`get_budget_status`、`export_report`
  - **扩展 Tauri Command 接口**：`get_settings`、`save_settings`（新增 `language`、`closeToTray`、`autoWatchEnabled`、`budget` 字段及热重载联动）、`scan_and_sync`（同步后 `usage-synced` 事件与预算通知联动）
  - **新增后端引擎模块**：文件防抖监听器（`DebouncedWatcher` / `is_relevant_path`）、预算评估与同周期去重通知（`evaluate_budget_on_date` / `check_and_record_budget_alerts`）、报告导出引擎（`export_report_to_path`）
  - **新增前端交互与桌面能力**：侧栏实时监听状态、80%/100% 预算预警横幅、顶部“导出报告”4 格式下拉菜单、设置页语言切换/预算表单/托盘与监听开关、中英文（`zh-CN` / `en-US`）完整 i18n、系统托盘菜单与关闭最小化拦截
  - **工程与发布配置**：`capabilities/default.json` 最小权限校验、GitHub Actions（`ci.yml` / `release.yml`）配置核验、`v0.2.0` Release 产物冷启动校验
- **测试环境**：
  - 本地隔离临时测试目录（`tempfile`，所有自造测试数据带 `qa_test_` 前缀，测试结束后自动/核验清理，绝不修改本机 `~/.gemini/antigravity` 原生数据）
  - 本地前端开发服务器：`http://localhost:1420`（用于前端渲染与无 IPC 降级提示校验）
  - 本地 Windows Release 产物：`D:\develop\program\antigravity-usage-desktop\src-tauri\target\release\antigravity-usage-desktop.exe`
- **鉴权方式**：无鉴权（纯本地离线桌面应用，零网络请求，无账号登录态）

---

## 2. 5 维度适用性评估
1. **正常与等价类/边界值**：**必测** — 覆盖日/月预算 `none`/`tokens`/`cost`、0/负数上限、79.9%/80%/99.9%/100% 阈值边界、4 种导出格式（中英文）、非法导出格式、空数据集导出、特殊字符（逗号/双引号/换行符/管道符 `|`）转义、无关文件变更过滤与监听不存在目录降级。
2. **状态流转、异常分支与数据落库一致性**：**必测** — 覆盖 `v0.1.0` 旧版 `settings.json` 向后兼容升级、新设置字段落盘一致性、预算通知状态文件 `budget_notified.json` 同周期去重与级别升级（`warning → exceeded`）及 64 条上限裁剪、防抖监听器连续高频写入合并与干净停止释放。
3. **权限与安全基线**：**必测** — 核查 `capabilities/default.json` 仅开放最小必要权限（`core:default`、`dialog:allow-open`、`dialog:allow-save`、`notification:default`），核查源码无远端 HTTP 客户端/凭据读取，验证文件监听与导出绝不向模拟 Antigravity 原生目录写入任何文件。
4. **前后端联调与交互体验**：**必测** — 覆盖 `tsc && vite build` 强类型双语词典校验、开发服页面加载与非 Tauri 环境友好报错不白屏、`v0.2.0` 桌面端冷启动存活；注：浏览器沙箱无法注入 Tauri 原生 IPC，涉及系统托盘/原生保存框/原生通知的 UI 项在报告中如实标注并在桌面实机核验清单中列出。
5. **数据量/分页/批量抽检**：**必测** — 涉及批量统计报告导出（CSV/Markdown），补充 500 会话 / 5,000 条记录的批量导出性能与行数完整性抽检。

---

## 3. 后端接口与核心引擎测试数据表

> 执行方式：通过隔离的临时集成测试套件（文件名前缀 `qa_test_v02_suite.rs`，测完即删并清理编译残留）直接驱动后端全部新增与扩展接口，所有构造会话与目录均带 `qa_test_` 前缀。

| 用例 ID | 所属维度 | 接口 / 模块 | 测试数据 / 入参（均带 `qa_test_` 前缀） | 预期返回与落库状态 |
| :--- | :--- | :--- | :--- | :--- |
| TC-01 | 维度 1 | `get_budget_status` (`evaluate_budget_on_date`) | `dailyMetric="none", dailyLimit=1000`；以及 `dailyMetric="tokens", dailyLimit=0`、`-500` | 均返回 `enabled=false, level="normal", ratio=0.0`，不报错 |
| TC-02 | 维度 1 | `get_budget_status` (`evaluate_budget_on_date`) | 当日 799 / 800 / 999 / 1000 Tokens（`dailyLimit=1000`）边界阶梯测试 | 799 -> `normal`；800 -> `warning`；999 -> `warning`；1000 -> `exceeded` |
| TC-03 | 维度 1 | `get_budget_status` (`evaluate_budget_on_date`) | 按 `cost`（USD）模式配置日/月上限，结合静态单价表计算当日与当月费用 | `used` 精确等于对应周期 `estimated_cost_usd`，跨月历史数据不混入当月，跨日数据不混入当日 |
| TC-04 | 维度 2 | `check_and_record_budget_alerts` | 首次触发日 `warning` + 月 `exceeded` -> 二次重复检查 -> 日上限调低升级为 `exceeded` -> 写入超 70 个历史键 | 首次返回 2 条；二次返回 0 条（同周期去重）；升级补发 1 条 `daily:exceeded`；`budget_notified.json` 真实落盘且键数量 `<= 64` |
| TC-05 | 维度 1 | `check_and_record_budget_alerts` | 分别传入 `lang="zh-CN"` 与 `lang="en-US"` | 中文返回“每日用量接近/已超出预算上限”，英文返回 `Daily Usage Budget Warning/Exceeded` |
| TC-06 | 维度 1 | `export_report` (`csv-sessions`) | 构造 `qa_test_conv_1` 标题含 `,`、`"`、换行符，分别用 `zh-CN` 和 `en-US` 导出 | 文件以 `\u{FEFF}` UTF-8 BOM 开头，表头匹配语言，特殊字符按 RFC 4180 正确转义，`rows == 1` |
| TC-07 | 维度 1 | `export_report` (`csv-projects` / `csv-models`) | 分别导出项目汇总与模型汇总 CSV（含 `pricing_matched=true/false` 模型） | BOM 头存在，列数与汇总数值与查询接口 100% 守恒，未匹配单价模型标记 `no` |
| TC-08 | 维度 1 | `export_report` (`markdown`) | 构造含管道符 `|` 的项目名与会话标题，指定日期区间 `2026-12-01..2026-12-31`，分别测 `zh-CN` / `en-US` | 输出完整 Markdown（总览表、Top 项目、模型分布、Top 会话），`|` 转义为 `\|`，日期区间正确 |
| TC-09 | 维度 1 | `export_report` 异常与边界 | ① 空时间范围（0 条数据）导出 CSV/MD；② 非法 `format="xlsx"`；③ 目标路径父目录尚不存在 | ① 正常产出表头无崩溃（`rows=0`）；② 返回明确中文错误 `不支持的导出格式`；③ 自动创建父目录并写入成功 |
| TC-10 | 维度 1 | `watcher::is_relevant_path` | 分别传入 `transcript.jsonl`、`conversation_summaries.db`、`-wal`、`-shm`、无关文件 `notes.txt` / `.tmp` | 仅前 4 类返回 `true`，无关文件全部返回 `false` |
| TC-11 | 维度 2 | `DebouncedWatcher::start` / `stop` | ① 监听不存在目录；② 在有效 `qa_test_` 目录快速连续写入 5 次 `transcript.jsonl` 与 3 次无关 `.txt` | ① 返回错误不 panic；② 无关文件不触发，5 次连续写入在防抖窗口内合并触发 1~2 次，增量同步总 Token 精确无重复，`stop()` 干净退出 |
| TC-12 | 维度 2 | `get_settings` / `save_settings` | ① 加载 `v0.1.0` 旧版 `settings.json`（无新字段）；② 保存包含 `language="en-US"`、`closeToTray=false`、`autoWatchEnabled=false`、`budget` 的完整设置后重读 | ① 无损降级补全默认值（`zh-CN` / `true` / `true` / `none`）；② 持久化落盘与重读字段 100% 一致 |
| TC-13 | 维度 3 | 权限、只读隔离与零网络基线 | ① 解析 `capabilities/default.json`；② 校验 `Cargo.toml` 无 `reqwest`/`hyper` 网络客户端；③ 全程监听+导出后核对模拟 Antigravity 目录文件数与修改记录 | ① 仅含 4 个最小权限；② 无远端网络库；③ 模拟 Antigravity 目录零新增/零篡改文件 |
| TC-14 | 维度 5 | `export_report` 批量数据抽检 | 构造 500 个 `qa_test_` 会话（共 5,000 条 `PLANNER_RESPONSE`）执行 `csv-sessions` 与 `markdown` 导出 | 导出耗时 `< 2000 ms`，CSV `rows == 500` 且文件非空可读，无 OOM 或截断 |
| TC-15 | 维度 4 | 工程与 CI/Release 配置校验 | ① 校验 `package.json`、`Cargo.toml`、`tauri.conf.json` 版本号均为 `0.2.0`；② 校验 `.github/workflows/ci.yml` 与 `release.yml` 关键任务与触发条件完整；③ `pnpm build` 强类型编译校验 | 版本号三端一致 `0.2.0`；CI/Release 工作流配置无语法或字段缺失；`tsc && vite build` 0 错误 |

---

## 4. 浏览器与桌面端前后端联调清单

| 步骤编号 | 操作步骤 | 页面预期展示 | 报错提示与刷新持久化验证 |
| :--- | :--- | :--- | :--- |
| UI-01 | 启动前端开发服 `http://localhost:1420` 并在浏览器访问 | 页面正常渲染左侧导航、日期控件、导出按钮与刷新按钮 | 无 Tauri 原生 IPC 时顶部展示友好错误横幅，绝不白屏或崩溃 |
| UI-02 | 冷启动 `v0.2.0` Release 产物 `antigravity-usage-desktop.exe` 并观察进程存活 3 秒 | 进程正常拉起且无崩溃退出码 | 退出清理测试进程，不残留僵尸进程 |
| UI-03 | （桌面实机项）在设置页切换 `简体中文 ↔ English` 并点击保存 | 5 个视图、日期按钮、导出菜单即时切换语言；托盘右键菜单同步切换 | 关闭重开后语言设置保持持久化 |
| UI-04 | （桌面实机项）开启后台实时监听，在 Antigravity 发起新对话 | 侧栏显示绿色“后台实时监听中”脉冲点，1.5s 后看板自动更新 | 无需手动刷新，当前所在 Tab 与日期筛选不被重置 |
| UI-05 | （桌面实机项）点击主窗口右上角 `×` 关闭按钮，再左键/右键系统托盘图标 | 默认最小化隐藏到托盘不退出；左键唤起窗口，右键可执行“立即刷新 / 退出应用” | 设置页关闭“最小化到托盘”后，点 `×` 直接退出 |
| UI-06 | （桌面实机项）设置极小日预算触发 80%/100% 阈值，点击刷新 | 看板顶部显示黄色/红色预算横幅与“调整预算”入口，系统弹出一次原生桌面通知 | 再次刷新同周期不重复弹窗 |
| UI-07 | （桌面实机项）点击顶部“导出报告”分别导出 CSV 与 Markdown | 弹出原生保存对话框，导出后顶部显示绿色成功路径提示；Excel 双击 CSV 无中文乱码 | 取消对话框时静默返回不报错 |

---

## 5. 验收标准与不做范围
- **验收标准**：
  - 全部可执行后端接口、引擎、安全与批量用例（TC-01 ~ TC-15）100% `PASS`。
  - UI-01、UI-02 实测 `PASS`；UI-03 ~ UI-07 因浏览器沙箱无法注入 Tauri 原生 IPC，在报告中如实标记 `SKIPPED` 并给出实机核验指引。
  - 所有临时测试文件（`qa_test_*`）与临时进程 100% 清理完毕，仓库 `git status` 残留为 `0`（仅保留计划书与测试报告）。
- **不做范围**：
  - 不重复执行 `v0.1.0` 已全量回归通过的基础解析用例（详见 `docs/qa/antigravity-usage-v0.1-test-report.md`）。
  - 不修改任何业务源代码；若测出 Bug，记录到报告第 3 板块供 `/diagnosing-bugs` 处理。
  - 不测试 macOS / Linux 原生桌面 UI（由 GitHub Actions 负责跨平台构建）。
