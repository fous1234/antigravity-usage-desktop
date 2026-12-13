import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarDays, Flame } from "lucide-react";
import {
  BillingPeriod,
  BillingSummaryResponse,
  formatDeltaRatio,
  formatExact,
  formatPercent,
  formatTokens,
  formatUsd,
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
  period: BillingPeriod;
  onPeriodChange: (p: BillingPeriod) => void;
  showEstimatedCost: boolean;
}

export function BillingTab({
  data,
  period,
  onPeriodChange,
  showEstimatedCost,
}: Props) {
  const { t } = useI18n();
  const [sortKey, setSortKey] = useState<BillingSortKey>("bucket");
  const [sortAsc, setSortAsc] = useState(false);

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
      {/* 顶部按日/按月切换栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-900">
          <button
            onClick={() => onPeriodChange("day")}
            className={`px-3 py-1.5 text-xs rounded-md transition cursor-pointer ${
              period === "day"
                ? "bg-indigo-600 text-white font-medium"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            {t("billingPeriodDay")}
          </button>
          <button
            onClick={() => onPeriodChange("month")}
            className={`px-3 py-1.5 text-xs rounded-md transition cursor-pointer ${
              period === "month"
                ? "bg-indigo-600 text-white font-medium"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            {t("billingPeriodMonth")}
          </button>
        </div>
      </div>

      {!data || data.rows.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-slate-500">
          {t("billingEmpty")}
        </div>
      ) : (
        <>
          {/* 账单汇总 KPI */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <SummaryCard
              label={t("kpiTotalTokens")}
              value={formatTokens(data.summary.totalTokens)}
              sub={
                showEstimatedCost
                  ? `${formatExact(data.summary.calls)} calls · ${formatUsd(data.summary.estimatedCostUsd)}`
                  : `${formatExact(data.summary.calls)} calls`
              }
            />
            <SummaryCard
              label={
                period === "month"
                  ? t("billingKpiActiveMonths")
                  : t("billingKpiActiveDays")
              }
              value={formatExact(data.activePeriods)}
              sub={formatPercent(data.summary.cacheHitRate)}
            />
            <SummaryCard
              label={
                period === "month"
                  ? t("billingKpiAvgMonthly")
                  : t("billingKpiAvgDaily")
              }
              value={formatTokens(data.avgTokensPerPeriod)}
              sub={showEstimatedCost ? formatUsd(data.avgCostPerPeriod) : "—"}
            />
            <SummaryCard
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
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-indigo-500" />
                {t("billingTitle", { count: data.rows.length })}
              </h3>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800">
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
                  {sortedRows.map((row) => {
                    const delta = row.tokenDeltaRatio;
                    const deltaClass =
                      delta === null
                        ? "text-slate-400"
                        : delta > 0
                          ? "text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50"
                          : delta < 0
                            ? "text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50"
                            : "text-slate-500 bg-slate-100 dark:bg-slate-800";

                    return (
                      <tr
                        key={row.bucket}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition"
                      >
                        <td className="py-3 px-4 font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
                          <div className="flex items-center gap-2">
                            <span>{row.bucket}</span>
                            {row.isPeak && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-sans px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                                <Flame className="w-3 h-3" />
                                {t("billingPeakBadge")}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                          {formatExact(row.sessionCount)}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                          {formatExact(row.metrics.calls)}
                        </td>
                        <td
                          className="py-3 px-3 text-right tabular-nums font-semibold text-slate-900 dark:text-white"
                          title={formatExact(row.metrics.totalTokens)}
                        >
                          {formatTokens(row.metrics.totalTokens)}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums">
                          {delta === null ? (
                            <span className="text-xs text-slate-400">—</span>
                          ) : (
                            <span
                              className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded-full ${deltaClass}`}
                            >
                              {formatDeltaRatio(delta)}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                          {formatTokens(row.metrics.inputTokens)}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-indigo-600 dark:text-indigo-400">
                          {formatTokens(row.metrics.cacheReadTokens)}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-emerald-600 dark:text-emerald-400">
                          {formatTokens(row.metrics.outputTokens)}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums font-medium text-slate-700 dark:text-slate-200">
                          {formatPercent(row.metrics.cacheHitRate)}
                        </td>
                        {showEstimatedCost && (
                          <td className="py-3 px-4 text-right tabular-nums font-medium text-amber-600 dark:text-amber-400">
                            {formatUsd(row.metrics.estimatedCostUsd)}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function SummaryCard({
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
      <div className="text-xs text-slate-400 mt-1 truncate tabular-nums">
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
