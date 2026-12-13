# Antigravity Usage Desktop — v0.4.1 窗口首屏体验修复与品牌 Logo 矩阵计划书（Spec）

> 状态：需求、品牌故事、3×3 视觉矩阵与分阶段执行策略已全部对齐（`ready-for-agent`）  
> 目标版本：`v0.4.1`（阶段 1 立即修复窗口与一屏布局；阶段 2 待绘图配额恢复后按 3×3 提示词矩阵生成候选 Logo 并择优替换）  
> 开源协议：MIT License  
> 远程仓库：`fous1234/antigravity-usage-desktop`（GitHub Public）

---

## 问题陈述（Problem Statement）

`v0.4.0` 上线现代黑白灰 Bento 界面后，视觉质感已获认可，但在 Windows 桌面实机使用中暴露出两个可快速根治的体验痛点：

1. **首屏默认窗口下首页布局发生折行裁切**：
   - 应用默认启动窗口为 `1200 × 800` 且未居中，而总览页 Hero Bento 卡片的左右分栏响应式断点设为 `xl`（`1280px`）。导致每次打开应用时，右侧「今日与预算状态」面板被挤落至下方，首屏被纵向撑爆、底部操作按钮被裁切，用户必须手动拖拽拉大窗口才能正常浏览；同时左侧导航栏底部同步摘要在紧凑高度下易贴边。
2. **品牌应用图标尚缺独特故事感与任务栏强区分度**：
   - 现有默认图标风格普通，缺乏品牌记忆点；若采用与 Google Antigravity 相近的白底彩虹色，在 Windows 任务栏并排停靠时难以一眼区分。需要围绕统一的品牌故事、采用**纯图形无字母**与**非彩虹专属配色**，建立可复用的 3×3 提示词矩阵，待绘图配额恢复后系统化产出候选并择优落地。

---

## 解决方案（Solution）

拆分为两个独立、互不阻塞的阶段按 GitHub Flow + PR 顺序落地：

- **阶段 1（立即执行 — 分支 `fix/window-size-and-hero-layout` → 发布 `v0.4.1`）**：
  - 将总览页 Hero Bento 左右分栏断点由 `xl` 下调至 `lg`（`1024px`），并收紧右侧栏宽度，确保默认打开窗口即一屏左右并排完整呈现；
  - 将默认启动窗口尺寸调整为 `1320 × 840` 并开启居中启动（`center: true`），同时保持小屏兼容下限；
  - 为左侧导航栏增加溢出滚动保护与底部留白，避免同步状态文字贴边裁切；
  - 统一升版至 `0.4.1`，走 PR（Squash and merge）合入 `main`，打标签并完成本机签名打包，同时清理桌面临时候选目录。
- **阶段 2（配额恢复后执行 — 分支 `feat/brand-logo-refresh`）**：
  - 基于本计划书内置的 **3 意象 × 3 配色 = 9 组无字母纯图形提示词矩阵**，批量生成高辨识度原创 Logo 候选供用户挑选；
  - 选定后执行自动去外底透明圆角裁切，生成全平台原生图标集（`.ico` / `.icns` / 多尺寸 `.png`），并同步替换应用左上角品牌徽标，走独立 PR 合并交付。

---

## 用户故事（User Stories）

1. 作为 Windows 桌面端用户，我希望双击打开应用时窗口自动居中且尺寸舒展，无需每次手动拖拽边框即可一屏看清总览核心内容。
2. 作为查看总览看板的用户，我希望在默认窗口宽度下，左侧 4 张 Sparkline KPI 子卡与右侧「今日与预算状态」面板直接左右并排展示，且底部「预算设置」按钮与下方 Token 结构条自然可见不被截断。
3. 作为在笔记本或高 DPI 缩放屏幕上使用本工具的用户，我希望窗口在缩小时依然优雅回落为单列，且左侧导航栏底部同步状态摘要不会贴边或被窗口底部裁切。
4. 作为在 Windows 任务栏同时停靠 Google Antigravity 与本应用的开发者，我希望本应用拥有独一无二、不含字母、且色彩彻底区别于彩虹渐变的纯图形 Logo，以便在 0.1 秒内准确区分“创作工具”与“本地用量观察者”。
5. 作为产品所有者，我希望在 AI 绘图配额冷却恢复后，能够直接依据本计划书中沉淀好的 3×3 提示词矩阵（覆盖 3 种意象与 3 种专属配色）一键批量生图并对比筛选，无需重新构思创意与文案。
6. 作为选定最终 Logo 的维护者，我希望系统能自动去除外围展示底色、输出透明圆角高清图标，并同步更新 Windows 任务栏/安装包图标、托盘图标及应用界面左上角品牌徽标，实现全链路视觉统一。

