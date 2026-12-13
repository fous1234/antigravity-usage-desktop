# Antigravity Usage Desktop

> 纯本地离线、零账号风控的 Google Antigravity Token 用量统计桌面应用（Tauri v2 + React 19 + Rust）  
> *100% local, offline, zero-account-risk desktop token usage dashboard for Google Antigravity.*

---

## 核心特性 / Features

- **100% 纯本地离线 · 零风控（Zero Network & Zero Account Risk）**：仅以只读模式读取本地 `~/.gemini/antigravity/brain/<uuid>/.system_generated/logs/transcript.jsonl` 与 WAL 模式 `conversation_summaries.db`，绝不发起网络请求、绝不接触 Google 账号凭据或登录态。
- **四维可视化看板**：
  - **总览看板（Overview）**：总 Token、总输入/缓存命中率、输出 Token、参考估算费用与按本机时区切分的日/周/月堆叠趋势图。
  - **按项目（Projects）**：按工作区自动聚合消耗排行，子智能体与侧边追问自动归入所属项目。
  - **按模型（Models）**：按模型统计调用次数、Token 占比、缓存命中率与离线单价估算。
  - **会话明细（Sessions）**：按根主会话折叠聚合，支持展开查看每个子智能体与侧边追问明细，支持关键词搜索与排序。
- **后台实时监听与系统托盘（File Watcher & System Tray）**：基于 `notify` 的 1.5s 防抖只读监听，新对话落盘后自动增量同步并静默刷新看板；支持关闭窗口最小化到系统托盘与托盘右键快捷操作。
- **本地预算软上限提醒（Soft Budget Alerts）**：支持分别配置每日/每月 Token 或参考费用上限，达到 80% 黄色预警、100% 红色超限，并支持同周期去重的系统原生桌面通知。
- **统计报告导出（CSV & Markdown Export）**：一键导出带 UTF-8 BOM（Excel 双击无乱码）的会话/项目/模型 CSV 表格，以及结构化 Markdown 统计报告。
- **中英文双语与浅/深色主题**：支持简体中文（`zh-CN`）与英文（`en-US`）即时切换（含系统托盘菜单热更新），支持跟随系统 / 浅色 / 深色主题。

---

## 统计口径说明

- `总输入 = input_tokens + cache_read_tokens`
- `总 Token = input_tokens + cache_read_tokens + output_tokens`
- `缓存命中率 = cache_read_tokens / 总输入`
- 所有时间范围与趋势图严格按**本机操作系统时区**切分；参考费用基于本地静态可自定义单价表离线估算，仅作成本感知参考。

---

## 本地开发与构建

### 前置依赖
- Node.js >= 20 & pnpm >= 10
- Rust >= 1.80（Windows 需安装 Visual Studio C++ Build Tools 与 WebView2）

### 常用命令

```bash
# 安装前端依赖
pnpm install

# 启动桌面端开发模式
pnpm tauri dev

# 前端类型检查与生产构建
pnpm build

# 运行 Rust 后端集成测试
cd src-tauri && cargo test

# 构建当前平台 Release 安装包
pnpm tauri build
```

---

## 分支与 PR 协作规范

本项目采用 **GitHub Flow + Conventional Branch**：
- `main` 为稳定主干分支；所有开发在独立分支完成（`feat/`、`fix/`、`docs/`、`chore/`、`refactor/`），通过 Pull Request（Squash and merge）合并。
- GitHub Actions 会在每次 PR 自动运行前端构建与 Rust 集成测试（Windows / Ubuntu），并在推送 `v*` 标签时自动产出 Windows / macOS / Linux 安装包 Draft Release。

---

## 开源协议与致敬

本项目采用 [MIT License](LICENSE) 开源。产品形态与本地优先理念受 [codex-usage-desktop](https://github.com/itvincent-git/codex-usage-desktop)（MIT）启发，为面向 Google Antigravity 生态从零编写的独立实现。
