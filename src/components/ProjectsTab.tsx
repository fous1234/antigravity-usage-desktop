import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  FolderGit2,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  api,
  extractLocalDateKey,
  formatExact,
  formatPercent,
  formatTokens,
  formatUsd,
  Granularity,
  ProjectDetailResponse,
  ProjectUsage,
  SessionRow,
} from "../types";
import { useI18n } from "../i18n";

type SortKey =
  | "name"
  | "sessions"
  | "calls"
  | "totalTokens"
  | "cacheHitRate"
  | "cost";

interface Props {
  projects: ProjectUsage[];
  startDate: string | null;
  endDate: string | null;
  granularity: Granularity;
  onGranularityChange: (g: Granularity) => void;
  showEstimatedCost: boolean;
  onOpenSessionDetail: (conversationId: string) => void;
}

export function ProjectsTab({
  projects,
  startDate,
  endDate,
  granularity,
  onGranularityChange,
  showEstimatedCost,
  onOpenSessionDetail,
}: Props) {
  const { t } = useI18n();
  const [sortKey, setSortKey] = useState<SortKey>("totalTokens");
  const [sortAsc, setSortAsc] = useState(false);

  // 当前下钻选中的项目路径（null 表示处于项目总表视图）
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [detail, setDetail] = useState<ProjectDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [expandedDays, setExpandedDays] = useState<Record<string, boolean>>({});

  // 按本机日期（YYYY-MM-DD）分组折叠项目关联会话
  const groupedSessions = useMemo(() => {
    if (!detail) return [];
    const map = new Map<
      string,
      {
        date: string;
        sessions: SessionRow[];
        totalTokens: number;
        estimatedCostUsd: number;
      }
    >();
    for (const s of detail.sessions) {
      const dateKey = extractLocalDateKey(s.lastActiveAt);
      let grp = map.get(dateKey);
      if (!grp) {
        grp = { date: dateKey, sessions: [], totalTokens: 0, estimatedCostUsd: 0 };
        map.set(dateKey, grp);
      }
      grp.sessions.push(s);
      grp.totalTokens += s.totalMetrics.totalTokens;
      grp.estimatedCostUsd += s.totalMetrics.estimatedCostUsd;
    }
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [detail]);

  // 每次进入新项目或数据更新时，默认仅展开最新 1 天
  useEffect(() => {
    if (groupedSessions.length === 0) {
      setExpandedDays({});
      return;
    }
    const next: Record<string, boolean> = {};
    groupedSessions.forEach((g, idx) => {
      next[g.date] = idx === 0;
    });
    setExpandedDays(next);
  }, [groupedSessions]);

  useEffect(() => {
    if (selectedPath === null) {
      setDetail(null);
      setDetailError(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    setDetailError(null);

    api
      .getProjectDetail(selectedPath, startDate, endDate, granularity)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch((e) => {
        if (!cancelled) {
          setDetailError(t("projectDetailFailed", { err: String(e) }));
        }
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedPath, startDate, endDate, granularity, t]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(key === "name");
    }
  };

  const sortedProjects = useMemo(() => {
    const list = [...projects];
    list.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "name":
          cmp = a.projectName.localeCompare(b.projectName);
          break;
        case "sessions":
          cmp = a.sessionCount - b.sessionCount;
          break;
        case "calls":
          cmp = a.metrics.calls - b.metrics.calls;
          break;
        case "cacheHitRate":
          cmp = a.metrics.cacheHitRate - b.metrics.cacheHitRate;
          break;
        case "cost":
          cmp = a.metrics.estimatedCostUsd - b.metrics.estimatedCostUsd;
          break;
        default:
          cmp = a.metrics.totalTokens - b.metrics.totalTokens;
          break;
      }
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [projects, sortKey, sortAsc]);

  // 项目下钻详情视图
  if (selectedPath !== null) {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSelectedPath(null)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {t("projectBackToList")}
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                <FolderGit2 className="w-4 h-4 text-indigo-500 shrink-0" />
                <span className="truncate">
                  {detail?.projectName ?? selectedPath}
                </span>
              </div>
              {selectedPath && (
                <div className="text-xs text-slate-400 truncate font-mono">
                  {selectedPath}
                </div>
              )}
            </div>
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-900">
            {(
              [
                ["day", t("granDay")],
                ["week", t("granWeek")],
                ["month", t("granMonth")],
              ] as [Granularity, string][]
            ).map(([g, label]) => (
              <button
                key={g}
                onClick={() => onGranularityChange(g)}
                className={`px-2.5 py-1 text-xs rounded-md transition cursor-pointer ${
                  granularity === g
                    ? "bg-indigo-600 text-white font-medium"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {detailLoading && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
            {t("projectDetailLoading")}
          </div>
        )}

        {detailError && (
          <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-4 text-xs text-rose-700 dark:text-rose-300">
            {detailError}
          </div>
        )}

        {!detailLoading && detail && (
          <>
            {/* 项目独立 KPI */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard
                label={t("colTotalTokens")}
                value={formatTokens(detail.summary.totalTokens)}
                sub={`${formatExact(detail.summary.calls)} calls · ${detail.sessionCount} sessions`}
              />
              <StatCard
                label={t("colCacheHitRate")}
                value={formatPercent(detail.summary.cacheHitRate)}
                sub={`${formatTokens(detail.summary.cacheReadTokens)} / ${formatTokens(detail.summary.totalInputTokens)}`}
              />
              <StatCard
                label={t("colOutput")}
                value={formatTokens(detail.summary.outputTokens)}
                sub={`${detail.activeDays}d active`}
              />
              {showEstimatedCost ? (
                <StatCard
                  label={t("colEstCost")}
                  value={formatUsd(detail.summary.estimatedCostUsd)}
                  sub={t("kpiEstCostSub")}
                />
              ) : (
                <StatCard
                  label={t("colRootSessions")}
                  value={formatExact(detail.sessionCount)}
                  sub={`${detail.activeDays}d active`}
                />
              )}
            </div>

            {/* 项目独立趋势图 */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100 mb-4">
                {t("projectDetailTrendTitle")}
              </h3>
              {detail.trend.length === 0 ? (
                <div className="h-52 flex items-center justify-center text-xs text-slate-400">
                  {t("trendEmpty")}
                </div>
              ) : (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={detail.trend}
                      margin={{ top: 6, right: 12, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#94a3b8"
                        opacity={0.2}
                      />
                      <XAxis
                        dataKey="bucket"
                        tick={{ fontSize: 11, fill: "#64748b" }}
                      />
                      <YAxis
                        tickFormatter={(v) => formatTokens(Number(v))}
                        tick={{ fontSize: 11, fill: "#64748b" }}
                        width={60}
                      />
                      <Tooltip
                        formatter={(value: unknown, name: unknown) => [
                          formatExact(Number(value ?? 0)),
                          String(name ?? ""),
                        ]}
                        contentStyle={{
                          borderRadius: 10,
                          border: "1px solid #334155",
                          backgroundColor: "#0f172a",
                          color: "#f8fafc",
                          fontSize: 12,
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar
                        dataKey="cacheReadTokens"
                        name={t("legendCacheRead")}
                        stackId="a"
                        fill="#6366f1"
                      />
                      <Bar
                        dataKey="inputTokens"
                        name={t("legendNewInput")}
                        stackId="a"
                        fill="#0ea5e9"
                      />
                      <Bar
                        dataKey="outputTokens"
                        name={t("legendOutput")}
                        stackId="a"
                        fill="#10b981"
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* 关联会话列表（按日期分组折叠，点击打开会话详情抽屉） */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  {t("projectDetailSessionsTitle", {
                    count: detail.sessions.length,
                  })}
                </h3>
                {groupedSessions.length > 1 && (
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      onClick={() => {
                        const all: Record<string, boolean> = {};
                        groupedSessions.forEach((g) => (all[g.date] = true));
                        setExpandedDays(all);
                      }}
                      className="text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      {t("projectExpandAll")}
                    </button>
                    <span className="text-slate-300 dark:text-slate-700">|</span>
                    <button
                      onClick={() => {
                        const none: Record<string, boolean> = {};
                        groupedSessions.forEach((g) => (none[g.date] = false));
                        setExpandedDays(none);
                      }}
                      className="text-slate-500 hover:underline cursor-pointer"
                    >
                      {t("projectCollapseAll")}
                    </button>
                  </div>
                )}
              </div>
              {detail.sessions.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  {t("sessionsEmpty")}
                </div>
              ) : (
                <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {groupedSessions.map((group) => {
                    const isOpen = !!expandedDays[group.date];
                    return (
                      <div key={group.date}>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedDays((prev) => ({
                              ...prev,
                              [group.date]: !prev[group.date],
                            }))
                          }
                          className="w-full px-5 py-2.5 bg-slate-50/80 dark:bg-slate-800/40 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 flex flex-wrap items-center justify-between gap-2 text-xs transition cursor-pointer"
                        >
                          <div className="flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200">
                            {isOpen ? (
                              <ChevronDown className="w-4 h-4 text-slate-400" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-slate-400" />
                            )}
                            <CalendarDays className="w-3.5 h-3.5 text-indigo-500" />
                            <span className="font-mono">{group.date}</span>
                            <span className="text-slate-400 font-normal">
                              ·{" "}
                              {t("projectDaySessionsCount", {
                                count: group.sessions.length,
                              })}
                            </span>
                          </div>
                          <div className="flex items-center gap-4 tabular-nums">
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              {formatTokens(group.totalTokens)}
                            </span>
                            {showEstimatedCost && (
                              <span className="w-16 text-right font-medium text-amber-600 dark:text-amber-400">
                                {formatUsd(group.estimatedCostUsd)}
                              </span>
                            )}
                          </div>
                        </button>

                        {isOpen && (
                          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                            {group.sessions.map((s) => (
                              <div
                                key={s.conversationId}
                                onClick={() => onOpenSessionDetail(s.conversationId)}
                                className="pl-10 pr-5 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer transition"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                    {s.title}
                                  </div>
                                  <div className="text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
                                    <span>{s.lastActiveAt}</span>
                                    <span className="font-mono">
                                      {s.conversationId.slice(0, 8)}
                                    </span>
                                    {s.models.length > 0 && (
                                      <span className="truncate">
                                        {s.models.join(", ")}
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <div className="flex items-center gap-4 text-right tabular-nums text-xs">
                                  <div>
                                    <div className="font-semibold text-slate-900 dark:text-white">
                                      {formatTokens(s.totalMetrics.totalTokens)}
                                    </div>
                                    <div className="text-[11px] text-slate-400">
                                      {t("sessionCallsHit", {
                                        calls: formatExact(s.totalMetrics.calls),
                                        rate: formatPercent(
                                          s.totalMetrics.cacheHitRate,
                                        ),
                                      })}
                                    </div>
                                  </div>
                                  {showEstimatedCost && (
                                    <div className="w-16 font-medium text-amber-600 dark:text-amber-400">
                                      {formatUsd(s.totalMetrics.estimatedCostUsd)}
                                    </div>
                                  )}
                                  <ChevronRight className="w-4 h-4 text-slate-400" />
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  if (projects.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-slate-500">
        {t("projectsEmpty")}
      </div>
    );
  }

  const grandTotal = projects.reduce((acc, p) => acc + p.metrics.totalTokens, 0);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            {t("projectsTitle", { count: projects.length })}
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {t("projectClickHint")}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <SortableTh
                  label={t("colProject")}
                  active={sortKey === "name"}
                  asc={sortAsc}
                  align="left"
                  onClick={() => handleSort("name")}
                />
                <SortableTh
                  label={t("colRootSessions")}
                  active={sortKey === "sessions"}
                  asc={sortAsc}
                  onClick={() => handleSort("sessions")}
                />
                <SortableTh
                  label={t("colCalls")}
                  active={sortKey === "calls"}
                  asc={sortAsc}
                  onClick={() => handleSort("calls")}
                />
                <SortableTh
                  label={t("colTotalTokens")}
                  active={sortKey === "totalTokens"}
                  asc={sortAsc}
                  onClick={() => handleSort("totalTokens")}
                />
                <th className="py-3 px-3 font-medium text-right">
                  {t("colShare")}
                </th>
                <th className="py-3 px-3 font-medium text-right">
                  {t("colNewInput")}
                </th>
                <th className="py-3 px-3 font-medium text-right">
                  {t("colCacheRead")}
                </th>
                <th className="py-3 px-3 font-medium text-right">
                  {t("colOutput")}
                </th>
                <SortableTh
                  label={t("colCacheHitRate")}
                  active={sortKey === "cacheHitRate"}
                  asc={sortAsc}
                  onClick={() => handleSort("cacheHitRate")}
                />
                {showEstimatedCost && (
                  <SortableTh
                    label={t("colEstCost")}
                    active={sortKey === "cost"}
                    asc={sortAsc}
                    onClick={() => handleSort("cost")}
                  />
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {sortedProjects.map((p) => {
                const ratio =
                  grandTotal > 0 ? p.metrics.totalTokens / grandTotal : 0;
                return (
                  <tr
                    key={`${p.projectPath}-${p.projectName}`}
                    onClick={() => setSelectedPath(p.projectPath)}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition cursor-pointer"
                  >
                    <td className="py-3 px-4 max-w-xs">
                      <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
                        <FolderGit2 className="w-4 h-4 text-indigo-500 shrink-0" />
                        <span className="truncate">{p.projectName}</span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0 ml-auto" />
                      </div>
                      {p.projectPath && (
                        <div
                          className="text-xs text-slate-400 truncate mt-0.5 select-text"
                          title={p.projectPath}
                        >
                          {p.projectPath}
                        </div>
                      )}
                      <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-indigo-500 rounded-full"
                          style={{ width: `${Math.max(ratio * 100, 1)}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                      {p.sessionCount}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                      {formatExact(p.metrics.calls)}
                    </td>
                    <td
                      className="py-3 px-3 text-right tabular-nums font-semibold text-slate-900 dark:text-white"
                      title={formatExact(p.metrics.totalTokens)}
                    >
                      {formatTokens(p.metrics.totalTokens)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-500">
                      {formatPercent(ratio)}
                    </td>
                    <td
                      className="py-3 px-3 text-right tabular-nums text-slate-600 dark:text-slate-300"
                      title={formatExact(p.metrics.inputTokens)}
                    >
                      {formatTokens(p.metrics.inputTokens)}
                    </td>
                    <td
                      className="py-3 px-3 text-right tabular-nums text-indigo-600 dark:text-indigo-400"
                      title={formatExact(p.metrics.cacheReadTokens)}
                    >
                      {formatTokens(p.metrics.cacheReadTokens)}
                    </td>
                    <td
                      className="py-3 px-3 text-right tabular-nums text-emerald-600 dark:text-emerald-400"
                      title={formatExact(p.metrics.outputTokens)}
                    >
                      {formatTokens(p.metrics.outputTokens)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums font-medium text-slate-700 dark:text-slate-200">
                      {formatPercent(p.metrics.cacheHitRate)}
                    </td>
                    {showEstimatedCost && (
                      <td className="py-3 px-4 text-right tabular-nums font-medium text-amber-600 dark:text-amber-400">
                        {formatUsd(p.metrics.estimatedCostUsd)}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function SortableTh({
  label,
  active,
  asc,
  align = "right",
  onClick,
}: {
  label: string;
  active: boolean;
  asc: boolean;
  align?: "left" | "right";
  onClick: () => void;
}) {
  return (
    <th
      onClick={onClick}
      className={`py-3 ${align === "left" ? "px-4 text-left" : "px-3 text-right"} font-medium cursor-pointer select-none hover:text-slate-900 dark:hover:text-white transition`}
    >
      <span
        className={`inline-flex items-center gap-1 ${
          align === "left" ? "" : "justify-end"
        }`}
      >
        {label}
        {active ? (
          asc ? (
            <ArrowUp className="w-3 h-3 text-indigo-500" />
          ) : (
            <ArrowDown className="w-3 h-3 text-indigo-500" />
          )
        ) : (
          <ArrowUpDown className="w-3 h-3 opacity-35" />
        )}
      </span>
    </th>
  );
}

function StatCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
      <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
      <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
        {value}
      </div>
      <div className="text-xs text-slate-400 mt-1 truncate">{sub}</div>
    </div>
  );
}
