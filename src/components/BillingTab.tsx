import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock,
  Flame,
} from "lucide-react";
import {
  BillingPeriod,
  BillingSummaryResponse,
  DailyQuotaRow,
  formatDeltaRatio,
  formatExact,
  formatPercent,
  formatQuotaPercent,
  formatTokens,
  formatUsd,
  QuotaSummaryResponse,
} from "../types";
import { useI18n } from "../i18n";

type BillingSortKey =
  | "bucket"
  | "sessions"
  | "calls"
  | "totalTokens"
  | "cacheHitRate"
  | "cost";

interface Props {
  data: BillingSummaryResponse | null;
  quotaSummary: QuotaSummaryResponse | null;
  period: BillingPeriod;
  onPeriodChange: (p: BillingPeriod) => void;
  showEstimatedCost: boolean;
  onGoSettings: () => void;
}

export function BillingTab({
  data,
  quotaSummary,
  period,
  onPeriodChange,
  showEstimatedCost,
  onGoSettings,
}: Props) {
  const { t } = useI18n();
  const [sortKey, setSortKey] = useState<BillingSortKey>("bucket");
  const [sortAsc, setSortAsc] = useState(false);
  const [windowsExpanded, setWindowsExpanded] = useState(false);

  const dailyQuotaMap = useMemo(() => {
    const map = new Map<string, DailyQuotaRow>();
    if (quotaSummary) {
      for (const row of quotaSummary.dailyQuota) {
        map.set(row.date, row);
      }
    }
    return map;
  }, [quotaSummary]);

  const handleSort = (key: BillingSortKey) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(false);
    }
  };

  const sortedRows = useMemo(() => {
    if (!data) return [];
    const list = [...data.rows];
    list.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "bucket":
          cmp = a.bucket.localeCompare(b.bucket);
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
  }, [data, sortKey, sortAsc]);

  return (
    <div className="space-y-5">
      {/* 顶部按日/按月胶囊切换 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full border border-[var(--border)] p-0.5 bg-[var(--surface-muted)]">
          <button
            onClick={() => onPeriodChange("day")}
            className={`px-3.5 py-1.5 text-xs rounded-full transition cursor-pointer ${
              period === "day"
                ? "bg-[var(--surface)] text-[var(--fg)] font-medium shadow-xs"
                : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
            }`}
          >
            {t("billingPeriodDay")}
          </button>
          <button
            onClick={() => onPeriodChange("month")}
            className={`px-3.5 py-1.5 text-xs rounded-full transition cursor-pointer ${
              period === "month"
                ? "bg-[var(--surface)] text-[var(--fg)] font-medium shadow-xs"
                : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
            }`}
          >
            {t("billingPeriodMonth")}
          </button>
        </div>

        {quotaSummary && (
          <button
            onClick={onGoSettings}
            className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-[var(--fg-muted)] hover:text-[var(--fg)] transition cursor-pointer tabular-nums"
            title={t("quotaLocalEstimateBadge")}
          >
            <Clock className="w-3.5 h-3.5" />
            {quotaSummary.weeklyConfigured
              ? t("billingWeekSummaryBadge", {
                  pct: formatQuotaPercent(quotaSummary.currentWeek.ratio),
                  start: quotaSummary.currentWeek.startDate,
                  end: quotaSummary.currentWeek.endDate,
                })
              : `${t("quotaWeeklyLabel")}: ${
                  quotaSummary.metric === "cost"
                    ? formatUsd(quotaSummary.currentWeek.estimatedCostUsd)
                    : formatTokens(quotaSummary.currentWeek.totalTokens)
                }`}
          </button>
        )}
      </div>

      {!data || data.rows.length === 0 ? (
        <div className="bento-card p-12 text-center text-sm text-[var(--fg-muted)]">
          {t("billingEmpty")}
        </div>
      ) : (
        <>
          {/* 账单汇总 4 列 Bento 条带 */}
          <div className="bento-card grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border)]">
            <SummaryCell
              label={t("kpiTotalTokens")}
              value={formatTokens(data.summary.totalTokens)}
              sub={
                showEstimatedCost
                  ? `${formatExact(data.summary.calls)} calls · ${formatUsd(data.summary.estimatedCostUsd)}`
                  : `${formatExact(data.summary.calls)} calls`
              }
            />
            <SummaryCell
              label={
                period === "month"
                  ? t("billingKpiActiveMonths")
                  : t("billingKpiActiveDays")
              }
              value={formatExact(data.activePeriods)}
              sub={`${t("colCacheHitRate")} ${formatPercent(data.summary.cacheHitRate)}`}
            />
            <SummaryCell
              label={
                period === "month"
                  ? t("billingKpiAvgMonthly")
                  : t("billingKpiAvgDaily")
              }
              value={formatTokens(data.avgTokensPerPeriod)}
              sub={showEstimatedCost ? formatUsd(data.avgCostPerPeriod) : "—"}
            />
            <SummaryCell
              label={t("billingKpiPeakPeriod")}
              value={data.peakBucket ?? "—"}
              sub={
                data.peakBucket
                  ? showEstimatedCost
                    ? `${formatTokens(data.peakTokens)} · ${formatUsd(data.peakCostUsd)}`
                    : formatTokens(data.peakTokens)
                  : "—"
              }
            />
          </div>

          {/* 周期明细表 */}
          <div className="bento-card overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-[var(--fg-muted)]" />
                {t("billingTitle", { count: data.rows.length })}
              </h3>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-[var(--fg-muted)] bg-[var(--surface-muted)]/70 border-b border-[var(--border)]">
                  <tr>
                    <SortableTh
                      label={t("billingColPeriod")}
                      active={sortKey === "bucket"}
                      asc={sortAsc}
                      align="left"
                      onClick={() => handleSort("bucket")}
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
                    <th
                      className="py-3 px-3 font-medium text-right"
                      title={t("billingColDeltaTip")}
                    >
                      {t("billingColDelta")}
                    </th>
                    {period === "day" && (
                      <th
                        className="py-3 px-3 font-medium text-right"
                        title={t("billingColQuota5hTip")}
                      >
                        {t("billingColQuota5h")}
                      </th>
                    )}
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
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {sortedRows.map((row) => {
                    const delta = row.tokenDeltaRatio;
                    const deltaClass =
                      delta === null
                        ? "text-[var(--fg-muted)]"
                        : delta > 0
                          ? "text-rose-600 dark:text-rose-400 bg-rose-500/10"
                          : delta < 0
                            ? "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10"
                            : "text-[var(--fg-muted)] bg-[var(--surface-muted)]";

                    return (
                      <tr
                        key={row.bucket}
                        className="hover:bg-[var(--surface-muted)]/60 transition"
                      >
                        <td className="py-3.5 px-4 font-mono text-xs font-medium">
                          <div className="flex items-center gap-2">
                            <span>{row.bucket}</span>
                            {row.isPeak && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-sans px-2 py-0.5 rounded-full bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950 font-medium">
                                <Flame className="w-3 h-3" />
                                {t("billingPeakBadge")}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right tabular-nums text-[var(--fg-muted)]">
                          {formatExact(row.sessionCount)}
                        </td>
                        <td className="py-3.5 px-3 text-right tabular-nums text-[var(--fg-muted)]">
                          {formatExact(row.metrics.calls)}
                        </td>
                        <td
                          className="py-3.5 px-3 text-right tabular-nums font-semibold"
                          title={formatExact(row.metrics.totalTokens)}
                        >
                          {formatTokens(row.metrics.totalTokens)}
                        </td>
                        <td className="py-3.5 px-3 text-right tabular-nums">
                          {delta === null ? (
                            <span className="text-xs text-[var(--fg-muted)]">—</span>
                          ) : (
                            <span
                              className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded-full ${deltaClass}`}
                            >
                              {formatDeltaRatio(delta)}
                            </span>
                          )}
                        </td>
                        {period === "day" && (() => {
                          const dq = dailyQuotaMap.get(row.bucket);
                          const ratio = dq?.ratio ?? null;
                          const ratioClass =
                            ratio === null
                              ? "text-[var(--fg-muted)]"
                              : ratio >= 1
                                ? "text-amber-700 dark:text-amber-300 bg-amber-500/15 font-semibold"
                                : "text-[var(--fg)] bg-[var(--surface-muted)] font-medium";
                          return (
                            <td
                              className="py-3.5 px-3 text-right tabular-nums"
                              title={
                                quotaSummary?.window5hConfigured
                                  ? t("billingColQuota5hTip")
                                  : t("quotaNotConfigured")
                              }
                            >
                              {ratio !== null ? (
                                <div className="inline-flex items-center gap-1.5 justify-end">
                                  <span
                                    className={`inline-block text-[11px] px-2 py-0.5 rounded-full ${ratioClass}`}
                                  >
                                    {formatQuotaPercent(ratio)}
                                  </span>
                                  {dq && dq.windowCount > 0 && (
                                    <span className="text-[10px] text-[var(--fg-muted)]">
                                      {t("quotaWindowsCount", {
                                        count: dq.windowCount,
                                      })}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-xs text-[var(--fg-muted)]">
                                  {dq && dq.windowCount > 0
                                    ? t("quotaWindowsCount", {
                                        count: dq.windowCount,
                                      })
                                    : "—"}
                                </span>
                              )}
                            </td>
                          );
                        })()}
                        <td className="py-3.5 px-3 text-right tabular-nums text-sky-600 dark:text-sky-400">
                          {formatTokens(row.metrics.inputTokens)}
                        </td>
                        <td className="py-3.5 px-3 text-right tabular-nums text-[var(--fg-muted)]">
                          {formatTokens(row.metrics.cacheReadTokens)}
                        </td>
                        <td className="py-3.5 px-3 text-right tabular-nums text-teal-600 dark:text-teal-400">
                          {formatTokens(row.metrics.outputTokens)}
                        </td>
                        <td className="py-3.5 px-3 text-right tabular-nums font-medium">
                          {formatPercent(row.metrics.cacheHitRate)}
                        </td>
                        {showEstimatedCost && (
                          <td className="py-3.5 px-4 text-right tabular-nums">
                            <span className="inline-block px-2 py-0.5 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] text-xs font-medium">
                              {formatUsd(row.metrics.estimatedCostUsd)}
                            </span>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* 可折叠的 5 小时活动窗口明细列表 */}
          {quotaSummary && (
            <div className="bento-card overflow-hidden">
              <button
                onClick={() => setWindowsExpanded((v) => !v)}
                className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-[var(--surface-muted)]/60 transition cursor-pointer"
              >
                <span className="text-sm font-semibold flex items-center gap-2">
                  {windowsExpanded ? (
                    <ChevronDown className="w-4 h-4 text-[var(--fg-muted)]" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-[var(--fg-muted)]" />
                  )}
                  <Clock className="w-4 h-4 text-[var(--fg-muted)]" />
                  {t("billingWindowsToggle", {
                    count: quotaSummary.recentWindows.length,
                  })}
                </span>
                <span className="text-[11px] text-[var(--fg-muted)]">
                  {t("quotaLocalEstimateBadge")}
                </span>
              </button>

              {windowsExpanded && (
                <div className="border-t border-[var(--border)] overflow-x-auto">
                  {quotaSummary.recentWindows.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[var(--fg-muted)]">
                      {t("billingWindowsEmpty")}
                    </div>
                  ) : (
                    <table className="w-full text-sm text-left">
                      <thead className="text-xs text-[var(--fg-muted)] bg-[var(--surface-muted)]/70 border-b border-[var(--border)]">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">
                            {t("billingWindowColRange")}
                          </th>
                          <th className="py-2.5 px-3 font-medium text-center">
                            {t("billingWindowColStatus")}
                          </th>
                          <th className="py-2.5 px-3 font-medium text-right">
                            {t("colCalls")}
                          </th>
                          <th className="py-2.5 px-3 font-medium text-right">
                            {t("colTotalTokens")}
                          </th>
                          {showEstimatedCost && (
                            <th className="py-2.5 px-3 font-medium text-right">
                              {t("colEstCost")}
                            </th>
                          )}
                          <th className="py-2.5 px-4 font-medium text-right">
                            {t("billingWindowColRatio")}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {quotaSummary.recentWindows.slice(0, 60).map((w) => (
                          <tr
                            key={w.startMs}
                            className="hover:bg-[var(--surface-muted)]/60 transition"
                          >
                            <td className="py-2.5 px-4 font-mono text-xs">
                              {w.startAt} ~ {w.endAt.slice(5)}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <span
                                className={`inline-block text-[10px] px-2 py-0.5 rounded-full font-medium ${
                                  w.isActive
                                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                    : "bg-[var(--surface-muted)] text-[var(--fg-muted)]"
                                }`}
                              >
                                {w.isActive
                                  ? t("billingWindowActive")
                                  : t("billingWindowClosed")}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-[var(--fg-muted)]">
                              {formatExact(w.calls)}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums font-medium">
                              {formatTokens(w.totalTokens)}
                            </td>
                            {showEstimatedCost && (
                              <td className="py-2.5 px-3 text-right tabular-nums text-[var(--fg-muted)]">
                                {formatUsd(w.estimatedCostUsd)}
                              </td>
                            )}
                            <td className="py-2.5 px-4 text-right tabular-nums">
                              {w.ratio !== null ? (
                                <span
                                  className={`inline-block text-[11px] px-2 py-0.5 rounded-full font-medium ${
                                    w.ratio >= 1
                                      ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                      : w.ratio >= 0.8
                                        ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                        : "bg-[var(--surface-muted)] text-[var(--fg)]"
                                  }`}
                                >
                                  {formatQuotaPercent(w.ratio)}
                                </span>
                              ) : (
                                <span className="text-xs text-[var(--fg-muted)]">
                                  —
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SummaryCell({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="p-4.5">
      <div className="text-[11px] font-medium text-[var(--fg-muted)]">{label}</div>
      <div className="text-xl font-bold tracking-tight tabular-nums mt-1">
        {value}
      </div>
      <div className="text-[11px] text-[var(--fg-muted)] mt-1 truncate tabular-nums">
        {sub}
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
      className={`py-3 ${align === "left" ? "px-4 text-left" : "px-3 text-right"} font-medium cursor-pointer select-none hover:text-[var(--fg)] transition`}
    >
      <span
        className={`inline-flex items-center gap-1 ${
          align === "left" ? "" : "justify-end"
        }`}
      >
        {label}
        {active ? (
          asc ? (
            <ArrowUp className="w-3 h-3" />
          ) : (
            <ArrowDown className="w-3 h-3" />
          )
        ) : (
          <ArrowUpDown className="w-3 h-3 opacity-35" />
        )}
      </span>
    </th>
  );
}
