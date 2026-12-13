import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { save } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  BarChart3,
  Cpu,
  Download,
  FolderGit2,
  ListTree,
  RefreshCw,
  Settings,
  ShieldCheck,
} from "lucide-react";
import {
  api,
  BudgetPeriodStatus,
  BudgetStatusResponse,
  computePresetRange,
  DatePreset,
  ExportFormat,
  formatTokens,
  formatUsd,
  Granularity,
  ModelUsage,
  OverviewResponse,
  ProjectUsage,
  SessionRow,
  SettingsResponse,
  SyncSummary,
  toLocalDateStr,
} from "./types";
import { OverviewTab } from "./components/OverviewTab";
import { ProjectsTab } from "./components/ProjectsTab";
import { ModelsTab } from "./components/ModelsTab";
import { SessionsTab } from "./components/SessionsTab";
import { SettingsTab } from "./components/SettingsTab";

type TabId = "overview" | "projects" | "models" | "sessions" | "settings";

export default function App() {
  const [tab, setTab] = useState<TabId>("overview");
  const [preset, setPreset] = useState<DatePreset>("30d");
  const [customStart, setCustomStart] = useState<string>("");
  const [customEnd, setCustomEnd] = useState<string>("");
  const [granularity, setGranularity] = useState<Granularity>("day");
  const [sessionSearch, setSessionSearch] = useState("");
  const [sessionSort, setSessionSort] = useState<"time" | "tokens">("time");

  const [settingsRes, setSettingsRes] = useState<SettingsResponse | null>(null);
  const [syncInfo, setSyncInfo] = useState<SyncSummary | null>(null);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [projects, setProjects] = useState<ProjectUsage[]>([]);
  const [models, setModels] = useState<ModelUsage[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [budgetStatus, setBudgetStatus] = useState<BudgetStatusResponse | null>(
    null,
  );
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getRange = useCallback(() => {
    if (preset === "custom") {
      return {
        start: customStart || null,
        end: customEnd || null,
      };
    }
    return computePresetRange(preset);
  }, [preset, customStart, customEnd]);

  // 应用主题（跟随系统 / 浅色 / 深色）
  useEffect(() => {
    const theme = settingsRes?.settings.theme ?? "system";
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && mq.matches);
      document.documentElement.classList.toggle("dark", dark);
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [settingsRes?.settings.theme]);

  const fetchAllViews = useCallback(async () => {
    const { start, end } = getRange();
    try {
      const [ov, pr, mo, se, bg] = await Promise.all([
        api.getOverview(start, end, granularity),
        api.getProjectBreakdown(start, end),
        api.getModelBreakdown(start, end),
        api.getSessions(start, end, sessionSearch || null, sessionSort),
        api.getBudgetStatus(),
      ]);
      setOverview(ov);
      setProjects(pr);
      setModels(mo);
      setSessions(se);
      setBudgetStatus(bg);
      setError(null);
    } catch (e) {
      setError(`读取统计数据失败: ${String(e)}`);
    }
  }, [getRange, granularity, sessionSearch, sessionSort]);

  const handleExport = async (format: ExportFormat) => {
    setExportMenuOpen(false);
    setExportNotice(null);
    const { start, end } = getRange();
    const isMd = format === "markdown";
    const todayStr = toLocalDateStr(new Date());
    const defaultName = isMd
      ? `antigravity-usage-report-${todayStr}.md`
      : `antigravity-${format}-${todayStr}.csv`;
    try {
      const targetPath = await save({
        title: "导出用量统计报告",
        defaultPath: defaultName,
        filters: isMd
          ? [{ name: "Markdown 文档", extensions: ["md"] }]
          : [{ name: "CSV 表格 (Excel 兼容)", extensions: ["csv"] }],
      });
      if (!targetPath) return;
      const result = await api.exportReport(start, end, format, targetPath);
      setExportNotice(`已导出 ${result.rows} 条记录至 ${result.path}`);
    } catch (e) {
      setError(`导出报告失败: ${String(e)}`);
    }
  };

  const runSync = useCallback(
    async (forceRebuild = false) => {
      setLoading(true);
      setError(null);
      try {
        const s = await api.scanAndSync(forceRebuild);
        setSyncInfo(s);
        await fetchAllViews();
      } catch (e) {
        setError(`扫描本地日志失败: ${String(e)}`);
      } finally {
        setLoading(false);
      }
    },
    [fetchAllViews],
  );

  // 启动时加载设置并执行一次自动增量扫描
  useEffect(() => {
    (async () => {
      try {
        const res = await api.getSettings();
        setSettingsRes(res);
      } catch (e) {
        setError(`读取设置失败: ${String(e)}`);
      }
      await runSync(false);
    })();
    // 仅在首次挂载触发一次同步
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 监听后端文件实时同步事件（防抖触发或托盘手动刷新）
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<SyncSummary>("usage-synced", (event) => {
      setSyncInfo(event.payload);
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {
        // 非 Tauri 预览环境静默跳过
      });
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  // 筛选条件变化时直接查本地缓存库（无需重扫磁盘）
  useEffect(() => {
    if (syncInfo) {
      fetchAllViews();
    }
  }, [fetchAllViews, syncInfo]);

  const showEstimatedCost = settingsRes?.settings.showEstimatedCost ?? true;

  const navItems: { id: TabId; label: string; icon: typeof BarChart3 }[] = [
    { id: "overview", label: "总览看板", icon: BarChart3 },
    { id: "projects", label: "按项目", icon: FolderGit2 },
    { id: "models", label: "按模型", icon: Cpu },
    { id: "sessions", label: "会话明细", icon: ListTree },
    { id: "settings", label: "设置", icon: Settings },
  ];

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* 左侧导航栏 */}
      <aside className="w-56 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-between p-4">
        <div>
          <div className="px-2 mb-6">
            <div className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
              Antigravity Usage
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              纯本地离线 · 零风控
            </div>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition cursor-pointer ${
                    active
                      ? "bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 font-medium"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* 底部同步状态摘要 */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-400 space-y-1 px-2">
          {settingsRes?.settings.autoWatchEnabled && (
            <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 mb-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              后台实时监听中
            </div>
          )}
          {syncInfo ? (
            <>
              <div>
                已索引 {syncInfo.totalFiles} 个日志（{syncInfo.elapsedMs} ms）
              </div>
              <div>
                本次解析 {syncInfo.parsedFiles} · 跳过 {syncInfo.skippedFiles}
              </div>
              {syncInfo.skippedBadLines > 0 && (
                <div className="text-amber-500">
                  已容错跳过 {syncInfo.skippedBadLines} 条异常行
                </div>
              )}
            </>
          ) : (
            <div>正在初始化本地缓存...</div>
          )}
        </div>
      </aside>

      {/* 右侧主内容区 */}
      <main className="flex-1 flex flex-col min-w-0">
        {/* 顶部工具栏 */}
        <header className="sticky top-0 z-10 border-b border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-base font-semibold text-slate-900 dark:text-white">
            {navItems.find((n) => n.id === tab)?.label}
          </h1>

          <div className="flex flex-wrap items-center gap-2.5">
            {tab !== "settings" && (
              <>
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/60">
                  {(
                    [
                      ["today", "今日"],
                      ["7d", "近 7 天"],
                      ["30d", "近 30 天"],
                      ["all", "全部"],
                      ["custom", "自定义"],
                    ] as [DatePreset, string][]
                  ).map(([p, label]) => (
                    <button
                      key={p}
                      onClick={() => setPreset(p)}
                      className={`px-2.5 py-1 text-xs rounded-md transition cursor-pointer ${
                        preset === p
                          ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white font-medium shadow-xs"
                          : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {preset === "custom" && (
                  <div className="flex items-center gap-1.5 text-xs">
                    <input
                      type="date"
                      value={customStart}
                      onChange={(e) => setCustomStart(e.target.value)}
                      className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                    <span className="text-slate-400">至</span>
                    <input
                      type="date"
                      value={customEnd}
                      onChange={(e) => setCustomEnd(e.target.value)}
                      className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                )}
              </>
            )}

            {tab !== "settings" && (
              <div className="relative">
                <button
                  onClick={() => setExportMenuOpen((v) => !v)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  导出报告
                </button>
                {exportMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-48 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1 z-20 text-xs">
                    <button
                      onClick={() => handleExport("markdown")}
                      className="w-full text-left px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Markdown 完整报告 (.md)
                    </button>
                    <button
                      onClick={() => handleExport("csv-sessions")}
                      className="w-full text-left px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      会话明细 CSV (.csv)
                    </button>
                    <button
                      onClick={() => handleExport("csv-projects")}
                      className="w-full text-left px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      项目汇总 CSV (.csv)
                    </button>
                    <button
                      onClick={() => handleExport("csv-models")}
                      className="w-full text-left px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      模型汇总 CSV (.csv)
                    </button>
                  </div>
                )}
              </div>
            )}

            <button
              disabled={loading}
              onClick={() => runSync(false)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              {loading ? "扫描中..." : "刷新"}
            </button>
          </div>
        </header>

        {/* 内容滚动区 */}
        <div className="flex-1 p-6 overflow-y-auto">
          {error && (
            <div className="mb-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {exportNotice && (
            <div className="mb-4 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
              <span className="truncate">{exportNotice}</span>
              <button
                onClick={() => setExportNotice(null)}
                className="shrink-0 underline cursor-pointer"
              >
                关闭
              </button>
            </div>
          )}

          {budgetStatus &&
            ([
              ["每日", budgetStatus.daily],
              ["每月", budgetStatus.monthly],
            ] as [string, BudgetPeriodStatus][])
              .filter(([, item]) => item.enabled && item.level !== "normal")
              .map(([label, item]) => {
                const exceeded = item.level === "exceeded";
                const pct = Math.round(item.ratio * 100);
                const usedText =
                  item.metric === "cost"
                    ? formatUsd(item.used)
                    : `${formatTokens(Math.round(item.used))} Tokens`;
                const limitText =
                  item.metric === "cost"
                    ? formatUsd(item.limit)
                    : `${formatTokens(Math.round(item.limit))} Tokens`;
                return (
                  <div
                    key={label}
                    className={`mb-4 rounded-xl border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
                      exceeded
                        ? "border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300"
                        : "border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        {label}预算（{item.periodKey}）
                        {exceeded ? "已超限" : "接近上限"}：{usedText} /{" "}
                        {limitText}（{pct}%）
                      </span>
                    </div>
                    <button
                      onClick={() => setTab("settings")}
                      className="underline font-medium cursor-pointer"
                    >
                      调整预算
                    </button>
                  </div>
                );
              })}

          {tab === "overview" && (
            <OverviewTab
              data={overview}
              granularity={granularity}
              onGranularityChange={setGranularity}
              showEstimatedCost={showEstimatedCost}
            />
          )}
          {tab === "projects" && (
            <ProjectsTab
              projects={projects}
              showEstimatedCost={showEstimatedCost}
            />
          )}
          {tab === "models" && (
            <ModelsTab
              models={models}
              showEstimatedCost={showEstimatedCost}
              onGoSettings={() => setTab("settings")}
            />
          )}
          {tab === "sessions" && (
            <SessionsTab
              sessions={sessions}
              search={sessionSearch}
              onSearchChange={setSessionSearch}
              sortBy={sessionSort}
              onSortByChange={setSessionSort}
              showEstimatedCost={showEstimatedCost}
            />
          )}
          {tab === "settings" && (
            <SettingsTab
              settingsRes={settingsRes}
              onSaved={async (res, resyncNeeded) => {
                setSettingsRes(res);
                if (resyncNeeded) {
                  await runSync(true);
                } else {
                  await fetchAllViews();
                }
              }}
              onForceRebuild={() => runSync(true)}
            />
          )}
        </div>
      </main>
    </div>
  );
}