---

## 实现决策（Implementation Decisions）

### 1. 阶段 1：窗口默认尺寸与首屏一屏并排修复（`fix/window-size-and-hero-layout`）
- **窗口配置调整**：
  - 主窗口默认尺寸由 `1200 × 800` 调整为 `1320 × 840`，开启 `center: true` 自动居中显示；保留 `minWidth: 960` 与 `minHeight: 640` 以兼容较小分辨率屏幕。
- **总览页 Hero Bento 断点与比例微调**：
  - Hero 主容器的左右分栏断点从 `xl`（`1280px`）下调至 `lg`（`1024px`），右侧「今日与预算状态」栏宽收敛至 `17rem`，并适当精简内边距与子卡最小高度，使默认 `1320 × 840` 窗口下首屏即可同时看到完整 Hero 卡、Token 结构条与趋势图头部。
- **侧边栏高度与滚动保护**：
  - 左侧导航区主菜单容器支持纵向自适应滚动（`overflow-y-auto`），底部同步摘要区增加合适下边距与 `shrink-0`，彻底杜绝低高度下文字贴边裁切。
- **版本号同步**：
  - 三端配置与应用内版本显示统一升至 `0.4.1`，并清理桌面之前遗留的临时候选图标文件夹。

### 2. 阶段 2：品牌故事与 3×3 排列组合 Logo 提示词矩阵（`feat/brand-logo-refresh`）

#### 品牌故事：《零重力下的本地观察者 / The Weightless Observer》
在 Google Antigravity 中协作时，海量 Token 如同无形无重的星尘在后台涌动。**Antigravity Usage Desktop** 是一枚静静悬浮在桌面的**本地只读精密仪器**：不碰云端账号、不窥探对话正文，只把不可见的 Token 流动折射为克制清晰的刻度；与白底彩虹的 Antigravity 并肩时，以沉稳、理性的纯图形秩序感实现 0.1 秒任务栏辨识。

#### 全局视觉约束（全部 9 组通用）
- **零字母 / 零文字**：严禁出现 `A`、`AG` 或任何字母数字；
- **严禁彩虹色**：彻底避开白底红黄绿蓝多色渐变，确保与 Antigravity 原图标强区分；
- **小尺寸可读性**：大轮廓几何造型、高对比度、无细碎杂线，确保在 `16×16` / `32×32` 任务栏下依然锐利清晰；
- **画布标准**：`1024×1024` 现代桌面 App 圆角方形图标（Squircle），无水印。

#### 3 意象 × 3 配色 = 9 组完整生图提示词矩阵

