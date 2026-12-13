# Antigravity Usage Desktop v0.2.0 新增功能与接口测试报告

## 1. 测试结论总览
- **测试模式**：功能测试（Mode A）
- **总体状态**：**PASS**
- **统计**：总计 22 条（15 条后端/安全/工程 + 7 条 UI/桌面） | 通过 17 条 | 失败 0 条 | 跳过 5 条（Tauri 原生系统托盘/对话框/通知桌面实机项）
- **测试数据清理**：**已全部清理**（临时测试套件 `qa_test_v02_suite.rs`、隔离 `tempfile` 目录、编译产物及临时 Vite/桌面测试进程全部清除，全仓 `*qa_test*` 文件残留数 = `0`，未触碰本机 `~/.gemini/antigravity` 原生数据）

---

## 2. 执行结果明细表

| 用例 ID | 所属维度 | 状态 | 简述结果 |
| :--- | :--- | :---: | :--- |
| TC-01 | 维度 1 | PASS | `dailyMetric="none"` 及 `limit <= 0`（`0` / `-500`）均返回 `enabled=false, level="normal", ratio=0.0` |
| TC-02 | 维度 1 | PASS | 日预算阶梯阈值精确命中：799→`normal`、800→`warning`、999→`warning`、1000→`exceeded` |
| TC-03 | 维度 1 | PASS | `cost` 模式费用评估与单价表完全一致；跨月（11 月）不混入 12 月，跨日（12-05）不混入当日 |
| TC-04 | 维度 2 | PASS | 首次触发日 `warning` + 月 `exceeded` 共 2 条；同周期二次检查返回 0 条去重；升级至 `exceeded` 补发 1 条；`budget_notified.json` 真实落盘且超 64 条自动裁剪 |
| TC-05 | 维度 1 | PASS | `zh-CN` 与 `en-US` 通知标题和正文文案均准确输出 |
| TC-06 | 维度 1 | PASS | `csv-sessions`（中/英文）以 UTF-8 BOM `\u{FEFF}` 开头，含逗号/双引号标题按 RFC 4180 正确转义 |
| TC-07 | 维度 1 | PASS | `csv-projects` 与 `csv-models` 汇总数值与查询 100% 守恒，未配置单价模型正确标注 `no` |
| TC-08 | 维度 1 | PASS | `markdown`（中/英文）包含总览、Top 项目、模型分布与 Top 会话，`|` 正确转义为 `\|`，日期区间准确 |
| TC-09 | 维度 1 | PASS | 空数据导出正常落盘（`rows=0`）；非法格式 `"xlsx"` 返回明确错误；不存在父目录自动创建成功 |
| TC-10 | 维度 1 | PASS | `is_relevant_path` 仅放行 `transcript.jsonl` 与 `conversation_summaries.db(-wal/-shm)`，过滤 `.txt`/`.tmp` |
| TC-11 | 维度 2 | PASS | 监听不存在目录安全返回 `Err` 不崩溃；无关文件 0 触发；5 次连续写入在 180ms 防抖窗口合并触发 1~2 次，增量同步 600 Tokens 精确无重复，`stop()` 干净释放 |
| TC-12 | 维度 2 | PASS | `v0.1.0` 旧配置无损补齐 `language="zh-CN"` / `closeToTray=true` / `autoWatchEnabled=true` / `budget=none`；新设置全字段保存重读 100% 一致 |
| TC-13 | 维度 3 | PASS | `capabilities/default.json` 仅含 4 项最小权限；`Cargo.toml` 零远端 HTTP 网络库；同步与导出对模拟 Antigravity 目录零写入 |
| TC-14 | 维度 5 | PASS | 500 会话 / 5,000 事件批量导出：`csv-sessions` 耗时 **27 ms**（500 行），`markdown` 耗时 **73 ms**（500 行） |
| TC-15 | 维度 4 | PASS | `package.json` / `Cargo.toml` / `tauri.conf.json` 三端版本一致 `0.2.0`；`ci.yml` 与 `release.yml` 关键任务完整；`pnpm build` 518ms 0 错误 |
| UI-01 | 维度 4 | PASS | 前端开发服 `http://localhost:1420/` 返回 HTTP 200，测试后已终止进程 |
| UI-02 | 维度 4 | PASS | `v0.2.0` Release 产物 `antigravity-usage-desktop.exe` 冷启动存活 3 秒无崩溃，已清理进程 |
| UI-03 | 维度 4 | SKIPPED | 涉及 Tauri 原生 IPC 与系统托盘菜单热更新，需桌面端实机切换 `简体中文 ↔ English` 核验 |
| UI-04 | 维度 4 | SKIPPED | 涉及后台实时监听与桌面前端事件推送，需桌面端实机开启后发起新对话核验 |
| UI-05 | 维度 4 | SKIPPED | 涉及 Windows 系统托盘图标点击与关闭窗口最小化拦截，需桌面端实机核验 |
| UI-06 | 维度 4 | SKIPPED | 涉及 Windows 原生 Toast 通知弹窗与看板预警横幅，需桌面端实机配置极小上限核验 |
| UI-07 | 维度 4 | SKIPPED | 涉及 Windows 原生保存文件对话框与 Excel 打开 UTF-8 BOM CSV，需桌面端实机核验 |

---

## 3. 失败用例复现块（专供 `/diagnosing-bugs`）

无失败用例。

---

## 4. 回归影响面 / 熔断人工介入摘要
- **回归影响面检查**：不适用（本次为 Mode A 新增功能与接口测试）。
- **熔断人工介入摘要**：不适用（0 失败，未触发熔断）。
