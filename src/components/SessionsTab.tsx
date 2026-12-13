import { useEffect, useMemo, useState } from "react";
import {
  Bot,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  FileSearch,
  Folder,
  MessageSquare,
  RotateCcw,
  Search,
} from "lucide-react";
import {
  formatApproxQuota,
  formatBytes,
  formatExact,
  formatTokens,
  SessionQuotaSlice,
  SessionRow,
} from "../types";
import { useI18n } from "../i18n";

interface Props {
  sessions: SessionRow[];
  search: string;
  onSearchChange: (s: string) => void;
  sortBy: "time" | "tokens";
  onSortByChange: (s: "time" | "tokens") => void;
  showEstimatedCost: boolean;
  onOpenSessionDetail: (conversationId: string) => void;
}

function formatDayHeading(dateStr: string, isEn: boolean): string {
  if (!dateStr) return "—";
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  const zh = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const en = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return `${dateStr} (${isEn ? en[d.getDay()] : zh[d.getDay()]})`;
}

function extractTimeHM(lastActiveAt: string): string {
  const m = lastActiveAt.match(/(\d{2}:\d{2})/);
  return m ? m[1] : lastActiveAt;
}

function formatCostFine(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return "$0.00";
  if (usd < 1) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

function sliceTone(remainingRatio: number) {
  if (remainingRatio <= 0.33) {
    return {
      box: "border-rose-500/25 bg-rose-500/5 text-rose-700 dark:text-rose-300",
      fill: "bg-rose-500/20",
    };
  }
  if (remainingRatio <= 0.66) {
    return {
      box: "border-amber-500/25 bg-amber-500/5 text-amber-700 dark:text-amber-300",
      fill: "bg-amber-500/20",
    };
  }
  return {
    box: "border-emerald-500/25 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300",
    fill: "bg-emerald-500/20",
  };
}

function QuotaPills({
  slices,
  approxWord,
  remainingWord,
  hoverTip,
}: {
  slices: SessionQuotaSlice[];
  approxWord: string;
  remainingWord: string;
  hoverTip: string;
}) {
  if (!slices || slices.length === 0) {
    return (
      <span className="text-right font-medium text-[var(--fg-muted)]">--</span>
    );
  }
  return (
    <span className="flex flex-col items-end gap-1">
      {slices.map((sl, idx) => {
        const remPct = Math.round(
          Math.min(1, Math.max(0, sl.remainingRatio)) * 100,
        );
        const tone = sliceTone(sl.remainingRatio);
        const usedText = formatApproxQuota(sl.deltaRatio, approxWord);
        return (
          <span
            key={`${sl.windowStartAt}-${idx}`}
            title={`${sl.windowStartAt} ~ ${sl.windowEndAt}\n${hoverTip}`}
            className={`relative isolate inline-flex min-w-[5.25rem] justify-end overflow-hidden rounded border px-1.5 py-px font-semibold whitespace-nowrap ${tone.box}`}
          >
            <span
              aria-hidden="true"
              className={`absolute inset-y-0 left-0 -z-10 ${tone.fill}`}
              style={{
                width: `${remPct}%`,
                minWidth: remPct > 0 ? 2 : undefined,
              }}
            />
            <span className="relative">
              {usedText} · {remainingWord} {remPct}%
            </span>
          </span>
        );
      })}
    </span>
  );
}

export function SessionsTab({
  sessions,
  search,
  onSearchChange,
  sortBy,
  onSortByChange,
  showEstimatedCost,
  onOpenSessionDetail,
}: Props) {
  const { t, lang } = useI18n();
  const isEn = lang === "en-US";
  const [expandedChildren, setExpandedChildren] = useState<
    Record<string, boolean>
  >({});
  const [collapsedDays, setCollapsedDays] = useState<Record<string, boolean>>(
    {},
  );
  const [projectFilter, setProjectFilter] = useState<string>("");
  const [modelFilter, setModelFilter] = useState<string>("");
  const [pageSize, setPageSize] = useState<number>(20);
  const [page, setPage] = useState<number>(1);

  const approxWord = t("quotaApproxWord");
  const remainingWord = t("quotaRemainingWord");
  const hoverTip = t("sessionsQuotaHoverTip");

  const projectOptions = useMemo(() => {
    const set = new Set<string>();
    for (const s of sessions) {
      if (s.projectName) set.add(s.projectName);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [sessions]);

  const modelOptions = useMemo(() => {
    const set = new Set<string>();
    for (const s of sessions) {
      for (const m of s.models) {
        if (m) set.add(m);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [sessions]);

  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => {
      if (projectFilter && s.projectName !== projectFilter) return false;
      if (modelFilter && !s.models.includes(modelFilter)) return false;
      return true;
    });
  }, [sessions, projectFilter, modelFilter]);

  const filteredTotals = useMemo(() => {
    let totalTokens = 0;
    let totalCost = 0;
    for (const s of filteredSessions) {
      totalTokens += s.totalMetrics.totalTokens;
      totalCost += s.totalMetrics.estimatedCostUsd;
    }
    return { totalTokens, totalCost };
  }, [filteredSessions]);

  const totalPages = Math.max(1, Math.ceil(filteredSessions.length / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
  }, [search, projectFilter, modelFilter, sortBy, pageSize, sessions.length]);

  const pagedSessions = useMemo(() => {
    const startIdx = (safePage - 1) * pageSize;
    return filteredSessions.slice(startIdx, startIdx + pageSize);
  }, [filteredSessions, safePage, pageSize]);

  // 按时间排序时按自然日分组，生成单日头部汇总
  const dayGroups = useMemo(() => {
    if (sortBy !== "time") return null;
    const map = new Map<string, SessionRow[]>();
    for (const s of pagedSessions) {
      const key = s.localDate || s.lastActiveAt.slice(0, 10) || "—";
      const list = map.get(key) ?? [];
      list.push(s);
      map.set(key, list);
    }
    return Array.from(map.entries()).map(([date, list]) => {
      let dayTokens = 0;
      let dayCost = 0;
      let day5hRatio = 0;
      let has5h = false;
      let dayWkRatio = 0;
      let hasWk = false;
      const models = new Set<string>();

      for (const s of list) {
        dayTokens += s.totalMetrics.totalTokens;
        dayCost += s.totalMetrics.estimatedCostUsd;
        for (const m of s.models) models.add(m);
        if (s.quotaUsage) {
          for (const sl of s.quotaUsage.fiveHour) {
            day5hRatio += sl.deltaRatio;
            has5h = true;
          }
          for (const sl of s.quotaUsage.weekly) {
            dayWkRatio += sl.deltaRatio;
            hasWk = true;
          }
        }
      }

      return {
        date,
        sessions: list,
        models: Array.from(models),
        dayTokens,
        dayCost,
        day5hRatio: has5h ? day5hRatio : null,
        dayWkRatio: hasWk ? dayWkRatio : null,
      };
    });
  }, [pagedSessions, sortBy]);

  const hasActiveFilter = Boolean(search || projectFilter || modelFilter);

  const toggleChildren = (id: string) => {
    setExpandedChildren((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleDay = (date: string) => {
    setCollapsedDays((prev) => ({ ...prev, [date]: !prev[date] }));
  };

  const renderSessionCard = (s: SessionRow) => {
    const m = s.totalMetrics;
    const hasChildren = s.children.length > 0;
    const isExpanded = Boolean(expandedChildren[s.conversationId]);
    const uncachedPct = m.totalTokens > 0 ? (m.inputTokens / m.totalTokens) * 100 : 0;
    const cachedPct = m.totalTokens > 0 ? (m.cacheReadTokens / m.totalTokens) * 100 : 0;
    const outputPct = m.totalTokens > 0 ? (m.outputTokens / m.totalTokens) * 100 : 0;

    return (
      <div
        key={s.conversationId}
        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:border-zinc-400/70 dark:hover:border-zinc-600 transition overflow-hidden"
      >
        <div
          onClick={() => onOpenSessionDetail(s.conversationId)}
          className="px-4 py-3 grid grid-cols-1 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] gap-3 items-center cursor-pointer"
        >
          {/* 左栏：会话标题、项目、时间、回合、模型、日志大小 */}
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2 min-w-0">
              {hasChildren && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleChildren(s.conversationId);
                  }}
                  className="p-0.5 rounded hover:bg-[var(--surface-muted)] text-[var(--fg-muted)] shrink-0 cursor-pointer"
                  title={t("sessionChildrenTitle", { count: s.children.length })}
                >
                  {isExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
              <span className="font-semibold text-[13px] text-[var(--fg)] truncate">
                {s.title}
              </span>
              {s.subagentCount > 0 && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-px rounded-full bg-[var(--surface-muted)] text-[10px] text-[var(--fg-muted)] shrink-0">
                  <Bot className="w-2.5 h-2.5" />
                  {s.subagentCount}
                </span>
              )}
              {s.sideQuestionCount > 0 && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-px rounded-full bg-[var(--surface-muted)] text-[10px] text-[var(--fg-muted)] shrink-0">
                  <MessageSquare className="w-2.5 h-2.5" />
                  {s.sideQuestionCount}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--fg-muted)]">
              <span className="inline-flex items-center gap-1 max-w-44 truncate">
                <Folder className="w-3 h-3 shrink-0" />
                {s.projectName}
              </span>
              <span className="opacity-40">·</span>
              <span className="font-mono text-[10px] opacity-75 truncate max-w-48">
                {s.conversationId}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--fg-muted)] tabular-nums">
              <span className="font-medium text-[var(--fg)]">
                {extractTimeHM(s.lastActiveAt)}
              </span>
              <span>·</span>
              <span>{t("sessionsTurnsLabel", { count: m.calls })}</span>
              {s.models.slice(0, 2).map((model) => (
                <span
                  key={model}
                  className="px-1.5 py-px rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[10px] text-[var(--fg)] truncate max-w-40"
                >
                  {model}
                </span>
              ))}
              {s.models.length > 2 && (
                <span className="text-[10px]">+{s.models.length - 2}</span>
              )}
              {s.logSizeBytes > 0 && (
                <>
                  <span>·</span>
                  <span>{formatBytes(s.logSizeBytes)}</span>
                </>
              )}
            </div>
          </div>

          {/* 中栏：Token 总数胶囊 + 输入/缓存/输出 + 成本胶囊 + 三色进度条 */}
          <div className="min-w-0 space-y-1.5 tabular-nums">
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[var(--fg-muted)]">
                {t("sessionsTokenTotalLabel")}
              </span>
              <span
                className="px-2 py-0.5 rounded-full bg-[var(--surface-muted)] font-bold text-xs text-[var(--fg)]"
                title={formatExact(m.totalTokens)}
              >
                {formatTokens(m.totalTokens)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--fg-muted)]">
              <span>
                {t("billingInputWithCache")}{" "}
                <strong className="text-[var(--fg)] font-semibold">
                  {formatTokens(m.totalInputTokens)}
                </strong>
              </span>
              <span>
                {t("colCacheRead")}{" "}
                <strong className="text-[var(--fg)] font-semibold">
                  {formatTokens(m.cacheReadTokens)}
                </strong>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--fg-muted)]">
              <span>
                {t("billingOutputShort")}{" "}
                <strong className="text-[var(--fg)] font-semibold">
                  {formatTokens(m.outputTokens)}
                </strong>
              </span>
              {showEstimatedCost && (
                <span className="inline-flex items-center gap-1">
                  <span>{t("sessionsCostLabel")}</span>
                  <span
                    className={`px-2 py-px rounded-full font-semibold text-[11px] ${
                      m.estimatedCostUsd >= 5
                        ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                        : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    }`}
                  >
                    {formatCostFine(m.estimatedCostUsd)}
                  </span>
                </span>
              )}
            </div>

            {/* 三色构成占比条 */}
            <div className="h-1.5 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden flex">
              {uncachedPct > 0 && (
                <div
                  className="h-full bg-blue-500"
                  style={{ width: `${uncachedPct}%` }}
                />
              )}
              {cachedPct > 0 && (
                <div
                  className="h-full bg-emerald-500"
                  style={{ width: `${cachedPct}%` }}
                />
              )}
              {outputPct > 0 && (
                <div
                  className="h-full bg-violet-500"
                  style={{ width: `${outputPct}%` }}
                />
              )}
            </div>
          </div>

          {/* 右栏：5h 与 周 额度胶囊（跨窗口自动多段显示） */}
          <div className="lg:min-w-[8.5rem] lg:pl-3 lg:border-l border-[var(--border-subtle)] space-y-1 text-[10px] tabular-nums">
            <div className="grid grid-cols-[1.5rem_1fr] items-start gap-x-2">
              <span className="font-semibold text-[var(--fg-muted)] pt-0.5">
                {t("quotaShort5h")}
              </span>
              <QuotaPills
                slices={s.quotaUsage?.fiveHour ?? []}
                approxWord={approxWord}
                remainingWord={remainingWord}
                hoverTip={hoverTip}
              />
            </div>
            <div className="grid grid-cols-[1.5rem_1fr] items-start gap-x-2">
              <span className="font-semibold text-[var(--fg-muted)] pt-0.5">
                {t("quotaShortWeek")}
              </span>
              <QuotaPills
                slices={s.quotaUsage?.weekly ?? []}
                approxWord={approxWord}
                remainingWord={remainingWord}
                hoverTip={hoverTip}
              />
            </div>
          </div>
        </div>

        {/* 展开的子智能体与侧边追问列表 */}
        {hasChildren && isExpanded && (
          <div className="border-t border-[var(--border-subtle)] bg-[var(--surface-muted)]/45 divide-y divide-[var(--border-subtle)]">
            {s.children.map((ch) => (
              <div
                key={ch.conversationId}
                onClick={() => onOpenSessionDetail(ch.conversationId)}
                className="px-5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-[var(--surface-muted)] transition cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {ch.isSideQuestion ? (
                    <MessageSquare className="w-3.5 h-3.5 text-[var(--fg-muted)] shrink-0" />
                  ) : (
                    <Bot className="w-3.5 h-3.5 text-[var(--fg-muted)] shrink-0" />
                  )}
                  <span className="font-medium truncate">{ch.agentName}</span>
                  <span className="text-[11px] text-[var(--fg-muted)]">
                    {t("sessionsTurnsLabel", { count: ch.metrics.calls })}
                  </span>
                </div>
                <div className="flex items-center gap-3 tabular-nums text-[11px]">
                  <span className="font-semibold">
                    {formatTokens(ch.metrics.totalTokens)}
                  </span>
                  {showEstimatedCost && (
                    <span className="text-[var(--fg-muted)]">
                      {formatCostFine(ch.metrics.estimatedCostUsd)}
                    </span>
                  )}
                  <FileSearch className="w-3.5 h-3.5 text-[var(--fg-muted)]" />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* 搜索、项目/模型多维筛选与排序工具栏 */}
      <div className="bento-card p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-52 max-w-sm">
            <Search className="w-3.5 h-3.5 text-[var(--fg-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={t("sessionsSearchPlaceholder")}
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-full border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--fg)] focus:outline-none focus:ring-2 focus:ring-zinc-400/40"
            />
          </div>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-full border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--fg)] max-w-44"
          >
            <option value="">{t("sessionsFilterAllProjects")}</option>
            {projectOptions.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={modelFilter}
            onChange={(e) => setModelFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-full border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--fg)] max-w-48"
          >
            <option value="">{t("sessionsFilterAllModels")}</option>
            {modelOptions.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          {hasActiveFilter && (
            <button
              onClick={() => {
                onSearchChange("");
                setProjectFilter("");
                setModelFilter("");
              }}
              className="px-3 py-1.5 text-xs rounded-full border border-[var(--border)] text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-muted)] flex items-center gap-1 cursor-pointer transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t("sessionsResetFilter")}
            </button>
          )}

          <div className="inline-flex rounded-full border border-[var(--border)] p-0.5 bg-[var(--surface-muted)] ml-auto">
            <button
              onClick={() => onSortByChange("time")}
              className={`px-3 py-1 text-xs rounded-full transition cursor-pointer ${
                sortBy === "time"
                  ? "bg-[var(--surface)] text-[var(--fg)] font-medium shadow-xs"
                  : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
              }`}
            >
              {t("sortByTime")}
            </button>
            <button
              onClick={() => onSortByChange("tokens")}
              className={`px-3 py-1 text-xs rounded-full transition cursor-pointer ${
                sortBy === "tokens"
                  ? "bg-[var(--surface)] text-[var(--fg)] font-medium shadow-xs"
                  : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
              }`}
            >
              {t("sortByTokens")}
            </button>
          </div>
        </div>

        {/* 筛选结果汇总条 */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--fg-muted)] pt-2 border-t border-[var(--border-subtle)] tabular-nums">
          <span>
            {t("sessionsFilterSummary", {
              count: filteredSessions.length,
              tokens: formatTokens(filteredTotals.totalTokens),
            })}
            {showEstimatedCost
              ? ` · ${formatCostFine(filteredTotals.totalCost)}`
              : ""}
          </span>
          <div className="flex items-center gap-2">
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="px-2 py-0.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--fg)]"
            >
              <option value={10}>{t("paginationPerPage", { size: 10 })}</option>
              <option value={20}>{t("paginationPerPage", { size: 20 })}</option>
              <option value={50}>{t("paginationPerPage", { size: 50 })}</option>
            </select>
          </div>
        </div>
      </div>

      {/* 会话列表主体 */}
      {pagedSessions.length === 0 ? (
        <div className="bento-card p-12 text-center text-sm text-[var(--fg-muted)]">
          {t("sessionsEmpty")}
        </div>
      ) : dayGroups ? (
        <div className="space-y-4">
          {dayGroups.map((group) => {
            const collapsed = Boolean(collapsedDays[group.date]);
            return (
              <div
                key={group.date}
                className="bento-card overflow-hidden"
              >
                {/* 单日分组头部汇总 */}
                <button
                  type="button"
                  onClick={() => toggleDay(group.date)}
                  className="w-full px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-[var(--surface-muted)]/35 hover:bg-[var(--surface-muted)]/60 transition cursor-pointer text-left"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {collapsed ? (
                      <ChevronRight className="w-4 h-4 text-[var(--fg-muted)] shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[var(--fg-muted)] shrink-0" />
                    )}
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-1.5 font-semibold text-sm text-[var(--fg)]">
                        <CalendarDays className="w-4 h-4 text-[var(--fg-muted)] shrink-0" />
                        <span>{formatDayHeading(group.date, isEn)}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="px-2 py-px rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--fg-muted)]">
                          {t("sessionsDailyCount", {
                            count: group.sessions.length,
                          })}
                        </span>
                        {group.models.slice(0, 3).map((model) => (
                          <span
                            key={model}
                            className="px-2 py-px rounded-full bg-[var(--surface)] border border-[var(--border)] text-[10px] text-[var(--fg-muted)] truncate max-w-40"
                          >
                            {model}
                          </span>
                        ))}
                        {group.models.length > 3 && (
                          <span className="text-[10px] text-[var(--fg-muted)]">
                            +{group.models.length - 3}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 右侧单日三块汇总 */}
                  <div className="flex flex-wrap items-center gap-5 tabular-nums ml-auto">
                    <div className="text-right" title={hoverTip}>
                      <div className="text-[10px] text-[var(--fg-muted)]">
                        {t("sessionsDayQuotaLabel")}
                      </div>
                      <div className="text-xs font-semibold text-[var(--fg)] mt-0.5 flex items-center gap-2 justify-end">
                        <span>
                          {t("quotaShort5h")}{" "}
                          {formatApproxQuota(group.day5hRatio, approxWord)}
                        </span>
                        <span className="opacity-35">·</span>
                        <span>
                          {t("quotaShortWeek")}{" "}
                          {formatApproxQuota(group.dayWkRatio, approxWord)}
                        </span>
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-[10px] text-[var(--fg-muted)]">
                        {t("sessionsDayTokensLabel")}
                      </div>
                      <div className="text-sm font-bold text-[var(--fg)] mt-0.5">
                        {formatExact(group.dayTokens)}
                      </div>
                    </div>

                    {showEstimatedCost && (
                      <div className="text-right">
                        <div className="text-[10px] text-[var(--fg-muted)]">
                          {t("sessionsDayCostLabel")}
                        </div>
                        <div className="mt-0.5">
                          <span className="inline-flex px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
                            {formatCostFine(group.dayCost)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </button>

                {/* 当日会话卡片列表 */}
                {!collapsed && (
                  <div className="p-3.5 space-y-2.5 border-t border-[var(--border)] bg-[var(--surface-muted)]/15">
                    {group.sessions.map(renderSessionCard)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2.5">
          {pagedSessions.map(renderSessionCard)}
        </div>
      )}

      {/* 分页控件 */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-[var(--fg-muted)] pt-1">
          <span className="tabular-nums">
            {t("paginationPageInfo", {
              page: safePage,
              totalPages,
              total: filteredSessions.length,
            })}
          </span>
          <div className="flex items-center gap-2">
            <button
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 rounded-full border border-[var(--border)] bg-[var(--surface)] disabled:opacity-40 hover:bg-[var(--surface-muted)] transition cursor-pointer disabled:cursor-not-allowed"
            >
              {t("paginationPrev")}
            </button>
            <button
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1 rounded-full border border-[var(--border)] bg-[var(--surface)] disabled:opacity-40 hover:bg-[var(--surface-muted)] transition cursor-pointer disabled:cursor-not-allowed"
            >
              {t("paginationNext")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