| 编号 | 意象 × 配色 | 视觉核心特征 | 可直接执行的标准生图提示词（English Prompt） |
| :--- | :--- | :--- | :--- |
| **M1 (A×A)** | **反重力悬浮沙漏** × **曜石黑 + 琥珀金** *(首推)* | 深炭曜石底 + 象牙白双锥沙漏 + 3 颗琥珀金光粒**向上**穿过中颈 | `A minimalist 1024x1024 desktop app icon for a local developer telemetry tool. Matte obsidian-charcoal (#16171A) squircle tile with subtle top highlight. Centered is a sculptural zero-gravity hourglass formed by two floating geometric cones in brushed ivory-white, with three luminous warm amber-gold (#F59E0B) energy particles floating UPWARD through the narrow center neck, defying gravity. Swiss Braun/Linear industrial craftsmanship, pure abstract icon, zero letters, zero text, zero rainbow colors, razor-sharp at 32x32 taskbar size.` |
| **M2 (A×B)** | **反重力悬浮沙漏** × **午夜蓝 + 冰青微光** | 深海午夜蓝底 + 银白双锥沙漏 + 冰青色光粒向上飘浮 | `A minimalist 1024x1024 desktop app icon for a local telemetry tool. Deep midnight navy-blue (#0F172A) squircle tile with subtle specular rim. Centered is a sleek floating zero-gravity hourglass formed by two geometric prisms in crisp silver-white, with three glowing glacial-cyan (#22D3EE) and mint particles drifting UPWARD through the center neck. Clean modern scientific instrument style, pure abstract geometry, zero letters, zero text, zero rainbow colors, crisp silhouette at 32x32 size.` |
| **M3 (A×C)** | **反重力悬浮沙漏** × **暖陶土橙 + 纯白** | 复古暖陶土赤橙底 + 极简纯白双锥沙漏 + 向上悬浮白光点 | `A minimalist 1024x1024 desktop app icon in warm editorial modern style. Matte warm terracotta-clay (#D4653F) squircle tile. Centered is a bold, clean pure-ivory (#FAF7F0) abstract zero-gravity hourglass made of two floating geometric triangles/cones with three crisp ivory dots rising UPWARD from the bottom cone into the top cone. Flat-3D tactile precision, instantly eye-catching in taskbar, zero letters, zero text, zero rainbow colors, ultra-legible at 32x32 size.` |
| **M4 (B×A)** | **精密星象刻度环** × **曜石黑 + 琥珀金** | 深炭曜石底 + 倾斜双轨精密刻度环 + 悬浮琥珀金核心 | `A minimalist 1024x1024 desktop app icon for a local monitoring instrument. Matte obsidian-charcoal (#16171A) squircle tile. Centered is a sleek tilted astronomical gyroscope / precision orbital gauge with two intersecting clean ivory-white and brushed-brass rings featuring subtle minimal meter ticks, cradling a luminous warm amber-gold (#F59E0B) levitating core sphere. Luxury mechanical watch / Linear tool aesthetic, pure abstract symbol, zero letters, zero text, zero rainbow colors, clear at 32x32 size.` |
| **M5 (B×B)** | **精密星象刻度环** × **午夜蓝 + 冰青微光** | 深海午夜蓝底 + 冰青精密雷达轨道环 + 发光悬浮核 | `A minimalist 1024x1024 desktop app icon for a local usage monitor. Deep midnight navy (#0F172A) squircle tile. Centered is an iconic tilted precision orbital ring / gyroscope in frosted silver and luminous cyan-teal (#14B8A6) with clean subtle measurement ticks around a weightless glowing cyan core orb. Calm high-precision aerospace telemetry aesthetic, pure geometry, zero letters, zero text, zero rainbow colors, sharp at 32x32 taskbar size.` |
| **M6 (B×C)** | **精密星象刻度环** × **暖陶土橙 + 纯白** | 暖陶土赤橙底 + 纯白交错陀螺仪圆环 + 悬浮白核 | `A minimalist 1024x1024 desktop app icon in warm retro-modern aesthetic. Rich warm terracotta (#D4653F) squircle tile. Centered is a bold, simplified pure-ivory (#FAF7F0) astronomical gyroscope / tilted orbital meter ring with a few clean bold tick notches surrounding a floating central ivory orb. High contrast, crisp graphic simplicity, unmistakable on Windows taskbar, zero letters, zero text, zero rainbow colors, legible at 32x32 size.` |
| **M7 (C×A)** | **失重几何天平折翼** × **曜石黑 + 琥珀金** | 深炭曜石底 + 象牙白几何折面轻盈羽翼 + 琥珀金平衡支点 | `A minimalist 1024x1024 desktop app icon representing weightless balance and cost telemetry. Matte obsidian-charcoal (#16171A) squircle tile. Centered is an abstract levitating origami balance / geometric twin-wing chevron crafted in crisp brushed ivory-white facets, hovering weightlessly above a single luminous warm amber-gold (#F59E0B) fulcrum dot. Refined architectural minimalism, zero letters, zero text, zero rainbow colors, sharp silhouette at 32x32 size.` |
| **M8 (C×B)** | **失重几何天平折翼** × **午夜蓝 + 冰青微光** | 深海午夜蓝底 + 银白/冰青几何平衡折翼 + 悬浮支点 | `A minimalist 1024x1024 desktop app icon representing lightweight local analytics. Deep midnight navy (#0F172A) squircle tile. Centered is a sleek levitating geometric balance beam / folded twin-wing form in silver-white and translucent ice-cyan (#38BDF8), floating effortlessly above a crisp glowing teal equilibrium dot. Modern developer-tool elegance, pure abstract geometry, zero letters, zero text, zero rainbow colors, crisp at 32x32 size.` |
| **M9 (C×C)** | **失重几何天平折翼** × **暖陶土橙 + 纯白** | 暖陶土赤橙底 + 纯白雕塑感折面羽翼天平 + 悬浮支点 | `A minimalist 1024x1024 desktop app icon in warm Scandinavian editorial style. Warm terracotta-orange (#D4653F) squircle tile. Centered is a bold, clean pure-ivory (#FAF7F0) levitating geometric balance / minimalist origami twin-wing emblem suspended above a crisp ivory fulcrum point. High-contrast sculptural simplicity, warm distinctive taskbar identity, zero letters, zero text, zero rainbow colors, ultra-clear at 32x32 size.` |

