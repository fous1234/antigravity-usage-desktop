import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import pkg from "../package.json";
import { save } from "@tauri-apps/plugin-dialog";
import { check, Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import {
  AlertTriangle,
  ArrowUpCircle,
  BarChart3,
  CalendarDays,
  Cpu,
  Download,
  FolderGit2,
  ListTree,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import {
  AgentSource,
  api,
  AppLanguage,
  BillingPeriod,
  BillingSummaryResponse,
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
  QoderBreakdownResponse,
  QoderOverviewResponse,
  QoderSessionsResponse,
  QoderSyncSummary,
  QuotaSummaryResponse,
  SessionRow,
  SettingsResponse,
  SyncSummary,
  toLocalDateStr,
} from "./types";
import { I18nProvider, normalizeLanguage, useI18n } from "./i18n";
import { OverviewTab } from "./components/OverviewTab";
import { BillingTab } from "./components/BillingTab";
import { ProjectsTab } from "./components/ProjectsTab";
import { ModelsTab } from "./components/ModelsTab";
import { SessionsTab } from "./components/SessionsTab";
import { SessionDetailDrawer } from "./components/SessionDetailDrawer";
import { SettingsTab } from "./components/SettingsTab";
import { QoderOverviewTab } from "./components/QoderOverviewTab";
import { QoderBreakdownTab } from "./components/QoderBreakdownTab";
import { QoderSessionsTab } from "./components/QoderSessionsTab";
import { DateRangePopover } from "./components/DateRangePopover";

type TabId =
  | "overview"
  | "billing"
  | "projects"
  | "models"
  | "sessions"
  | "qoder-overview"
  | "qoder-breakdown"
  | "qoder-sessions"
  | "settings";

export default function App() {
  const [settingsRes, setSettingsRes] = useState<SettingsResponse | null>(null);
  const [previewLang, setPreviewLang] = useState<AppLanguage | null>(null);

  const activeLang: AppLanguage =
    previewLang ?? normalizeLanguage(settingsRes?.settings.language);

  return (
    <I18nProvider lang={activeLang}>
      <AppShell
        settingsRes={settingsRes}
        setSettingsRes={setSettingsRes}
        onPreviewLang={setPreviewLang}
      />
    </I18nProvider>
  );
}

function AppShell({
  settingsRes,
  setSettingsRes,
  onPreviewLang,
}: {
  settingsRes: SettingsResponse | null;
  setSettingsRes: (res: SettingsResponse) => void;
  onPreviewLang: (lang: AppLanguage | null) => void;
}) {
  const { lang, t } = useI18n();
  const [activeAgent, setActiveAgent] = useState<AgentSource>(() => {
    try {
      return localStorage.getItem("ag_active_agent") === "qoder"
        ? "qoder"
        : "antigravity";
    } catch {
      return "antigravity";
    }
  });
  const [tab, setTab] = useState<TabId>(() =>
    activeAgent === "qoder" ? "qoder-overview" : "overview",
  );
  const [preset, setPreset] = useState<DatePreset>("30d");
  const [customStart, setCustomStart] = useState<string>("");
  const [customEnd, setCustomEnd] = useState<string>("");
  const [granularity, setGranularity] = useState<Granularity>("day");
  const [billingPeriod, setBillingPeriod] = useState<BillingPeriod>("day");
  const [sessionSearch, setSessionSearch] = useState("");
  const [sessionSort, setSessionSort] = useState<"time" | "tokens">("time");

  const [syncInfo, setSyncInfo] = useState<SyncSummary | null>(null);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [billing, setBilling] = useState<BillingSummaryResponse | null>(null);
  const [projects, setProjects] = useState<ProjectUsage[]>([]);
  const [models, setModels] = useState<ModelUsage[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [budgetStatus, setBudgetStatus] = useState<BudgetStatusResponse | null>(
    null,
  );
  const [quotaSummary, setQuotaSummary] = useState<QuotaSummaryResponse | null>(
    null,
  );
  // Qoder 独立状态（与 Antigravity 物理隔离）
  const [qoderSyncInfo, setQoderSyncInfo] = useState<QoderSyncSummary | null>(null);
  const [qoderOverview, setQoderOverview] = useState<QoderOverviewResponse | null>(null);
  const [qoderBreakdown, setQoderBreakdown] = useState<QoderBreakdownResponse | null>(null);
  const [qoderSessions, setQoderSessions] = useState<QoderSessionsResponse | null>(null);
  const [qoderProjectFilter, setQoderProjectFilter] = useState("");
  const [qoderModelFilter, setQoderModelFilter] = useState("");
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [datePopoverOpen, setDatePopoverOpen] = useState(false);
  const datePickerContainerRef = useRef<HTMLDivElement>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("ag_sidebar_collapsed") === "1";
    } catch {
      return false;
    }
  });
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [drawerSessionId, setDrawerSessionId] = useState<string | null>(null);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("ag_sidebar_collapsed", next ? "1" : "0");
      } catch {
        // 忽略无存储权限环境
      }
      return next;
    });
  };

  // 软件自动更新状态（仅向本仓库 GitHub Releases 拉取带签名的 latest.json）
  const [pendingUpdate, setPendingUpdate] = useState<Update | null>(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateInstalling, setUpdateInstalling] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<number | null>(null);
  const [updateStatusMsg, setUpdateStatusMsg] = useState<string | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const startupUpdateCheckedRef = useRef(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [themePreview, setThemePreview] = useState<string | null>(null);
  const [isDarkActive, setIsDarkActive] = useState(false);

  const getRange = useCallback(() => {
    if (preset === "custom") {
      return {
        start: customStart || null,
        end: customEnd || null,
      };
    }
    return computePresetRange(preset);
  }, [preset, customStart, customEnd]);

  // 应用主题（跟随系统 / 浅色 / 深色，支持设置页与顶栏即时切换）
  useEffect(() => {
    const theme = themePreview ?? settingsRes?.settings.theme ?? "system";
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && mq.matches);
      document.documentElement.classList.toggle("dark", dark);
      setIsDarkActive(dark);
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [themePreview, settingsRes?.settings.theme]);

  const handleQuickToggleTheme = useCallback(async () => {
    const nextTheme = isDarkActive ? "light" : "dark";
    setThemePreview(nextTheme);
    if (!settingsRes) return;
    try {
      const saved = await api.saveSettings({
        ...settingsRes.settings,
        theme: nextTheme,
      });
      setSettingsRes(saved);
      setThemePreview(null);
    } catch {
      // 持久化失败时仍保留当前会话的即时预览态
    }
  }, [isDarkActive, settingsRes]);

  const handleCheckUpdate = useCallback(
    async (silent: boolean) => {
      setUpdateChecking(true);
      if (!silent) setUpdateStatusMsg(null);
      try {
        const found = await check();
        if (found) {
          setPendingUpdate(found);
          setUpdateBannerDismissed(false);
          setUpdateStatusMsg(
            t("updateAvailableBanner", { version: found.version }),
          );
        } else if (!silent) {
          setUpdateStatusMsg(t("updateUpToDate"));
        }
      } catch (e) {
        if (!silent) {
          setUpdateStatusMsg(t("updateCheckFailed", { err: String(e) }));
        }
      } finally {
        setUpdateChecking(false);
      }
    },
    [t],
  );

  const handleInstallUpdate = useCallback(async () => {
    if (!pendingUpdate || updateInstalling) return;
    setUpdateInstalling(true);
    setUpdateProgress(0);
    setUpdateStatusMsg(t("updateDownloading", { pct: 0 }));
    try {
      let downloaded = 0;
      let total = 0;
      await pendingUpdate.downloadAndInstall((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength ?? 0;
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          if (total > 0) {
            const pct = Math.min(100, Math.round((downloaded / total) * 100));
            setUpdateProgress(pct);
            setUpdateStatusMsg(t("updateDownloading", { pct }));
          }
        } else if (event.event === "Finished") {
          setUpdateProgress(100);
          setUpdateStatusMsg(t("updateInstalling"));
        }
      });
      await relaunch();
    } catch (e) {
      setUpdateStatusMsg(t("updateInstallFailed", { err: String(e) }));
      setUpdateInstalling(false);
      setUpdateProgress(null);
    }
  }, [pendingUpdate, updateInstalling, t]);

  // 启动后延迟 3 秒静默检查更新（仅当用户开启 autoCheckUpdates 时执行，离线自动静默跳过）
  useEffect(() => {
    if (
      !settingsRes ||
      startupUpdateCheckedRef.current ||
      !settingsRes.settings.autoCheckUpdates
    ) {
      return;
    }
    startupUpdateCheckedRef.current = true;
    const timer = window.setTimeout(() => {
      void handleCheckUpdate(true);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [settingsRes, handleCheckUpdate]);

  const isCustomRangeInvalid =
    preset === "custom" &&
    Boolean(customStart && customEnd && customStart > customEnd);

  // 按当前激活 Tab 按需拉取 Antigravity 视图数据，避免非当前页全量查询与内存驻留
  const fetchActiveAntigravityView = useCallback(
    async (targetTab: TabId) => {
      if (isCustomRangeInvalid) {
        return;
      }
      const { start, end } = getRange();
      try {
        switch (targetTab) {
          case "overview": {
            const [ov, bg, qt] = await Promise.all([
              api.getOverview(start, end, granularity),
              api.getBudgetStatus(),
              api.getQuotaSummary(start, end),
            ]);
            setOverview(ov);
            setBudgetStatus(bg);
            setQuotaSummary(qt);
            break;
          }
          case "billing": {
            const [bi, bg, qt] = await Promise.all([
              api.getBillingBreakdown(start, end, billingPeriod),
              api.getBudgetStatus(),
              api.getQuotaSummary(start, end),
            ]);
            setBilling(bi);
            setBudgetStatus(bg);
            setQuotaSummary(qt);
            break;
          }
          case "projects": {
            const [pr, bg] = await Promise.all([
              api.getProjectBreakdown(start, end),
              api.getBudgetStatus(),
            ]);
            setProjects(pr);
            setBudgetStatus(bg);
            break;
          }
          case "models": {
            const [mo, bg] = await Promise.all([
              api.getModelBreakdown(start, end),
              api.getBudgetStatus(),
            ]);
            setModels(mo);
            setBudgetStatus(bg);
            break;
          }
          case "sessions": {
            const [se, bg] = await Promise.all([
              api.getSessions(start, end, sessionSearch || null, sessionSort),
              api.getBudgetStatus(),
            ]);
            setSessions(se);
            setBudgetStatus(bg);
            break;
          }
          case "settings": {
            const [bg, qt] = await Promise.all([
              api.getBudgetStatus(),
              api.getQuotaSummary(start, end),
            ]);
            setBudgetStatus(bg);
            setQuotaSummary(qt);
            break;
          }
          default:
            return;
        }
        setError(null);
      } catch (e) {
        setError(t("errReadStats", { err: String(e) }));
      }
    },
    [
      isCustomRangeInvalid,
      getRange,
      granularity,
      billingPeriod,
      sessionSearch,
      sessionSort,
      t,
    ],
  );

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
        title: t("exportDialogTitle"),
        defaultPath: defaultName,
        filters: isMd
          ? [{ name: t("exportFilterMd"), extensions: ["md"] }]
          : [{ name: t("exportFilterCsv"), extensions: ["csv"] }],
      });
      if (!targetPath) return;
      const result = await api.exportReport(
        start,
        end,
        format,
        targetPath,
        lang,
      );
      setExportNotice(
        t("exportSuccess", { rows: result.rows, path: result.path }),
      );
    } catch (e) {
      setError(t("exportFailed", { err: String(e) }));
    }
  };

  // 按当前激活 Tab 按需拉取 Qoder 视图数据
  const fetchActiveQoderView = useCallback(
    async (targetTab: TabId) => {
      if (isCustomRangeInvalid) {
        return;
      }
      const { start, end } = getRange();
      try {
        switch (targetTab) {
          case "qoder-overview": {
            const ov = await api.getQoderOverview(start, end, granularity);
            setQoderOverview(ov);
            break;
          }
          case "qoder-breakdown":
          case "settings": {
            const bd = await api.getQoderBreakdown(start, end);
            setQoderBreakdown(bd);
            break;
          }
          case "qoder-sessions": {
            const se = await api.getQoderSessions(start, end, {
              project: qoderProjectFilter || null,
              model: qoderModelFilter || null,
              page: 1,
              pageSize: 100,
            });
            setQoderSessions(se);
            break;
          }
          default:
            return;
        }
        setError(null);
      } catch (e) {
        setError(t("errReadStats", { err: String(e) }));
      }
    },
    [
      isCustomRangeInvalid,
      getRange,
      granularity,
      qoderProjectFilter,
      qoderModelFilter,
      t,
    ],
  );

  const runQoderSync = useCallback(
    async (forceRebuild = false) => {
      setLoading(true);
      setError(null);
      try {
        const s = await api.refreshQoderUsage(forceRebuild);
        setQoderSyncInfo(s);
        await fetchActiveQoderView(tab);
      } catch (e) {
        setError(t("errScanLogs", { err: String(e) }));
      } finally {
        setLoading(false);
      }
    },
    [fetchActiveQoderView, tab, t],
  );

  const handleExportQoder = async (format: "json" | "csv") => {
    setExportMenuOpen(false);
    setExportNotice(null);
    const { start, end } = getRange();
    const todayStr = toLocalDateStr(new Date());
    const defaultName = `qoder-usage-report-${todayStr}.${format}`;
    try {
      const targetPath = await save({
        title: t("exportDialogTitle"),
        defaultPath: defaultName,
        filters:
          format === "json"
            ? [{ name: t("qoderExportFilterJson"), extensions: ["json"] }]
            : [{ name: t("exportFilterCsv"), extensions: ["csv"] }],
      });
      if (!targetPath) return;
      const result = await api.exportQoderReport(start, end, format, targetPath);
      setExportNotice(
        t("exportSuccess", { rows: result.rows, path: result.path }),
      );
    } catch (e) {
      setError(t("exportFailed", { err: String(e) }));
    }
  };

  const handleSwitchAgent = (next: AgentSource) => {
    if (next === activeAgent) return;
    setActiveAgent(next);
    setExportMenuOpen(false);
    try {
      localStorage.setItem("ag_active_agent", next);
    } catch {
      // 忽略无存储权限环境
    }
    if (tab !== "settings") {
      setTab(next === "qoder" ? "qoder-overview" : "overview");
    }
    if (next === "qoder" && !qoderSyncInfo) {
      void runQoderSync(false);
    }
  };

  const runSync = useCallback(
    async (forceRebuild = false) => {
      setLoading(true);
      setError(null);
      try {
        const s = await api.scanAndSync(forceRebuild);
        setSyncInfo(s);
        await fetchActiveAntigravityView(tab);
      } catch (e) {
        setError(t("errScanLogs", { err: String(e) }));
      } finally {
        setLoading(false);
      }
    },
    [fetchActiveAntigravityView, tab, t],
  );

  // 启动时加载设置并执行一次自动增量扫描
  useEffect(() => {
    (async () => {
      try {
        const res = await api.getSettings();
        setSettingsRes(res);
      } catch (e) {
        setError(t("errReadSettings", { err: String(e) }));
      }
      await runSync(false);
      if (activeAgent === "qoder") {
        await runQoderSync(false);
      }
    })();
    // 仅在首次挂载触发一次同步
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 监听后端文件实时同步事件（防抖触发或托盘手动刷新）
  useEffect(() => {
    let unlistenAg: (() => void) | undefined;
    let unlistenQoder: (() => void) | undefined;
    listen<SyncSummary>("usage-synced", (event) => {
      setSyncInfo(event.payload);
    })
      .then((fn) => {
        unlistenAg = fn;
      })
      .catch(() => {
        // 非 Tauri 预览环境静默跳过
      });
    listen<QoderSyncSummary>("qoder-usage-synced", (event) => {
      setQoderSyncInfo(event.payload);
    })
      .then((fn) => {
        unlistenQoder = fn;
      })
      .catch(() => {
        // 非 Tauri 预览环境静默跳过
      });
    return () => {
      if (unlistenAg) unlistenAg();
      if (unlistenQoder) unlistenQoder();
    };
  }, []);

  // 筛选条件或当前 Tab 变化时按需查本地缓存库（无需重扫磁盘，且跳过非激活视图）
  useEffect(() => {
    if (syncInfo) {
      void fetchActiveAntigravityView(tab);
    }
  }, [fetchActiveAntigravityView, syncInfo, tab]);

  useEffect(() => {
    const qoderActive = settingsRes?.settings.qoderEnabled ?? true;
    if (qoderSyncInfo || (tab === "settings" && qoderActive)) {
      void fetchActiveQoderView(tab);
    }
  }, [fetchActiveQoderView, qoderSyncInfo, settingsRes?.settings.qoderEnabled, tab]);

  const showEstimatedCost = settingsRes?.settings.showEstimatedCost ?? true;
  const qoderEnabled = settingsRes?.settings.qoderEnabled ?? true;

  const antigravityNav: { id: TabId; label: string; icon: typeof BarChart3 }[] = [
    { id: "overview", label: t("navOverview"), icon: BarChart3 },
    { id: "billing", label: t("navBilling"), icon: CalendarDays },
    { id: "projects", label: t("navProjects"), icon: FolderGit2 },
    { id: "models", label: t("navModels"), icon: Cpu },
    { id: "sessions", label: t("navSessions"), icon: ListTree },
  ];
  const qoderNav: { id: TabId; label: string; icon: typeof BarChart3 }[] = [
    { id: "qoder-overview", label: t("navQoderOverview"), icon: BarChart3 },
    { id: "qoder-breakdown", label: t("navQoderBreakdown"), icon: FolderGit2 },
    { id: "qoder-sessions", label: t("navQoderSessions"), icon: ListTree },
  ];
  const analyticsNav = activeAgent === "qoder" ? qoderNav : antigravityNav;
  const systemNav: { id: TabId; label: string; icon: typeof BarChart3 }[] = [
    { id: "settings", label: t("navSettings"), icon: Settings },
  ];
  const allNav = [...analyticsNav, ...systemNav];
  const activeCustomLabel =
    preset === "custom" && (customStart || customEnd)
      ? `${customStart || "..."} ~ ${customEnd || "..."}`
      : t("presetCustom");

  return (
    <div className="h-screen overflow-hidden flex bg-[var(--canvas)] text-[var(--fg)]">
      {/* 左侧可折叠分组导航栏（Inset 风格） */}
      <aside
        className={`${
          sidebarCollapsed ? "w-[68px]" : "w-56"
        } shrink-0 flex flex-col justify-between py-4 px-2.5 transition-[width] duration-200 select-none`}
      >
        <div className="flex-1 min-h-0 overflow-y-auto space-y-5 pr-0.5">
          {/* 品牌头部 */}
          <div
            className={`flex items-center ${
              sidebarCollapsed ? "justify-center px-0" : "gap-2.5 px-2.5"
            }`}
          >
            <img
              src="/brand-crane.svg"
              alt="Antigravity Usage"
              className="w-8 h-8 shrink-0 object-contain select-none"
              draggable={false}
            />
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="text-sm font-semibold tracking-tight truncate">
                  Antigravity Usage
                </div>
                <div className="text-[10px] text-[var(--fg-muted)] flex items-center gap-1 truncate">
                  <ShieldCheck className="w-3 h-3 text-emerald-500 shrink-0" />
                  <span className="truncate">{t("appBadge")}</span>
                </div>
              </div>
            )}
          </div>

          {/* 双 Agent 分段切换栏（Antigravity / Qoder） */}
          <div className={sidebarCollapsed ? "px-0.5" : "px-1"}>
            <div
              className={`grid ${
                sidebarCollapsed ? "grid-cols-1 gap-1" : "grid-cols-2 gap-1"
              } rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-0.5`}
            >
              {(
                [
                  ["antigravity", t("agentAntigravity"), "AG"],
                  ["qoder", t("agentQoder"), "QD"],
                ] as [AgentSource, string, string][]
              ).map(([agentId, label, shortLabel]) => {
                const active = activeAgent === agentId;
                return (
                  <button
                    key={agentId}
                    type="button"
                    title={label}
                    onClick={() => handleSwitchAgent(agentId)}
                    className={`py-1.5 text-[11px] rounded-lg transition cursor-pointer truncate ${
                      sidebarCollapsed ? "px-0 text-center" : "px-2"
                    } ${
                      active
                        ? "bg-[var(--surface)] text-[var(--fg)] font-semibold shadow-xs"
                        : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
                    }`}
                  >
                    {sidebarCollapsed ? shortLabel : label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 数据洞察分组 */}
          <div>
            {!sidebarCollapsed && (
              <div className="px-2.5 mb-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--fg-muted)]/75">
                {t("navGroupAnalytics")}
              </div>
            )}
            <nav className="space-y-0.5">
              {analyticsNav.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    title={sidebarCollapsed ? item.label : undefined}
                    onClick={() => setTab(item.id)}
                    className={`w-full flex items-center ${
                      sidebarCollapsed
                        ? "justify-center px-0 py-2"
                        : "gap-2.5 px-2.5 py-2"
                    } rounded-xl text-[13px] transition cursor-pointer ${
                      active
                        ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950 font-medium shadow-xs"
                        : "text-[var(--fg-muted)] hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70 hover:text-[var(--fg)]"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {!sidebarCollapsed && (
                      <span className="truncate">{item.label}</span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* 系统分组 */}
          <div>
            {!sidebarCollapsed && (
              <div className="px-2.5 mb-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--fg-muted)]/75">
                {t("navGroupSystem")}
              </div>
            )}
            <nav className="space-y-0.5">
              {systemNav.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    title={sidebarCollapsed ? item.label : undefined}
                    onClick={() => setTab(item.id)}
                    className={`w-full flex items-center ${
                      sidebarCollapsed
                        ? "justify-center px-0 py-2"
                        : "gap-2.5 px-2.5 py-2"
                    } rounded-xl text-[13px] transition cursor-pointer ${
                      active
                        ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950 font-medium shadow-xs"
                        : "text-[var(--fg-muted)] hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70 hover:text-[var(--fg)]"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {!sidebarCollapsed && (
                      <span className="truncate">{item.label}</span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>

        {/* 底部同步状态摘要 */}
        <div
          className={`shrink-0 pt-3 pb-1 border-t border-[var(--border)] text-[11px] text-[var(--fg-muted)] space-y-1 ${
            sidebarCollapsed ? "flex flex-col items-center px-0" : "px-2.5"
          }`}
        >
          {settingsRes?.settings.autoWatchEnabled && (
            <div
              className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400"
              title={t("watchingStatus")}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              {!sidebarCollapsed && (
                <span className="truncate">{t("watchingStatus")}</span>
              )}
            </div>
          )}
          {!sidebarCollapsed &&
            (activeAgent === "qoder" ? (
              qoderSyncInfo ? (
                <>
                  <div className="tabular-nums truncate">
                    {t("syncIndexed", {
                      total: qoderSyncInfo.totalFiles,
                      ms: qoderSyncInfo.elapsedMs,
                    })}
                  </div>
                  <div className="tabular-nums truncate opacity-80">
                    {t("syncDetail", {
                      parsed: qoderSyncInfo.parsedFiles,
                      skipped: qoderSyncInfo.skippedFiles,
                    })}
                  </div>
                  {qoderSyncInfo.skippedBadLines > 0 && (
                    <div className="text-amber-600 dark:text-amber-400 truncate">
                      {t("syncBadLines", { count: qoderSyncInfo.skippedBadLines })}
                    </div>
                  )}
                </>
              ) : (
                <div>{t("syncInitializing")}</div>
              )
            ) : syncInfo ? (
              <>
                <div className="tabular-nums truncate">
                  {t("syncIndexed", {
                    total: syncInfo.totalFiles,
                    ms: syncInfo.elapsedMs,
                  })}
                </div>
                <div className="tabular-nums truncate opacity-80">
                  {t("syncDetail", {
                    parsed: syncInfo.parsedFiles,
                    skipped: syncInfo.skippedFiles,
                  })}
                </div>
                {syncInfo.skippedBadLines > 0 && (
                  <div className="text-amber-600 dark:text-amber-400 truncate">
                    {t("syncBadLines", { count: syncInfo.skippedBadLines })}
                  </div>
                )}
              </>
            ) : (
              <div>{t("syncInitializing")}</div>
            ))}
        </div>
      </aside>

      {/* 右侧圆角悬浮主工作区（Inset Panel） */}
      <main className="flex-1 flex flex-col min-w-0 my-2 mr-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs overflow-hidden">
        {/* 顶部粘性工具栏 */}
        <header className="h-14 shrink-0 border-b border-[var(--border)] bg-[var(--surface)]/90 backdrop-blur px-5 flex items-center justify-between gap-3 z-20">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={toggleSidebar}
              title={t("sidebarToggle")}
              className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-muted)] transition cursor-pointer shrink-0"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
            <div className="h-4 w-px bg-[var(--border)]" />
            <h1 className="text-[15px] font-semibold tracking-tight truncate">
              {allNav.find((n) => n.id === tab)?.label}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            {tab !== "settings" && (
              <>
                {/* 胶囊分段日期预设 + 自定义内联日历弹层 */}
                <div
                  ref={datePickerContainerRef}
                  className="relative flex items-center"
                >
                  <div className="inline-flex items-center rounded-full border border-[var(--border)] p-0.5 bg-[var(--surface-muted)]">
                    {(
                      [
                        ["today", t("presetToday")],
                        ["7d", t("preset7d")],
                        ["14d", t("preset14d")],
                        ["30d", t("preset30d")],
                        ["all", t("presetAll")],
                      ] as [DatePreset, string][]
                    ).map(([p, label]) => (
                      <button
                        key={p}
                        onClick={() => {
                          setPreset(p);
                          setDatePopoverOpen(false);
                          if (p === "today") {
                            setGranularity("hour");
                          } else {
                            setGranularity((prev) =>
                              prev === "hour" ? "day" : prev,
                            );
                          }
                        }}
                        className={`px-2.5 py-1 text-xs rounded-full transition cursor-pointer ${
                          preset === p
                            ? "bg-[var(--surface)] text-[var(--fg)] font-medium shadow-xs"
                            : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                    <button
                      onClick={() => {
                        setDatePopoverOpen((v) => !v);
                      }}
                      className={`px-2.5 py-1 text-xs rounded-full transition cursor-pointer flex items-center gap-1 ${
                        preset === "custom" || datePopoverOpen
                          ? "bg-[var(--surface)] text-[var(--fg)] font-medium shadow-xs"
                          : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
                      }`}
                    >
                      <SlidersHorizontal className="w-3 h-3" />
                      <span className="max-w-36 truncate">
                        {activeCustomLabel}
                      </span>
                    </button>
                  </div>

                  {/* 自绘单月内联日历区间弹层 */}
                  {datePopoverOpen && (
                    <DateRangePopover
                      initialStart={preset === "custom" ? customStart : ""}
                      initialEnd={preset === "custom" ? customEnd : ""}
                      containerRef={datePickerContainerRef}
                      onApply={(start, end) => {
                        setCustomStart(start);
                        setCustomEnd(end);
                        setPreset("custom");
                        setDatePopoverOpen(false);
                        if (start === end) {
                          setGranularity("hour");
                        } else {
                          setGranularity((prev) =>
                            prev === "hour" ? "day" : prev,
                          );
                        }
                      }}
                      onReset={() => {
                        setCustomStart("");
                        setCustomEnd("");
                        setPreset("30d");
                        setGranularity((prev) =>
                          prev === "hour" ? "day" : prev,
                        );
                        setDatePopoverOpen(false);
                      }}
                      onClose={() => setDatePopoverOpen(false)}
                    />
                  )}
                </div>

                <div className="relative">
                  <button
                    onClick={() => setExportMenuOpen((v) => !v)}
                    className="px-3 py-1.5 text-xs font-medium rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--fg)] hover:bg-[var(--surface-muted)] flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {t("exportReport")}
                  </button>
                  {exportMenuOpen && (
                    <div className="absolute right-0 mt-1.5 w-52 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xl py-1.5 z-30 text-xs">
                      {activeAgent === "qoder" ? (
                        <>
                          <button
                            onClick={() => handleExportQoder("json")}
                            className="w-full text-left px-3.5 py-2 hover:bg-[var(--surface-muted)] cursor-pointer"
                          >
                            {t("qoderExportJson")}
                          </button>
                          <button
                            onClick={() => handleExportQoder("csv")}
                            className="w-full text-left px-3.5 py-2 hover:bg-[var(--surface-muted)] cursor-pointer"
                          >
                            {t("qoderExportCsv")}
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={() => handleExport("markdown")}
                            className="w-full text-left px-3.5 py-2 hover:bg-[var(--surface-muted)] cursor-pointer"
                          >
                            {t("exportMarkdown")}
                          </button>
                          <button
                            onClick={() => handleExport("csv-sessions")}
                            className="w-full text-left px-3.5 py-2 hover:bg-[var(--surface-muted)] cursor-pointer"
                          >
                            {t("exportCsvSessions")}
                          </button>
                          <button
                            onClick={() => handleExport("csv-projects")}
                            className="w-full text-left px-3.5 py-2 hover:bg-[var(--surface-muted)] cursor-pointer"
                          >
                            {t("exportCsvProjects")}
                          </button>
                          <button
                            onClick={() => handleExport("csv-models")}
                            className="w-full text-left px-3.5 py-2 hover:bg-[var(--surface-muted)] cursor-pointer"
                          >
                            {t("exportCsvModels")}
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}

            <button
              type="button"
              onClick={handleQuickToggleTheme}
              title={
                isDarkActive
                  ? t("themeSwitchToLight")
                  : t("themeSwitchToDark")
              }
              aria-label={
                isDarkActive
                  ? t("themeSwitchToLight")
                  : t("themeSwitchToDark")
              }
              className="w-8 h-8 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-[var(--fg)] flex items-center justify-center cursor-pointer transition"
            >
              {isDarkActive ? (
                <Sun className="w-3.5 h-3.5" />
              ) : (
                <Moon className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              disabled={loading}
              onClick={() =>
                activeAgent === "qoder" ? runQoderSync(false) : runSync(false)
              }
              className="px-3.5 py-1.5 text-xs font-medium rounded-full bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer transition shadow-xs"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
              />
              {loading ? t("scanning") : t("refresh")}
            </button>
          </div>
        </header>

        {/* 内容滚动区 */}
        <div className="flex-1 p-6 overflow-y-auto">
          {isCustomRangeInvalid && (
            <div className="mb-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{t("dateRangeInvalid")}</span>
              </div>
              <button
                onClick={() => {
                  setCustomStart("");
                  setCustomEnd("");
                  setPreset("30d");
                }}
                className="underline font-medium cursor-pointer shrink-0"
              >
                {t("dateRangeReset")}
              </button>
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {pendingUpdate && !updateBannerDismissed && (
            <div className="mb-4 rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50 dark:bg-indigo-950/40 px-4 py-3 text-xs text-indigo-800 dark:text-indigo-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ArrowUpCircle className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span className="truncate">
                  {updateInstalling
                    ? updateProgress !== null && updateProgress < 100
                      ? t("updateDownloading", { pct: updateProgress })
                      : t("updateInstalling")
                    : t("updateAvailableBanner", {
                        version: pendingUpdate.version,
                      })}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  disabled={updateInstalling}
                  onClick={handleInstallUpdate}
                  className="px-2.5 py-1 rounded-md bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 font-medium cursor-pointer"
                >
                  {t("btnInstallUpdate")}
                </button>
                {!updateInstalling && (
                  <button
                    onClick={() => setUpdateBannerDismissed(true)}
                    className="underline cursor-pointer"
                  >
                    {t("close")}
                  </button>
                )}
              </div>
            </div>
          )}

          {exportNotice && (
            <div className="mb-4 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
              <span className="truncate">{exportNotice}</span>
              <button
                onClick={() => setExportNotice(null)}
                className="shrink-0 underline cursor-pointer"
              >
                {t("close")}
              </button>
            </div>
          )}

          {budgetStatus &&
            ([
              [t("budgetDaily"), budgetStatus.daily],
              [t("budgetMonthly"), budgetStatus.monthly],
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
                        {t("budgetBanner", {
                          period: label,
                          key: item.periodKey,
                          status: exceeded
                            ? t("budgetExceeded")
                            : t("budgetWarning"),
                          used: usedText,
                          limit: limitText,
                          pct,
                        })}
                      </span>
                    </div>
                    <button
                      onClick={() => setTab("settings")}
                      className="underline font-medium cursor-pointer"
                    >
                      {t("budgetAdjust")}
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
              budgetStatus={budgetStatus}
              quotaSummary={quotaSummary}
              onGoSettings={() => setTab("settings")}
            />
          )}
          {tab === "billing" && (
            <BillingTab
              data={billing}
              quotaSummary={quotaSummary}
              period={billingPeriod}
              onPeriodChange={setBillingPeriod}
              showEstimatedCost={showEstimatedCost}
              onGoSettings={() => setTab("settings")}
            />
          )}
          {tab === "projects" && (
            <ProjectsTab
              projects={projects}
              startDate={getRange().start}
              endDate={getRange().end}
              granularity={granularity}
              onGranularityChange={setGranularity}
              showEstimatedCost={showEstimatedCost}
              onOpenSessionDetail={setDrawerSessionId}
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
              onOpenSessionDetail={setDrawerSessionId}
            />
          )}
          {tab === "qoder-overview" && (
            <QoderOverviewTab
              data={qoderOverview}
              qoderEnabled={qoderEnabled}
              showEstimatedCost={showEstimatedCost}
              granularity={granularity}
              onGranularityChange={setGranularity}
              onGoSettings={() => setTab("settings")}
            />
          )}
          {tab === "qoder-breakdown" && (
            <QoderBreakdownTab
              data={qoderBreakdown}
              qoderEnabled={qoderEnabled}
              showEstimatedCost={showEstimatedCost}
              onGoSettings={() => setTab("settings")}
            />
          )}
          {tab === "qoder-sessions" && (
            <QoderSessionsTab
              data={qoderSessions}
              qoderEnabled={qoderEnabled}
              showEstimatedCost={showEstimatedCost}
              projectFilter={qoderProjectFilter}
              modelFilter={qoderModelFilter}
              onProjectFilterChange={setQoderProjectFilter}
              onModelFilterChange={setQoderModelFilter}
              onGoSettings={() => setTab("settings")}
            />
          )}
          {tab === "settings" && (
            <SettingsTab
              settingsRes={settingsRes}
              quotaCalibration={quotaSummary?.calibration ?? null}
              onLanguagePreview={(l) => onPreviewLang(l)}
              onThemePreview={(th) => setThemePreview(th)}
              onSaved={async (res, resyncNeeded, qoderResyncNeeded) => {
                setSettingsRes(res);
                onPreviewLang(null);
                setThemePreview(null);
                if (resyncNeeded) {
                  await runSync(true);
                } else {
                  await fetchActiveAntigravityView(tab);
                }
                if (qoderResyncNeeded) {
                  await runQoderSync(true);
                } else if (qoderSyncInfo || res.settings.qoderEnabled) {
                  await fetchActiveQoderView(tab);
                }
              }}
              onForceRebuild={() => runSync(true)}
              onForceRebuildQoder={() => runQoderSync(true)}
              discoveredQoderModels={qoderBreakdown?.models ?? []}
              appVersion={pkg.version}
              updateChecking={updateChecking}
              updateInstalling={updateInstalling}
              updateAvailableVersion={pendingUpdate?.version ?? null}
              updateStatusMsg={updateStatusMsg}
              onCheckUpdate={() => handleCheckUpdate(false)}
              onInstallUpdate={handleInstallUpdate}
            />
          )}
        </div>
      </main>

      <SessionDetailDrawer
        conversationId={drawerSessionId}
        startDate={getRange().start}
        endDate={getRange().end}
        showEstimatedCost={showEstimatedCost}
        onClose={() => setDrawerSessionId(null)}
      />
    </div>
  );
}
