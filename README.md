<div align="center">
  <img src="public/brand-crane.svg" width="84" height="84" alt="Antigravity Usage Desktop Logo" />
  <h1>Antigravity Usage Desktop</h1>
  <p>
    <strong>纯本地离线、零账号风控的 Google Antigravity &amp; Qoder Token 用量统计桌面应用</strong><br />
    <em>100% local, offline, zero-account-risk desktop token usage dashboard for Google Antigravity &amp; Qoder (Tauri v2 + React 19 + Rust).</em>
  </p>
  <p>
    <a href="https://github.com/fous1234/antigravity-usage-desktop/releases/latest">下载最新版本</a> ·
    <a href="#核心特性--features">核心特性</a> ·
    <a href="#统计口径与隐私红线">统计口径与隐私红线</a> ·
    <a href="CHANGELOG.md">更新日志</a>
  </p>
</div>

---

## 核心特性 / Features

### 1. 双 Agent 原生支持（Google Antigravity + Qoder）
- 左侧导航栏顶部内置分段切换器，一键在 **Antigravity** 与 **Qoder** 两套完全隔离的本地缓存数据表之间切换，共享全局外观、时间范围与导出体验。
- **纯本地只读 · 零账号风控**：只解析本地磁盘已有日志，绝不上传对话或遥测数据、绝不调用远端配额 API、绝不触碰任何登录态或凭据。唯一可选外联仅限向本仓库 GitHub Releases 拉取经 Ed25519 签名验证的 `latest.json`（可在设置中一键关闭）。

### 2. Google Antigravity 五维看板与 5h / 周额度追踪
- **总览看板（Overview）**：Inset 可折叠侧边栏 + 现代黑白灰 Hero Bento 卡片、KPI 迷你 Sparkline 曲线、今日与预算侧卡、本地 **5 小时滚动活动窗口** 与 **自然周参考额度** 追踪（支持自动峰值基准与手动校准），以及支持 `[柱状图 | 平滑面积图]` 切换的日/周/月趋势图。
- **账单明细（Billing）**：独立按日 / 按月对账宽表，内置周期均值、峰值标记、相邻周期环比涨跌徽章、单日 5h/周额度累计消耗与多列排序，配合全局自定义起止日期弹层与合法性校验。
- **按项目（Projects）**：支持 6 列多维度升降序排序与横向占比对比条，点击任意项目可下钻查看独立趋势图与按日期分组折叠的关联会话列表。
- **按模型（Models）**：支持厚环 Donut 占比图与横向排行条切换，表格展示多列排序、缓存命中率与离线单价估算。
- **会话明细（Sessions）**：按日分组折叠卡片流（附单日 5h/周额度汇总）并按根主会话聚合，支持关键词 + 项目 + 模型多维组合筛选与分页；点开侧边抽屉查看逐轮调用时间线、跨窗口切片与工具名称，支持一键在文件管理器中定位原始 `transcript.jsonl`。

### 3. Qoder 专属三页 Bento 看板与三层本地估算
- **Qoder 总览**：Hero Bento 双栏布局（左侧 2×2 带 Sparkline 趋势的 KPI 子卡 + 右侧「数据构成与估算口径」侧卡含真实/估算占比条与别名管理入口），趋势图支持 `[柱状图 | 面积图]` × `[按 Token | 按调用次数]` 四组合切换。
- **项目与模型**：支持按项目 / 按模型双维度切换、`[占比环形图 | 排行条]` 双可视化与多列排序表格，同时覆盖官方 Credits 消耗模型、TokenPlan 套餐模型与免费模型。
- **会话明细**：按日分组子卡片流，展示模型模式胶囊、真实/估算标识与低饱和三色 Token 结构条，支持主会话及子智能体明细抽屉下钻与一键定位本地 JSONL。
- **自定义模型别名**：支持在设置页将底层模型 ID（如 `auto`、自定义路由名）映射为清晰可读的展示名称，即时生效。