#### 阶段 2 图标选定后的工程替换流程
1. 用户从 9 组生成图中选定最终 1 张（支持任选其一或微调后确认）；
2. 对选定源图做精准裁切与透明圆角 PNG 掩膜处理（`1024×1024` 透明底，杜绝白边）；
3. 使用 Tauri 官方图标生成命令产出全套跨平台图标资产（Windows `.ico`、macOS `.icns`、托盘及多分辨率 `.png`）；
4. 同步将应用前端左上角品牌方块徽标替换为同一套图标资源，确保任务栏、托盘、安装包与窗口内品牌形象 100% 统一。

---

## 测试决策（Testing Decisions）

- **测试原则**：只测外部可观测行为与构建产物完整性，不针对内部 CSS 细节写脆弱断言；复用现有测试接缝。
- **阶段 1 验证接缝**：
  - 前端 TypeScript 类型检查与生产构建（`pnpm build`）0 错误通过；
  - Rust 后端全量集成测试（`cargo test --test service_integration`）持续全绿（10 passed, 0 failed）；
  - 本机签名打包产出 `0.4.1` 绿色直启版与 NSIS 安装包，实机验证默认启动窗口居中、首页左右并排无截断、侧栏底部同步信息无贴边裁切。
- **阶段 2 验证接缝**：
  - 核验新生成的 `.ico` / `.icns` / 多尺寸 `.png` 完整且外围透明无白边；
  - 核验重新打包后的桌面端在 Windows 任务栏（32px）、系统托盘（16px）及应用左上角徽标显示清晰锐利，并与 Google Antigravity 原图标一眼区分。

---

## 范围之外（Out of Scope）

- 不改动任何后端统计口径、数据库表结构或隐私安全边界；
- 不重构 `v0.4.0` 已获用户认可的黑白灰 Bento 卡片视觉与 Sparkline/Donut 图表设计；
- 阶段 1 不强行等待 AI 绘图配额冷却结束，先交付窗口与布局修复；阶段 2 仅在配额恢复并由用户挑中最终 Logo 后实施。

---

## 补充说明（Further Notes）

- 桌面上前两轮生成的临时候选文件夹 `antigravity-logo-candidates` 将在阶段 1 执行时顺手清理，保持桌面整洁；待阶段 2 配额恢复后，按本计划书的 M1–M9 矩阵重新生成并集中存放供挑选。
