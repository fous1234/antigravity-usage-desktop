import { useEffect, useMemo, useState } from "react";
import {
  Bot,
  ChevronDown,
  ChevronRight,
  FileSearch,
  MessageSquare,
  RotateCcw,
  Search,
} from "lucide-react";
import {
  formatExact,
  formatPercent,
  formatTokens,
  formatUsd,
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

export function SessionsTab({
  sessions,
  search,
  onSearchChange,
  sortBy,
  onSortByChange,
  showEstimatedCost,
  onOpenSessionDetail,
}: Props) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [projectFilter, setProjectFilter] = useState<string>("");
  const [modelFilter, setModelFilter] = useState<string>("");
  const [pageSize, setPageSize] = useState<number>(20);
  const [page, setPage] = useState<number>(1);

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

  const hasActiveFilter = Boolean(search || projectFilter || modelFilter);

  const toggle = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-4">
      {/* 搜索、项目/模型多维筛选与排序工具栏（Bento 筛选卡） */}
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

        {/* 筛选结果摘要胶囊（左侧竖条层次） */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--fg-muted)] pt-2.5 border-t border-[var(--border-subtle)]">
          <div className="flex flex-wrap items-center gap-2 tabular-nums">
            <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)]">
              <span className="w-0.5 h-3.5 rounded-full bg-zinc-900 dark:bg-zinc-200" />
              <span>
                {t("sessionsFilterSummary", {
                  count: formatExact(filteredSessions.length),
                  tokens: formatTokens(filteredTotals.totalTokens),
                })}
              </span>
            </span>
            {showEstimatedCost && (
              <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] font-medium text-[var(--fg)]">
                <span className="w-0.5 h-3.5 rounded-full bg-amber-500" />
                <span>{formatUsd(filteredTotals.totalCost)}</span>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="px-2.5 py-1 text-xs rounded-full border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--fg)]"
            >
              {[20, 50, 100].map((size) => (
                <option key={size} value={size}>
                  {t("paginationPerPage", { size })}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 会话列表 */}
      {filteredSessions.length === 0 ? (
        <div className="bento-card p-12 text-center text-sm text-[var(--fg-muted)]">
          {t("sessionsEmpty")}
        </div>
      ) : (
        <div className="space-y-2.5">
          {pagedSessions.map((s) => {
            const hasChildren = s.children.length > 0;
            const isOpen = !!expanded[s.conversationId];

            return (
              <div
                key={s.conversationId}
                className="bento-card overflow-hidden"
              >
                <div
                  onClick={() => hasChildren && toggle(s.conversationId)}
                  className={`px-4 py-3.5 flex flex-wrap items-center justify-between gap-4 ${
                    hasChildren
                      ? "cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition"
                      : ""
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <div className="mt-0.5 text-slate-400 w-4 shrink-0">
                      {hasChildren ? (
                        isOpen ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )
                      ) : (
                        <MessageSquare className="w-3.5 h-3.5 opacity-50" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="font-medium text-sm text-slate-900 dark:text-slate-100 truncate max-w-xl select-text"
                          title={s.title}
                        >
                          {s.title}
                        </span>
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {s.projectName}
                        </span>
                        {s.subagentCount > 0 && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300">
                            {t("badgeSubagent", { count: s.subagentCount })}
                          </span>
                        )}
                        {s.sideQuestionCount > 0 && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-300">
                            {t("badgeSideQuestion", {
                              count: s.sideQuestionCount,
                            })}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                        <span>{s.lastActiveAt || "-"}</span>
                        <span>·</span>
                        <span>{s.models.join(", ")}</span>
                      </div>
                    </div>
                  </div>

                  {/* 右侧合并统计 */}
                  <div className="flex items-center gap-5 text-right shrink-0">
                    <div>
                      <div
                        className="text-sm font-semibold tabular-nums text-slate-900 dark:text-white"
                        title={t("sessionMergedTitle", {
                          exact: formatExact(s.totalMetrics.totalTokens),
                        })}
                      >
                        {formatTokens(s.totalMetrics.totalTokens)}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        {t("sessionCallsHit", {
                          calls: formatExact(s.totalMetrics.calls),
                          rate: formatPercent(s.totalMetrics.cacheHitRate),
                        })}
                      </div>
                    </div>
                    {showEstimatedCost && (
                      <div className="w-16 text-xs font-medium tabular-nums text-amber-600 dark:text-amber-400">
                        {formatUsd(s.totalMetrics.estimatedCostUsd)}
                      </div>
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenSessionDetail(s.conversationId);
                      }}
                      className="px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:text-indigo-600 dark:hover:text-indigo-400 text-slate-600 dark:text-slate-300 flex items-center gap-1 cursor-pointer transition"
                    >
                      <FileSearch className="w-3.5 h-3.5" />
                      {t("btnViewDetail")}
                    </button>
                  </div>
                </div>

                {/* 展开后的主会话自身 + 子智能体/追问拆解 */}
                {hasChildren && isOpen && (
                  <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 px-5 py-3 space-y-2">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                      {t("sessionChildrenTitle", {
                        count: 1 + s.children.length,
                      })}
                    </div>

                    {/* 主会话自身行 */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs py-1.5 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <MessageSquare className="w-3.5 h-3.5 text-sky-500" />
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {t("sessionOwnLabel")}
                        </span>
                        <span className="text-slate-400 font-mono">
                          {s.conversationId.slice(0, 8)}
                        </span>
                      </div>
                      <div className="flex items-center gap-4 tabular-nums text-slate-600 dark:text-slate-300">
                        <span>
                          {t("sessionUnitCalls", { count: s.ownMetrics.calls })}
                        </span>
                        <span>
                          {t("sessionUnitTotal", {
                            val: formatTokens(s.ownMetrics.totalTokens),
                          })}
                        </span>
                        <span className="text-indigo-600 dark:text-indigo-400">
                          {t("sessionUnitCache", {
                            rate: formatPercent(s.ownMetrics.cacheHitRate),
                          })}
                        </span>
                        {showEstimatedCost && (
                          <span className="text-amber-600 dark:text-amber-400 w-14 text-right">
                            {formatUsd(s.ownMetrics.estimatedCostUsd)}
                          </span>
                        )}
                        <button
                          onClick={() => onOpenSessionDetail(s.conversationId)}
                          className="text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                        >
                          {t("btnViewDetail")}
                        </button>
                      </div>
                    </div>

                    {/* 子智能体与侧边追问行 */}
                    {s.children.map((c) => (
                      <div
                        key={c.conversationId}
                        className="flex flex-wrap items-center justify-between gap-2 text-xs py-1.5 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Bot
                            className={`w-3.5 h-3.5 shrink-0 ${
                              c.isSideQuestion
                                ? "text-purple-500"
                                : "text-indigo-500"
                            }`}
                          />
                          <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                            {c.agentName}
                          </span>
                          <span className="text-slate-400 font-mono">
                            {c.conversationId.slice(0, 8)}
                          </span>
                          <span className="text-slate-400 truncate hidden sm:inline">
                            ({c.models.join(", ")})
                          </span>
                        </div>
                        <div className="flex items-center gap-4 tabular-nums text-slate-600 dark:text-slate-300">
                          <span>
                            {t("sessionUnitCalls", { count: c.metrics.calls })}
                          </span>
                          <span>
                            {t("sessionUnitTotal", {
                              val: formatTokens(c.metrics.totalTokens),
                            })}
                          </span>
                          <span className="text-indigo-600 dark:text-indigo-400">
                            {t("sessionUnitCache", {
                              rate: formatPercent(c.metrics.cacheHitRate),
                            })}
                          </span>
                          {showEstimatedCost && (
                            <span className="text-amber-600 dark:text-amber-400 w-14 text-right">
                              {formatUsd(c.metrics.estimatedCostUsd)}
                            </span>
                          )}
                          <button
                            onClick={() => onOpenSessionDetail(c.conversationId)}
                            className="text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                          >
                            {t("btnViewDetail")}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-[var(--fg-muted)]">
              <span className="tabular-nums">
                {t("paginationPageInfo", {
                  page: safePage,
                  totalPages,
                  total: formatExact(filteredSessions.length),
                })}
              </span>
              <div className="flex items-center gap-2">
                <button
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3.5 py-1 rounded-full border border-[var(--border)] bg-[var(--surface)] disabled:opacity-40 hover:bg-[var(--surface-muted)] cursor-pointer disabled:cursor-not-allowed transition"
                >
                  {t("paginationPrev")}
                </button>
                <button
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3.5 py-1 rounded-full border border-[var(--border)] bg-[var(--surface)] disabled:opacity-40 hover:bg-[var(--surface-muted)] cursor-pointer disabled:cursor-not-allowed transition"
                >
                  {t("paginationNext")}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
