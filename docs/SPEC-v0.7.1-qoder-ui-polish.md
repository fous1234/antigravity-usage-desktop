# SPEC: Qoder 端前端界面 v0.6 Bento 视觉体系全面升级（并入 v0.7.1）

## Problem Statement

当前 Antigravity 端已经演进至 v0.6 的统一 Bento 视觉体系（`.bento-card` 质感卡片、顶部 Hero Bento 双栏布局、带迷你趋势折线 Sparkline 的 KPI 子卡、支持柱状图/面积图切换与柔和低饱和渐变的趋势图、厚环 Donut / 排行条双形态可视化、以及精致的按日分组会话卡片流）；而新接入的 Qoder 端 3 个页面（总览、项目与模型、会话明细）仍停留在早期朴素边框卡片与单一硬色柱状图风格，导致用户在 `[Antigravity | Qoder]` 之间切换时产生明显视觉割裂感，图表表现力与信息密度落后于 Antigravity 端。

## Solution

在**零后端接口变动**的前提下，对 Qoder 端全部 3 个页面进行纯前端视觉与交互组件升级，1:1 对齐 Antigravity v0.6 的 `.bento-card` 极克制黑白灰 + 低饱和语义色设计语言，同时充分保留并突出 Qoder 特有的「真实 Token + `~估算` 拆分」「官方 Credits 积分」「模型渠道模式标签（阿里云 TokenPlan / 免费 / 官方路由 / 自定义 / 待标注 UUID）」等专属信息维度。本次升级直接并入当前 `v0.7.1` 分支（`fix/qoder-all-models-and-credits`），完成验收后统一 `/pr` 合并发版。

## User Stories

1. 作为同时使用 Antigravity 与 Qoder 的开发者，我希望在左侧 `[Antigravity | Qoder]` 间切换时，两端的卡片圆角、边框质感、图标胶囊与低饱和配色完全一致，从而获得浑然一体的桌面端体验。
2. 作为 Qoder 用户，我希望 Qoder 总览页顶部采用与 Antigravity 同款的 Hero Bento 双栏容器，左侧以 2×2 展示带 Sparkline 迷你趋势折线的 4 张核心 KPI 卡片，右侧展示「Qoder 数据构成与估算侧卡」，一眼看清总 Token、官方 Credits、缓存命中率、估算费用/输出以及真实 vs `~估算` 占比。
3. 作为 Qoder 用户，我希望在右侧数据构成侧卡中有一键跳转「设置」标注 UUID 模型别名与模式的按钮，方便快速完善自定义标注。
4. 作为 Qoder 用户，我希望 Qoder 总览页的「Token 构成占比条」与 Antigravity 端使用同一套低饱和语义色（缓存读取深炭灰 / 新增输入天蓝 / 输出青绿），消除两端色板冲突。
5. 作为 Qoder 用户，我希望 Qoder 总览页的消耗趋势图支持与 Antigravity 同款的 **`[柱状图 | 面积图]`** 形态切换、渐变填充与底部图例，同时保留 **`[按 Token | 按调用次数]`** 指标切换，且任意组合切换均能稳定渲染柱子/曲线与 Y 轴刻度。
6. 作为 Qoder 用户，我希望 Qoder 总览页底部的「高消耗项目」与「高消耗模型」速览卡片升级为 `.bento-card` 质感，展示占比细条、模型模式胶囊与 `~估算` 标识。
7. 作为 Qoder 用户，我希望 Qoder「项目与模型」页采用 `.bento-card` 容器，并支持与 Antigravity 模型页同款的 **`[占比环形图 | 排行条]`** 可视化切换，以及支持多列点击排序的现代数据表。
8. 作为 Qoder 用户，我希望 Qoder「会话明细」页的筛选条与按日分组卡片流完全对齐 Antigravity v0.6 风格，包含 `.bento-card` 筛选栏、单日折叠汇总头、每条会话的彩色 Token 构成细条、右侧 Credits / `~估算` 胶囊标签、子智能体展开与点击打开时间线抽屉。
9. 作为深色模式与英文界面用户，我希望 Qoder 端升级后的全部卡片、Sparkline、面积图渐变、Tooltip 气泡与时间线抽屉在浅色/深色模式及简体中文/English 下均具备高对比度与完整本地化文案。

## Implementation Decisions

1. **零后端与零协议变更**：
   - 本次改造完全限定在前端展示层，不修改任何 Rust 代码、SQLite 表结构或 Tauri Command 签名。
2. **统一 `.bento-card` 视觉体系与低饱和色板**：
   - Qoder 3 个页面全面替换旧式 `rounded-2xl border` 容器为 Antigravity v0.6 的 `.bento-card` 类与统一的图标圆角底色（`zinc` / `teal` / `sky` / `amber`）。
   - Token 构成与趋势图统一采用 Antigravity v0.6 低饱和语义色板（缓存读取 `#18181b` / 深色 `#e4e4e7` 或 `#0d9488`、新增输入 `#0284c7`、输出 `#0d9488` / `#6366f1`，调用次数 `#6366f1`），保证深浅色下均清爽耐看。
