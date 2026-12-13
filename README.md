# Antigravity Usage Desktop

> 纯本地离线、零账号风控的 Google Antigravity Token 用量统计桌面应用（Tauri v2 + React 19 + Rust）  
> *100% local, offline, zero-account-risk desktop token usage dashboard for Google Antigravity.*

---

## 核心特性 / Features

- **本地优先 · 零账号风控（Local-First & Zero Account Risk）**：仅以只读模式读取本地 `~/.gemini/antigravity/brain/<uuid>/.system_generated/logs/transcript.jsonl` 与 WAL 模式 `conversation_summaries.db`，绝不上传任何日志或遥测数据、绝不接触 Google 账号凭据或登录态。唯一可选外联仅限向本仓库 GitHub Releases 拉取带 Ed25519 签名的 `latest.json`（可在设置中一键关闭）。
- **五维可视化看板与现代黑白灰 Bento 布局**：
  - **总览看板（Overview）**：Inset 可折叠侧边栏 + Hero Bento 卡片、KPI 底部迷你 Sparkline 曲线、今日与预算侧卡，以及支持柱状图/平滑面积图切换的日/周/月趋势图。
  - **账单明细（Billing）**：独立按日 / 按月对账视图，内置周期均值、峰值标记、相邻周期环比涨跌徽章与多列排序，配合全局自定义起止日期弹层与合法性校验。
  - **按项目（Projects）**：支持 6 列多维度升降序排序与横向占比对比条，点击任意项目可下钻查看独立趋势图与按日期分组折叠的关联会话列表。
  - **按模型（Models）**：支持厚环 Donut 占比图与横向排行条切换，表格支持多列排序、缓存命中率与离线单价估算。
  - **会话明细（Sessions）**：按根主会话折叠聚合，支持关键词 + 项目 + 模型多维组合筛选与分页，点开侧边抽屉查看逐轮调用时间线与工具名称（绝不读取/显示对话正文），并支持一键在文件管理器中定位原始 `transcript.jsonl`。
- **桌面常驻体验（Desktop Resident Polish）**：支持单实例唤醒已有窗口、后台 `notify` 1.5s 防抖实时监听、动态系统托盘悬浮今日摘要、关闭最小化到托盘，以及开机自启动（含静默隐藏到托盘选项）。
- **本地预算软上限提醒与报告导出**：支持日/月双周期 80%/100% 预警横幅与去重系统通知；支持一键导出带 UTF-8 BOM 的 CSV 与结构化 Markdown 报告。
- **签名自动更新、双语与跨平台**：内置 `tauri-plugin-updater` 签名检查与一键重启升级；支持简体中文 / 英文即时切换与跟随系统 / 浅色 / 深色主题。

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