### 4. 桌面常驻、双主题与签名自动更新
- **桌面常驻体验**：支持单实例唤醒已有窗口、后台 `notify` 1.5s 防抖实时监听、动态系统托盘悬浮今日摘要、关闭最小化到托盘，以及开机自启动（含静默隐藏到托盘选项）。
- **外观与语言**：支持 **简体中文 / English** 即时切换，以及 **跟随系统 / 浅色 / 深色** 主题（顶栏提供一键明暗快切按钮）。
- **本地预算提醒与导出**：支持日/月双周期 80%/100% 预警横幅与去重系统通知；双端均支持一键导出带 UTF-8 BOM 的 CSV 与结构化 Markdown 报告。
- **签名自动更新**：内置 `tauri-plugin-updater` Ed25519 验签更新检查与一键重启升级。

---

## 下载与安装 / Download & Install

1. 前往 [GitHub Releases](https://github.com/fous1234/antigravity-usage-desktop/releases/latest) 下载对应平台安装包：
   - **Windows**：`Antigravity.Usage.Desktop_<version>_x64-setup.exe`（NSIS，推荐）或 `.msi`
   - **macOS**：`Antigravity.Usage.Desktop_aarch64.dmg`
   - **Linux**：`.AppImage` / `.deb` / `.rpm`
2. 安装后即可在应用 **设置 → 关于与软件更新** 中开启启动静默检查或点击「立即检查更新」，后续新版本支持一键增量升级。

---

## 统计口径与隐私红线

### Antigravity 数据源与口径
- **只读来源**：`~/.gemini/antigravity/brain/<uuid>/.system_generated/logs/transcript.jsonl` 与 WAL 模式 `conversation_summaries.db`。
- **统计公式**：
  - `总输入 = input_tokens + cache_read_tokens`
  - `总 Token = input_tokens + cache_read_tokens + output_tokens`
  - `缓存命中率 = cache_read_tokens / 总输入`
- **5h / 周额度**：完全基于本地时间戳滚动切分 5 小时活动窗口并按自然周聚合估算，结合历史自动峰值基准或用户手动校准，仅作本地用量感知参考，绝不请求任何远端配额接口。

### Qoder 数据源与三层本地估算
- **只读来源**：仅读取本地 `~/.qoder/projects/` 下的会话 JSONL 日志（含子智能体日志），**严禁读取** `~/.qoder/.auth` 凭据或破解加密配置。
- **三层估算优先级**（纯内存实时统计，绝不落盘正文）：
  1. **真实上报（Real）**：优先使用日志中官方直接记录的 `usage` Token 字段；
  2. **上下文窗口比例反推**：无官方 Token 字段时，依据上下文窗口占用比例估算；
  3. **纯内存字符加权估算**：按中文字符 `1.5 Token/字`、ASCII/代码 `0.25 Token/字符` 实时估算并立即丢弃原文，仅将数值写入本地缓存。
- **官方 Credits**：原生提取并累加模型消耗的官方 Credits 指标。

### 通用规则与隐私红线
- 所有日期统计与趋势图严格按**本机操作系统时区**切分；参考费用基于本地静态可自定义单价表离线估算。
- **零正文落盘**：绝不将任何用户提问、AI 回复或代码片段写入本地 SQLite、应用日志、界面或导出文件。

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

# 运行 Rust 后端全量集成测试
cd src-tauri && cargo test --tests

# 构建当前平台 Release 安装包
pnpm tauri build
```

---

## 分支与 PR 协作规范

本项目采用 **GitHub Flow + Conventional Branch**：
- `main` 为稳定主干分支；所有开发在独立分支完成（`feat/`、`fix/`、`docs/`、`chore/`、`refactor/`），通过 Pull Request（Squash and merge）合并。
- GitHub Actions 在每次 PR 自动运行前端构建与 Rust 集成测试（Windows / Ubuntu）；推送 `v*` 标签后自动编译、Ed25519 签名并正式发布 Windows / macOS / Linux 安装包与 `latest.json` 更新清单。
- 完整版本演进请查看 [CHANGELOG.md](CHANGELOG.md)。

---

## 开源协议与致敬

本项目采用 [MIT License](LICENSE) 开源。产品形态与本地优先理念受 [codex-usage-desktop](https://github.com/itvincent-git/codex-usage-desktop)（MIT）启发，为面向 Google Antigravity 与 Qoder 生态从零编写的独立实现。
