import { useMemo, useState } from "react";
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  FolderGit2,
  GitBranch,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  api,
  formatBytes,
  formatCredits,
  formatExact,
  formatPercent,
  formatTokens,
  formatUsd,
  QoderSessionDetailResponse,
  QoderSessionRow,
  QoderSessionsResponse,
} from "../types";
import { useI18n } from "../i18n";

interface Props {
  data: QoderSessionsResponse | null;
  qoderEnabled: boolean;
  showEstimatedCost: boolean;
  projectFilter: string;
  modelFilter: string;
  onProjectFilterChange: (v: string) => void;
  onModelFilterChange: (v: string) => void;
  onGoSettings: () => void;
}

function formatTimeShort(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "--:--";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function formatTimeFull(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "--";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
}

export function QoderSessionsTab({
  data,
  qoderEnabled,
  showEstimatedCost,
  projectFilter,
  modelFilter,
  onProjectFilterChange,
  onModelFilterChange,
  onGoSettings,
}: Props) {
  const { t } = useI18n();
  const [collapsedDates, setCollapsedDates] = useState<Record<string, boolean>>({});
  const [expandedSubs, setExpandedSubs] = useState<Record<string, boolean>>({});
  const [detail, setDetail] = useState<QoderSessionDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const groupedByDate = useMemo(() => {
    const items = data?.items ?? [];
    const map = new Map<string, QoderSessionRow[]>();
    for (const row of items) {
      const list = map.get(row.localDate) ?? [];
      list.push(row);
      map.set(row.localDate, list);
    }
    return Array.from(map.entries());
  }, [data]);

  const openDetail = async (sessionId: string) => {
    setDetailLoading(true);
    try {
      const res = await api.getQoderSessionDetail(sessionId);
      setDetail(res);
    } catch {
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  if (!qoderEnabled || !data || !data.dirDetected) {
    return (
      <div className="bento-card p-12 text-center space-y-3">
        <div className="text-sm font-semibold">
          {!qoderEnabled ? t("qoderDisabledTitle") : t("qoderNotDetectedTitle")}
        </div>
        <p className="text-xs text-[var(--fg-muted)] max-w-md mx-auto">
          {!qoderEnabled ? t("qoderDisabledDesc") : t("qoderNotDetectedDesc")}
        </p>
        <button
          onClick={onGoSettings}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 transition cursor-pointer"
        >
          <Settings className="w-3.5 h-3.5" />
          {t("qoderGoSettings")}
        </button>
      </div>
    );
  }

  const modeBadgeLabel = (mode: string) => {
    if (mode === "tokenplan") return t("qoderModeTokenPlan");
    if (mode === "free") return t("qoderModeFree");
    if (mode === "custom") return t("qoderModeCustom");
    if (mode === "official") return t("qoderModeOfficial");
    return t("qoderModeUnclassified");
  };

  return (
    <div className="space-y-4">
      {/* 筛选栏（.bento-card 紧凑布局） */}
      <div className="bento-card px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={projectFilter}
            onChange={(e) => onProjectFilterChange(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-full border border-[var(--border)] bg-[var(--surface-muted)]/60 text-[var(--fg)] cursor-pointer"
          >
            <option value="">{t("qoderAllProjects")}</option>
            {data.availableProjects.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={modelFilter}
            onChange={(e) => onModelFilterChange(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-full border border-[var(--border)] bg-[var(--surface-muted)]/60 text-[var(--fg)] font-mono cursor-pointer"
          >
            <option value="">{t("qoderAllModels")}</option>
            {data.availableModels.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <div className="text-xs text-[var(--fg-muted)] tabular-nums">
          {t("sessionsDailyCount", { count: data.total })}
        </div>
      </div>

      {/* 按日折叠分组卡片流（对齐 Antigravity v0.6 SessionsTab） */}
      {groupedByDate.length === 0 ? (
        <div className="bento-card p-12 text-center text-sm text-[var(--fg-muted)]">
          {t("qoderEmptyRange")}
        </div>
      ) : (
        <div className="space-y-4">
          {groupedByDate.map(([dateKey, rows]) => {
            const isCollapsed = !!collapsedDates[dateKey];
            const dayTokens = rows.reduce((s, r) => s + r.metrics.totalTokens, 0);
            const dayCredits = rows.reduce((s, r) => s + r.credits, 0);
            const dayCalls = rows.reduce((s, r) => s + r.metrics.calls, 0);
            const dayCost = rows.reduce((s, r) => s + r.metrics.estimatedCostUsd, 0);
            const dayPriced = rows.some((r) => r.pricingMatched);

            return (
              <div
                key={dateKey}
                className="bento-card overflow-hidden"
              >
                <button
                  onClick={() =>
                    setCollapsedDates((prev) => ({ ...prev, [dateKey]: !prev[dateKey] }))
                  }
                  className="w-full px-5 py-3.5 bg-[var(--surface-muted)]/45 flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer hover:bg-[var(--surface-muted)]/75 transition"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    {isCollapsed ? (
                      <ChevronRight className="w-4 h-4 text-[var(--fg-muted)]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[var(--fg-muted)]" />
                    )}
                    <CalendarDays className="w-3.5 h-3.5 text-[var(--fg-muted)]" />
                    <span className="tabular-nums text-[13px]">{dateKey}</span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-normal bg-[var(--surface)] border border-[var(--border)] text-[var(--fg-muted)]">
                      {t("sessionsDailyCount", { count: rows.length })}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-xs tabular-nums">
                    <span className="text-[var(--fg-muted)]">
                      {t("qoderMetricCalls", { count: dayCalls })}
                    </span>
                    {dayCredits > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-medium text-[11px]">
                        {formatCredits(dayCredits)} cr
                      </span>
                    )}
                    {dayTokens > 0 && (
                      <span className="font-semibold text-[13px]">{formatTokens(dayTokens)}</span>
                    )}
                    {showEstimatedCost && dayPriced && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-medium text-[11px]">
                        {formatUsd(dayCost)}
                      </span>
                    )}
                  </div>
                </button>

                {!isCollapsed && (
                  <div className="p-3.5 space-y-2.5 bg-[var(--surface-muted)]/15">
                    {rows.map((row) => {
                      const totalSafe = Math.max(1, row.metrics.totalTokens);
                      const inPct = (row.metrics.inputTokens / totalSafe) * 100;
                      const cachePct = (row.metrics.cacheReadTokens / totalSafe) * 100;
                      const outPct = (row.metrics.outputTokens / totalSafe) * 100;
                      const subsOpen = !!expandedSubs[row.sessionId];

                      return (
                        <div
                          key={row.sessionId}
                          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:border-zinc-400/70 dark:hover:border-zinc-600 p-3.5 space-y-2.5 transition"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div
                              onClick={() => openDetail(row.sessionId)}
                              className="min-w-0 flex-1 cursor-pointer group"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-semibold group-hover:underline">
                                  {row.projectName}
                                </span>
                                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[var(--surface-muted)] text-[var(--fg-muted)]">
                                  {t("qoderSessionIdPrefix")} #{row.shortId}
                                </span>
                                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full border border-[var(--border)] text-[var(--fg-muted)]">
                                  {row.primaryModel}
                                </span>
                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-900/6 dark:bg-zinc-100/10 text-[var(--fg-muted)]">
                                  {modeBadgeLabel(row.planMode)}
                                </span>
                                {row.subagentCount > 0 && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setExpandedSubs((prev) => ({
                                        ...prev,
                                        [row.sessionId]: !prev[row.sessionId],
                                      }));
                                    }}
                                    className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 cursor-pointer"
                                  >
                                    <GitBranch className="w-3 h-3" />
                                    {t("qoderSubagentCount", { count: row.subagentCount })}
                                  </button>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[11px] text-[var(--fg-muted)] tabular-nums">
                                <span className="inline-flex items-center gap-1 truncate max-w-64" title={row.projectPath}>
                                  <FolderGit2 className="w-3 h-3 shrink-0" />
                                  <span className="truncate">{row.projectPath}</span>
                                </span>
                                <span>{formatTimeShort(row.lastActivityMs)}</span>
                                <span>{t("sessionsTurnsLabel", { count: row.metrics.calls })}</span>
                                <span>{formatBytes(row.logSizeBytes)}</span>
                              </div>
                            </div>

                            <div
                              onClick={() => openDetail(row.sessionId)}
                              className="text-right shrink-0 cursor-pointer space-y-1.5 min-w-48"
                            >
                              <div className="flex items-center justify-end gap-2 text-xs tabular-nums">
                                <span
                                  className="font-semibold text-[13px]"
                                  title={formatExact(row.metrics.totalTokens)}
                                >
                                  {formatTokens(row.metrics.totalTokens)}
                                </span>
                                {row.hasEstimated && (
                                  <span className="px-1.5 py-0.5 rounded-md text-[10px] bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300">
                                    {t("qoderEstBadge")}
                                  </span>
                                )}
                                {row.hasTokenUsage && (
                                  <span className="text-[11px] text-teal-600 dark:text-teal-400 font-medium">
                                    {formatPercent(row.metrics.cacheHitRate)}
                                  </span>
                                )}
                                {row.credits > 0 && (
                                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300">
                                    {formatCredits(row.credits)} cr
                                  </span>
                                )}
                                {showEstimatedCost && row.pricingMatched && (
                                  <span className="text-[11px] text-[var(--fg-muted)]">
                                    {formatUsd(row.metrics.estimatedCostUsd)}
                                  </span>
                                )}
                              </div>
                              <div className="h-1.5 w-full rounded-full overflow-hidden bg-[var(--surface-muted)] flex gap-0.5">
                                {cachePct > 0 && (
                                  <div className="bg-zinc-800 dark:bg-zinc-200 h-full" style={{ width: `${cachePct}%` }} />
                                )}
                                {inPct > 0 && (
                                  <div className="bg-sky-500 h-full" style={{ width: `${inPct}%` }} />
                                )}
                                {outPct > 0 && (
                                  <div className="bg-teal-500 h-full" style={{ width: `${outPct}%` }} />
                                )}
                              </div>
                            </div>
                          </div>

                          {/* 子智能体列表 */}
                          {subsOpen && row.subagents.length > 0 && (
                            <div className="ml-4 pl-3 border-l-2 border-[var(--border)] space-y-1.5 pt-1">
                              {row.subagents.map((sub) => (
                                <div
                                  key={sub.sessionId}
                                  className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--fg-muted)] py-1"
                                >
                                  <div className="flex items-center gap-2 font-mono">
                                    <span className="px-1.5 py-0.5 rounded bg-[var(--surface-muted)]">
                                      {t("qoderSubagentTag")} #{sub.shortId}
                                    </span>
                                    <span>{sub.primaryModel}</span>
                                    <span>{t("sessionsTurnsLabel", { count: sub.metrics.calls })}</span>
                                    <span>{formatBytes(sub.logSizeBytes)}</span>
                                  </div>
                                  <div className="tabular-nums flex items-center gap-2">
                                    <span className="font-medium text-[var(--fg)]">
                                      {formatTokens(sub.metrics.totalTokens)}
                                    </span>
                                    <span>{formatPercent(sub.metrics.cacheHitRate)}</span>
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
            );
          })}
        </div>
      )}

      {/* 右侧逐次调用时间线抽屉（零对话正文） */}
      {(detail || detailLoading) && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex justify-end"
          onClick={() => setDetail(null)}
        >
          <div
            className="w-full max-w-2xl h-full bg-[var(--surface)] border-l border-[var(--border)] shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate">
                  {t("qoderDetailTitle")} {detail ? `#${detail.shortId}` : ""}
                </div>
                {detail && (
                  <div className="text-[11px] text-[var(--fg-muted)] truncate mt-0.5">
                    {detail.projectPath} · {detail.primaryModel} · {formatBytes(detail.logSizeBytes)}
                  </div>
                )}
              </div>
              <button
                onClick={() => setDetail(null)}
                className="p-1.5 rounded-lg hover:bg-[var(--surface-muted)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-2.5 bg-emerald-50/70 dark:bg-emerald-950/30 border-b border-[var(--border)] text-[11px] text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>{t("qoderDetailPrivacyNote")}</span>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {detailLoading || !detail ? (
                <div className="text-xs text-[var(--fg-muted)] text-center py-10">
                  {t("scanning")}
                </div>
              ) : (
                <div className="space-y-2">
                  {detail.events.map((ev, idx) => (
                    <div
                      key={ev.eventKey}
                      className="rounded-xl border border-[var(--border)] p-3 text-xs space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono text-[var(--fg-muted)]">
                            #{idx + 1}
                          </span>
                          <span className="font-mono text-[11px]">{ev.modelDisplay}</span>
                          {ev.isSubagent && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-[10px]">
                              {t("qoderSubagentTag")} {ev.subagentShortId ?? ""}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-[var(--fg-muted)] tabular-nums">
                          {formatTimeFull(ev.timestampMs)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] tabular-nums text-[var(--fg-muted)]">
                        <span className="font-semibold text-[var(--fg)]">
                          {ev.isEstimated ? "~" : ""}
                          {formatExact(ev.totalTokens)} Tokens
                        </span>
                        {ev.isEstimated && (
                          <span className="px-1 py-0.5 rounded text-[10px] bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300">
                            {t("qoderEstBadge")}
                          </span>
                        )}
                        <span className="text-sky-600 dark:text-sky-400">
                          {t("legendNewInput")} {formatExact(ev.inputTokens)}
                        </span>
                        {ev.hasTokenUsage && (
                          <span className="text-emerald-600 dark:text-emerald-400">
                            {t("legendCacheRead")} {formatExact(ev.cacheReadTokens)}
                          </span>
                        )}
                        <span className="text-violet-600 dark:text-violet-400">
                          {t("legendOutput")} {formatExact(ev.outputTokens)}
                        </span>
                        {ev.credits > 0 && (
                          <span className="font-medium text-amber-600 dark:text-amber-400">
                            {formatCredits(ev.credits)} Credits
                          </span>
                        )}
                        {ev.contextUsageRatio !== null && (
                          <span>
                            {t("qoderContextRatio")} {(ev.contextUsageRatio * 100).toFixed(1)}%
                          </span>
                        )}
                        {showEstimatedCost && ev.pricingMatched && (
                          <span>{formatUsd(ev.estimatedCostUsd)}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
