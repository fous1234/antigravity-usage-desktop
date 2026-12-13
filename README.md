# Antigravity Usage Desktop

纯本地离线、零账号风控的 **Google Antigravity** Token 用量统计桌面应用（基于 Tauri v2 + Rust + React + TypeScript）。

## 核心特性

- **100% 纯本地离线 · 零风控**：仅以只读方式解析本地 `transcript.jsonl` 与 WAL 模式 `conversation_summaries.db`，不发起任何网络请求，不读取 Google 账号凭据或登录态。
- **增量扫描与秒级启动**：在应用独立数据目录维护轻量 SQLite 缓存，仅重解析新增或变动的日志文件。
- **多智能体与侧边追问折叠**：自动将子智能体与侧边追问归属到根主会话，支持一键展开查看明细。
- **四维统计看板**：总览看板（日/周/月趋势与缓存命中率）、按项目/工作区排行、按模型分布、会话明细搜索与排序。
- **按本机时区切分与可自定义静态单价**：日期归属严格按本地时区，参考费用估算可开关且支持在设置页自定义单价。

## 本地开发与构建

```bash
# 安装前端依赖
pnpm install

# 启动开发环境
pnpm tauri dev

# 运行 Rust 集成测试
cd src-tauri && cargo test

# 构建 Windows 生产安装包
pnpm tauri build
```

## 致敬与开源协议

- 灵感参考：[itvincent-git/codex-usage-desktop](https://github.com/itvincent-git/codex-usage-desktop)（MIT License），本项目为面向 Google Antigravity 本地日志生态从零编写的独立实现。
- 本项目采用 [MIT License](./LICENSE) 开源。