3. **Qoder 总览页（Hero Bento + 双维趋势图）**：
   - **顶部 Hero Bento 容器**：采用 `grid-cols-1 lg:grid-cols-[minmax(0,1fr)_17rem]` 与 Antigravity `OverviewTab` 1:1 对齐：
     - 左侧 2×2 Sparkline KPI 卡片：总 Token（带 `~估算` 角标与按日总量迷你曲线）、官方 Credits（琥珀色调与按日趋势）、缓存命中率（青绿色调与按日缓存率曲线）、参考估算费用或输出 Token（随 `showEstimatedCost` 联动）。
     - 右侧「Qoder 数据构成与估算侧卡」：展示真实上报 Token vs 本地估算 Token 的双色进度条与具体占比、主会话与子智能体计数、活跃天数，底部配全宽主色胶囊按钮「管理模型别名与目录」直达设置页。
   - **趋势图升级**：在标题栏右侧同时提供 `[按 Token | 按调用次数]` 与 `[柱状图 | 面积图]` 两组胶囊切换器；渲染 `<BarChart>` / `<AreaChart>` 时严格保持各 `<Bar>` / `<Area>` 为图表直接子节点（严禁使用 React Fragment `<>...</>` 包裹），并附 `key={`${trendMode}-${chartMode}`}` 与 `<Legend />` 图例，彻底杜绝 Recharts 空图问题。
4. **Qoder 项目与模型页（双视角 + 双可视化）**：
   - 顶层可视化卡片升级为 `.bento-card`，保留 `[按项目 | 按模型]` 维度切换的同时新增 `[占比环形图 | 排行条]` 可视化切换，采用与 Antigravity 模型页一致的厚环 Donut + 右侧图例明细（或横向梯度排行条）布局。
   - 下方明细表格升级为 `.bento-card`，保留多列排序、模型模式胶囊、`~估算` 角标与 Credits 列，表头与行高对齐 Antigravity 表格规范。
5. **Qoder 会话明细页（v0.6 按日分组卡片流）**：
   - 筛选栏升级为 `.bento-card` 紧凑布局。
   - 按日分组容器采用 `.bento-card` + 单日汇总头（日期、会话数、单日总 Token、Credits、展开/收起箭头）；单条会话卡片内嵌彩色 Token 构成细条（缓存/输入/输出）、主模型与模式胶囊、子智能体折叠区以及点击呼出的时间线抽屉（深浅色对比度统一优化）。
6. **国际化与主题适配**：
   - 补充极少量新增 UI 文本的简体中文与 English 词条（如右侧侧卡标题、面积图/柱状图切换、环形图/排行条切换复用已有 key），严禁出现裸 i18n key 或硬编码单语文案。
7. **版本与分支策略**：
   - 直接在当前 `fix/qoder-all-models-and-credits`（`v0.7.1`）分支开发，完成后复测前端构建与 UI 回归，统一发 `/pr` 合并发版。

## Testing Decisions

- **构建与静态类型验证**：执行 `pnpm build`（`tsc && vite build`），要求 0 TypeScript errors、0 构建错误。
- **前端行为与视觉回归（通过 Chrome CDP 无头联调复验）**：
  - 验证 Qoder 总览 Hero Bento 4 张 Sparkline KPI 卡与右侧估算构成侧卡渲染完整、无 `NaN`/裸 key；
  - 验证 Qoder 趋势图在 4 种组合（`按 Token + 柱状图`、`按 Token + 面积图`、`按调用次数 + 柱状图`、`按调用次数 + 面积图`）下均实际渲染出 SVG 柱子/面积路径与 Y 轴刻度；
  - 验证 Qoder「项目与模型」页 `[按项目 | 按模型]` 与 `[占比环形图 | 排行条]` 切换正常；
  - 验证 Qoder「会话明细」页按日分组折叠、子智能体展开与时间线抽屉打开关闭正常；
  - 验证浅色/深色模式与简体中文/English 双语切换正常，且全程 `CONSOLE_ERRORS = 0`、`PAGE_ERRORS = 0`。

## Out of Scope

- 不修改任何 Rust 后端代码、SQLite 表结构、Tauri Command 或 Antigravity 端现有 5 个页面。
- 不修改设置页功能逻辑，也不涉及品牌 Logo 替换（保留在 `SPEC-v0.4.1.md` 独立迭代）。
- 不新增 Qoder 5 小时/周预算限额功能。

## Further Notes

- 计划书确认后将直接修改 Qoder 端 3 个前端组件与少量 i18n 词条，修改完成后本地 `pnpm tauri dev` 窗口会自动热更新，你可以第一时间直观对比 Antigravity 与 Qoder 两端视觉一致性。
