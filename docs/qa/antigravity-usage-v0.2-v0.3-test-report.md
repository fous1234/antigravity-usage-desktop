# Antigravity Usage Desktop v0.2.0 + v0.3.0 全量功能与接口测试报告

## 1. 测试结论总览
- **测试模式**：功能测试（Mode A）
- **总体状态**：`PASS`
- **统计**：总计 27 条 | 通过 20 条 | 失败 0 条 | 跳过 7 条（桌面实机原生交互项 `UI-03 ~ UI-09`）
- **测试数据清理**：已全部清理（临时测试套件 `qa_test_v02_v03_suite.rs`、`target/` 下全部 `*qa_test*` 编译产物、Vite 开发服进程与冷启动测试进程均已清除，全仓 `*qa_test*` 残留 = `0`，业务代码改动 = `0`）

---

## 2. 执行结果明细表

| 用例 ID | 所属维度 | 状态 | 简述结果 |
| :--- | :--- | :---: | :--- |
| TC-01 | 维度 1 | PASS | `none` / `0` / `-100` 上限均返回 `enabled=false, level="normal", ratio=0.0` |
| TC-02 | 维度 1 | PASS | `dailyLimit=1000` 下 799(`normal`) / 800(`warning`) / 999(`warning`) / 1000(`exceeded`) 全部精确命中 |
| TC-03 | 维度 1 | PASS | `cost`（USD）模式日/月金额精确守恒，跨日与跨月数据严格隔离 |
| TC-04 | 维度 2 | PASS | 同周期去重、级别升级补发（`warning → exceeded`）及 `budget_notified.json` 64 条上限裁剪全部通过 |
| TC-05 | 维度 1 | PASS | 预算桌面通知中/英文（`zh-CN` / `en-US`）标题与文案完全匹配 |
| TC-06 | 维度 1 | PASS | 3 种 CSV 导出均带 UTF-8 BOM（`\u{FEFF}`），逗号/双引号/换行符按 RFC 4180 转义无错列 |
| TC-07 | 维度 1 | PASS | 中/英文 Markdown 管道符 `\|` 转义正确；空日期范围输出表头 `rows=0`；非法格式 `"xlsx"` 返回明确错误；自动创建缺失父目录 |
| TC-08 | 维度 1/2 | PASS | `is_relevant_path` 精确过滤 4 类目标文件；监听不存在目录安全报错；5 次连续高频写入防抖合并为 1~2 次且总 Token 精确，`stop()` 干净释放 |
| TC-09 | 维度 2 | PASS | `v0.1.0` 旧配置无损补齐全部默认字段；`v0.3.0` 全量设置落盘重读一致；`reset_default_pricing` 返回完整内置单价表 |
| TC-10 | 维度 1 | PASS | `format_tray_tooltip` 在 `0`/`K`/`M`/`B`、中/英文、隐藏费用与预算超限场景下格式准确且无 `$` 泄露 |
| TC-11 | 维度 1 | PASS | `get_project_detail` 多项目隔离精确，`day`/`week`/`month` 粒度趋势与总览守恒，空路径正确归入“未归类工作区” |
| TC-12 | 维度 1 | PASS | `get_session_detail` 按 `seq` 升序返回逐轮时间线，扁平与嵌套 `tool_calls` 工具名精准提取，日期范围过滤生效 |
| TC-13 | 维度 2 | PASS | 删除磁盘 `transcript.jsonl` 后平滑降级返回 `log_exists=false`，SQLite 逐轮指标完整保留无崩溃 |
| TC-14 | 维度 3 | PASS | 完整响应 JSON 断言零 `qa_test_SECRET_PROMPT` / `qa_test_SECRET_REPLY` / `qa_test_SECRET_ARG` 泄露 |
| TC-15 | 维度 3 | PASS | `validate_session_log_path` 拦截空串、`.`、`../`、`..\`、不存在会话，仅放行合法 `brain/<id>/.system_generated/logs/transcript.jsonl` |
| TC-16 | 维度 3 | PASS | `capabilities/default.json` 严格锁定 6 项最小权限；更新源唯一锁定本仓库 `latest.json` 且含有效公钥；原生目录零写入 |
| TC-17 | 维度 5 | PASS | 501 会话 / 5,000+ 记录 CSV 导出 **35 ms**、Markdown 导出 **98 ms**；单会话 300 轮逐轮读取与工具名提取 **5 ms** |
| TC-18 | 维度 4 | PASS | 三端版本号统一 `0.3.0`、`bundle.targets="all"`、`createUpdaterArtifacts=true`、`release.yml` 含签名密钥与 `releaseDraft: true`、本地 `0.3.0` NSIS 安装包与 `.sig` 存在且非空、`pnpm build` 0 错误 |
| UI-01 | 维度 4 | PASS | `http://localhost:1420` 正常渲染 5 个导航入口、日期控件与导出/刷新栏，无 IPC 时顶部友好报错不白屏，切换“按项目”与“会话明细”无控制台未捕获异常 |
| UI-02 | 维度 4 | PASS | `v0.3.0` Release 产物 `antigravity-usage-desktop.exe` 文件版本 `0.3.0`，冷启动存活 3 秒无崩溃，测试进程已干净清理 |
| UI-03 | 维度 4 | SKIPPED | 桌面实机项（无头浏览器无法模拟 Tauri 原生 IPC）：需实机验证双语切换与托盘菜单热更新 |
| UI-04 | 维度 4 | SKIPPED | 桌面实机项：需实机验证 Antigravity 新对话触发 1.5s 防抖自动刷新 |
| UI-05 | 维度 4 | SKIPPED | 桌面实机项：需实机验证关闭最小化到托盘、托盘悬停今日摘要与二次双击单实例唤醒 |
| UI-06 | 维度 4 | SKIPPED | 桌面实机项：需实机验证开机自启动开关写入/移除系统启动项与 `--autostart` 静默隐藏 |
| UI-07 | 维度 4 | SKIPPED | 桌面实机项：需实机验证预算横幅、Windows 原生桌面通知去重与原生保存对话框导出 Excel 打开无乱码 |
| UI-08 | 维度 4 | SKIPPED | 桌面实机项：需实机验证项目 6 列排序、点击下钻、会话抽屉排版及“定位原始日志”唤起 Windows 资源管理器 |
| UI-09 | 维度 4 | SKIPPED | 桌面实机项：需实机验证设置页“立即检查更新”联网/断网状态反馈与自动检查开关持久化 |

---

## 3. 失败用例复现块（专供 `/diagnosing-bugs`）
无失败用例。

---

## 4. 回归影响面 / 熔断人工介入摘要
- **回归影响面检查**：不适用（本次为 Mode A 功能测试）。
- **熔断人工介入摘要**：不适用（无失败用例）。
