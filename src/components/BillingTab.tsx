import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock,
  Flame,
} from "lucide-react";
import {
  BillingPeriod,
  BillingPeriodRow,
  BillingSummaryResponse,
  formatApproxQuota,
  formatExact,
  formatPercent,
  formatQuotaPercent,
  formatTokens,
  formatUsd,
  QuotaSummaryResponse,
  UsageMetrics,
} from "../types";
import { useI18n } from "../i18n";

type MetricField =
  | "totalTokens"
  | "inputTokens"
  | "cacheReadTokens"
  | "outputTokens"
  | "cost";
type SortField = "bucket" | MetricField;

interface Props {
  data: BillingSummaryResponse | null;
  quotaSummary: QuotaSummaryResponse | null;
  period: BillingPeriod;
  onPeriodChange: (p: BillingPeriod) => void;
  showEstimatedCost: boolean;
  onGoSettings: () => void;
}

interface DerivedRow {
  bucket: string;
  active: boolean;
  row: BillingPeriodRow | null;
  previous: BillingPeriodRow | null;
}

type DisplayRow =
  | { type: "active"; item: DerivedRow }
  | {
      type: "inactive";
      startBucket: string;
      endBucket: string;
      count: number;
    };

function emptyMetrics(): UsageMetrics {
  return {
    calls: 0,
    inputTokens: 0,
    cacheReadTokens: 0,
    totalInputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    cacheHitRate: 0,
    estimatedCostUsd: 0,
    toolCalls: 0,
  };
}

function getMetricValue(m: UsageMetrics, field: MetricField): number {
  switch (field) {
    case "inputTokens":
      return m.totalInputTokens;
    case "cacheReadTokens":
      return m.cacheReadTokens;
    case "outputTokens":
      return m.outputTokens;
    case "cost":
      return m.estimatedCostUsd;
    default:
      return m.totalTokens;
  }
}

function enumerateDays(start: string, end: string): string[] {
  const s = new Date(`${start}T00:00:00`);
  const e = new Date(`${end}T00:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || s > e) {
    return [];
  }
  // 防止异常超大跨度卡顿（最多补全 400 天连续日历，超出则仅按有记录日期展示）
  const diffDays = Math.round((e.getTime() - s.getTime()) / 86_400_000);
  if (diffDays > 400) return [];
  const list: string[] = [];
  const cur = new Date(s);
  while (cur <= e) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, "0");
    const d = String(cur.getDate()).padStart(2, "0");
    list.push(`${y}-${m}-${d}`);
    cur.setDate(cur.getDate() + 1);
  }
  return list;
}

function monthOrdinal(ym: string): number {
  const [y, m] = ym.split("-").map(Number);
  return y * 12 + (m - 1);
}

function ordinalToMonth(ord: number): string {
  const y = Math.floor(ord / 12);
  const m = (ord % 12) + 1;
  return `${y}-${String(m).padStart(2, "0")}`;
}

function enumerateMonths(start: string, end: string): string[] {
  const s = monthOrdinal(start);
  const e = monthOrdinal(end);
  if (!Number.isFinite(s) || !Number.isFinite(e) || s > e || e - s > 60) {
    return [];
  }
  const list: string[] = [];
  for (let i = s; i <= e; i += 1) {
    list.push(ordinalToMonth(i));
  }
  return list;
}

function formatWeekday(dateStr: string, isEn: boolean): string {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return "";
  const zh = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const en = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return isEn ? en[d.getDay()] : zh[d.getDay()];
}

function formatCostFine(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return "$0.00";
  if (usd < 1) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

function costBarTone(ratio: number): string {
  if (ratio > 2 / 3) return "bg-rose-500";
  if (ratio > 1 / 3) return "bg-amber-500";
  return "bg-emerald-500";
}

function groupInactive(rows: DerivedRow[]): DisplayRow[] {
  const out: DisplayRow[] = [];
  for (const item of rows) {
    if (item.active) {
      out.push({ type: "active", item });
      continue;
    }
    const prev = out[out.length - 1];
    if (prev && prev.type === "inactive") {
      prev.count += 1;
      if (item.bucket < prev.startBucket) prev.startBucket = item.bucket;
      if (item.bucket > prev.endBucket) prev.endBucket = item.bucket;
    } else {
      out.push({
        type: "inactive",
        startBucket: item.bucket,
        endBucket: item.bucket,
        count: 1,
      });
    }
  }
  return out;
}

function MonthDeltaInline({
  current,
  previous,
  newLabel,
}: {
  current: number;
  previous: number | null;
  newLabel: string;
}) {
  if (previous === null) return null;
  if (previous === 0) {
    if (current <= 0) return null;
    return (
      <span className="text-[11px] font-normal text-[var(--fg-muted)]">
        {newLabel}
      </span>
    );
  }
  const change = (current - previous) / previous;
  if (Math.abs(change) < 0.0005) return null;
  const pctText = `${Math.abs(change * 100).toFixed(1)}%`;
  return (
    <span className="inline-flex items-center gap-0.5 text-[11px] font-normal text-[var(--fg-muted)] tabular-nums">
      {change > 0 ? (
        <ArrowUp className="w-3 h-3" />
      ) : (
        <ArrowDown className="w-3 h-3" />
      )}
      {pctText}
    </span>
  );
}

function PeakTag({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center rounded-full bg-amber-500/15 px-1.5 py-px text-[10px] font-semibold text-amber-700 dark:text-amber-300">
      {label}
    </span>
  );
}

export function BillingTab({
  data,
  quotaSummary,
  period,
  onPeriodChange,
  showEstimatedCost,
  onGoSettings,
}: Props) {
  const { t, lang } = useI18n();
  const isEn = lang === "en-US";
  const [sortField, setSortField] = useState<SortField>("bucket");
  const [sortAsc, setSortAsc] = useState(false);
  const [windowsExpanded, setWindowsExpanded] = useState(false);

  const approxWord = t("quotaApproxWord");

  const { displayRows, peaks, rangeStart, rangeEnd } = useMemo(() => {
    const emptyPeaks: Record<MetricField, number> = {
      totalTokens: 0,
      inputTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 0,
      cost: 0,
    };
    if (!data || data.rows.length === 0) {
      return {
        displayRows: [] as DisplayRow[],
        peaks: emptyPeaks,
        rangeStart: "",
        rangeEnd: "",
      };
    }

    const rowMap = new Map<string, BillingPeriodRow>();
    for (const r of data.rows) {
      rowMap.set(r.bucket, r);
      emptyPeaks.totalTokens = Math.max(
        emptyPeaks.totalTokens,
        r.metrics.totalTokens,
      );
      emptyPeaks.inputTokens = Math.max(
        emptyPeaks.inputTokens,
        r.metrics.totalInputTokens,
      );
      emptyPeaks.cacheReadTokens = Math.max(
        emptyPeaks.cacheReadTokens,
        r.metrics.cacheReadTokens,
      );
      emptyPeaks.outputTokens = Math.max(
        emptyPeaks.outputTokens,
        r.metrics.outputTokens,
      );
      emptyPeaks.cost = Math.max(emptyPeaks.cost, r.metrics.estimatedCostUsd);
    }

    const sortedKeys = Array.from(rowMap.keys()).sort();
    const minKey = sortedKeys[0];
    const maxKey = sortedKeys[sortedKeys.length - 1];
    const continuous =
      period === "month"
        ? enumerateMonths(minKey, maxKey)
        : enumerateDays(minKey, maxKey);
    const allKeys = continuous.length > 0 ? continuous : sortedKeys;

    const derived: DerivedRow[] = allKeys.map((bucket) => {
      const r = rowMap.get(bucket) ?? null;
      let previous: BillingPeriodRow | null = null;
      if (period === "month") {
        const prevKey = ordinalToMonth(monthOrdinal(bucket) - 1);
        previous = rowMap.get(prevKey) ?? null;
      }
      return {
        bucket,
        active: Boolean(r && r.metrics.totalTokens > 0),
        row: r,
        previous,
      };
    });

    let built: DisplayRow[];
    if (sortField === "bucket") {
      const ordered = [...derived].sort((a, b) => {
        const cmp = a.bucket.localeCompare(b.bucket);
        return sortAsc ? cmp : -cmp;
      });
      built = groupInactive(ordered);
    } else {
      const activeList = derived
        .filter((d) => d.active)
        .sort((a, b) => {
          const av = getMetricValue(a.row?.metrics ?? emptyMetrics(), sortField);
          const bv = getMetricValue(b.row?.metrics ?? emptyMetrics(), sortField);
          const cmp = av - bv;
          if (cmp === 0) return b.bucket.localeCompare(a.bucket);
          return sortAsc ? cmp : -cmp;
        });
      const inactiveList = derived
        .filter((d) => !d.active)
        .sort((a, b) => b.bucket.localeCompare(a.bucket));
      built = [
        ...activeList.map((item): DisplayRow => ({ type: "active", item })),
        ...groupInactive(inactiveList),
      ];
    }

    return {
      displayRows: built,
      peaks: emptyPeaks,
      rangeStart: minKey,
      rangeEnd: maxKey,
    };
  }, [data, period, sortField, sortAsc]);

  const sortOptions: Array<{ value: SortField; label: string }> = [
    {
      value: "bucket",
      label: period === "month" ? t("billingSortMonth") : t("billingSortDate"),
    },
    { value: "totalTokens", label: t("billingSortTotalTokens") },
    { value: "inputTokens", label: t("billingSortInputTokens") },
    { value: "cacheReadTokens", label: t("billingSortCacheTokens") },
    { value: "outputTokens", label: t("billingSortOutputTokens") },
    ...(showEstimatedCost
      ? [{ value: "cost" as SortField, label: t("billingSortCost") }]
      : []),
  ];

  return (
    <div className="space-y-5">
      {/* 顶部按日/按月胶囊切换 + 本周参考额度徽章 */}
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
            title={t("sessionsQuotaHoverTip")}
          >
            <Clock className="w-3.5 h-3.5" />
            {quotaSummary.effectiveWeeklyLimit > 0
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
            {quotaSummary.weeklyIsAuto && (
              <span className="px-1.5 py-px rounded-full bg-[var(--surface-muted)] text-[10px]">
                {t("quotaAutoBaselineBadge")}
              </span>
            )}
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
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <div className="bento-card p-4">
              <div className="text-xs text-[var(--fg-muted)]">
                {t("colTotalTokens")}
              </div>
              <div
                className="text-xl font-bold tabular-nums mt-1.5"
                title={formatExact(data.summary.totalTokens)}
              >
                {formatTokens(data.summary.totalTokens)}
              </div>
              <div className="text-[11px] text-[var(--fg-muted)] mt-1 tabular-nums">
                {period === "month"
                  ? t("billingKpiAvgMonthly")
                  : t("billingKpiAvgDaily")}
                : {formatTokens(data.avgTokensPerPeriod)}
              </div>
            </div>

            <div className="bento-card p-4">
              <div className="text-xs text-[var(--fg-muted)]">
                {t("colEstCost")}
              </div>
              <div className="text-xl font-bold tabular-nums mt-1.5">
                {showEstimatedCost
                  ? formatUsd(data.summary.estimatedCostUsd)
                  : "—"}
              </div>
              <div className="text-[11px] text-[var(--fg-muted)] mt-1 tabular-nums">
                {showEstimatedCost
                  ? `${
                      period === "month"
                        ? t("billingKpiAvgMonthly")
                        : t("billingKpiAvgDaily")
                    }: ${formatUsd(data.avgCostPerPeriod)}`
                  : "—"}
              </div>
            </div>

            <div className="bento-card p-4">
              <div className="text-xs text-[var(--fg-muted)]">
                {period === "month"
                  ? t("billingKpiActiveMonths")
                  : t("billingKpiActiveDays")}
              </div>
              <div className="text-xl font-bold tabular-nums mt-1.5 flex items-center gap-1.5">
                <CalendarDays className="w-4 h-4 text-[var(--fg-muted)]" />
                {formatExact(data.activePeriods)}
              </div>
              <div className="text-[11px] text-[var(--fg-muted)] mt-1 tabular-nums">
                {t("colCalls")}: {formatExact(data.summary.calls)}
              </div>
            </div>

            <div className="bento-card p-4">
              <div className="text-xs text-[var(--fg-muted)]">
                {t("billingKpiPeakPeriod")}
              </div>
              <div className="text-lg font-bold tabular-nums mt-1.5 flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-amber-500 shrink-0" />
                <span className="truncate">{data.peakBucket || "—"}</span>
              </div>
              <div className="text-[11px] text-[var(--fg-muted)] mt-1 tabular-nums">
                {formatTokens(data.peakTokens)}
                {showEstimatedCost
                  ? ` · ${formatUsd(data.peakCostUsd)}`
                  : ""}
              </div>
            </div>
          </div>

          {/* Codex 同款 4 列高密度账单宽表 */}
          <div className="bento-card overflow-hidden">
            {/* 顶部图例 + 排序控件 */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 border-b border-[var(--border)] bg-[var(--surface-muted)]/40">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--fg-muted)]">
                <span className="tabular-nums">
                  {t("billingLegendRange", {
                    start: rangeStart,
                    end: rangeEnd,
                  })}
                </span>
                <span className="inline-flex items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-blue-500" />
                    {t("billingLegendUncached")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    {t("billingLegendCached")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-violet-500" />
                    {t("billingLegendOutput")}
                  </span>
                </span>
                {showEstimatedCost && (
                  <span className="inline-flex items-center gap-1.5">
                    <span>{t("billingLegendCostScale")}</span>
                    <span className="text-emerald-500">●</span>
                    <span>≤⅓</span>
                    <span className="text-amber-500">●</span>
                    <span>≤⅔</span>
                    <span className="text-rose-500">●</span>
                    <span>&gt;⅔</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-[var(--fg-muted)]">
                  {t("billingSortLabel")}
                </span>
                <select
                  value={sortField}
                  onChange={(e) => {
                    setSortField(e.target.value as SortField);
                    setSortAsc(false);
                  }}
                  className="h-8 px-2.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--fg)] focus:outline-none"
                >
                  {sortOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setSortAsc((v) => !v)}
                  className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-[var(--fg)] transition cursor-pointer"
                  title={sortAsc ? t("billingSortAsc") : t("billingSortDesc")}
                >
                  {sortAsc ? (
                    <ArrowUp className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* 4 列宽表主体 */}
            <div className="overflow-x-auto px-4">
              <table className="w-full text-sm border-separate border-spacing-0">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wider text-[var(--fg-muted)]">
                    <th className="w-40 py-3 font-medium border-b border-[var(--border)]">
                      {period === "month"
                        ? t("billingColMonth")
                        : t("billingColDate")}
                    </th>
                    <th className="px-4 py-3 font-medium border-b border-[var(--border)]">
                      {period === "month"
                        ? t("billingColTokensComposition")
                        : t("billingColTokensUsage")}
                    </th>
                    <th className="w-36 px-4 py-3 font-medium border-b border-[var(--border)]">
                      {t("billingColQuotaUsage")}
                    </th>
                    {showEstimatedCost && (
                      <th className="w-52 py-3 text-right font-medium border-b border-[var(--border)]">
                        {t("billingColCostShort")}
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {displayRows.map((entry) => {
                    if (entry.type === "inactive") {
                      const spanLabel =
                        entry.startBucket === entry.endBucket
                          ? entry.startBucket
                          : t("billingRangeSpan", {
                              start: entry.startBucket,
                              end: entry.endBucket,
                            });
                      const badgeLabel =
                        period === "month"
                          ? entry.count === 1
                            ? t("billingNoDataMonth")
                            : t("billingNoDataMonths", { count: entry.count })
                          : entry.count === 1
                            ? t("billingNoDataDay")
                            : t("billingNoDataDays", { count: entry.count });
                      return (
                        <tr
                          key={`inactive-${entry.startBucket}-${entry.endBucket}`}
                          className="align-middle"
                        >
                          <td className="py-3.5 border-b border-[var(--border-subtle)] text-xs font-medium text-[var(--fg)] tabular-nums">
                            {spanLabel}
                          </td>
                          <td className="px-4 py-3.5 border-b border-[var(--border-subtle)]">
                            <span className="inline-flex rounded-full bg-[var(--surface-muted)] px-2.5 py-0.5 text-xs text-[var(--fg-muted)]">
                              {badgeLabel}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 border-b border-[var(--border-subtle)] text-xs text-[var(--fg-muted)]">
                            --
                          </td>
                          {showEstimatedCost && (
                            <td className="py-3.5 border-b border-[var(--border-subtle)] text-right text-xs text-[var(--fg-muted)]">
                              --
                            </td>
                          )}
                        </tr>
                      );
                    }

                    const { item } = entry;
                    const row = item.row!;
                    const m = row.metrics;
                    const prev = item.previous?.metrics ?? null;
                    const totalBarPct =
                      peaks.totalTokens > 0
                        ? Math.max(2, (m.totalTokens / peaks.totalTokens) * 100)
                        : 0;
                    const uncachedShare =
                      m.totalTokens > 0
                        ? (m.inputTokens / m.totalTokens) * 100
                        : 0;
                    const cachedShare =
                      m.totalTokens > 0
                        ? (m.cacheReadTokens / m.totalTokens) * 100
                        : 0;
                    const outputShare =
                      m.totalTokens > 0
                        ? (m.outputTokens / m.totalTokens) * 100
                        : 0;
                    const costRatio =
                      peaks.cost > 0 ? m.estimatedCostUsd / peaks.cost : 0;
                    const costBarPct =
                      peaks.cost > 0 ? Math.max(4, costRatio * 100) : 0;
                    const isMonth = period === "month";

                    return (
                      <tr
                        key={item.bucket}
                        className="align-top hover:bg-[var(--surface-muted)]/35 transition"
                      >
                        {/* 第 1 列：日期 / 月份 */}
                        <td className="py-4 border-b border-[var(--border-subtle)] tabular-nums">
                          <div className="font-semibold text-[var(--fg)]">
                            {item.bucket}
                          </div>
                          {!isMonth && (
                            <div className="text-xs text-[var(--fg-muted)] mt-0.5">
                              {formatWeekday(item.bucket, isEn)}
                            </div>
                          )}
                        </td>

                        {/* 第 2 列：TOKENS 消耗与三色堆叠条 */}
                        <td className="px-4 py-4 border-b border-[var(--border-subtle)]">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-[15px] tabular-nums text-[var(--fg)]">
                              {formatExact(m.totalTokens)}
                            </span>
                            {isMonth && (
                              <MonthDeltaInline
                                current={m.totalTokens}
                                previous={prev ? prev.totalTokens : null}
                                newLabel={t("billingDeltaNew")}
                              />
                            )}
                            {isMonth &&
                              peaks.totalTokens > 0 &&
                              m.totalTokens === peaks.totalTokens && (
                                <PeakTag label={t("billingPeakTag")} />
                              )}
                          </div>

                          {/* 相对区间峰值的三色堆叠条 */}
                          <div className="mt-2 h-2 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
                            <div
                              className="h-full flex rounded-full overflow-hidden"
                              style={{ width: `${totalBarPct}%` }}
                            >
                              {uncachedShare > 0 && (
                                <div
                                  className="h-full bg-blue-500"
                                  style={{ width: `${uncachedShare}%` }}
                                />
                              )}
                              {cachedShare > 0 && (
                                <div
                                  className="h-full bg-emerald-500"
                                  style={{ width: `${cachedShare}%` }}
                                />
                              )}
                              {outputShare > 0 && (
                                <div
                                  className="h-full bg-violet-500"
                                  style={{ width: `${outputShare}%` }}
                                />
                              )}
                            </div>
                          </div>

                          {/* 明细小字 */}
                          <div className="mt-2 space-y-1 text-xs text-[var(--fg-muted)] tabular-nums">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                              <span className="inline-flex items-center gap-1.5">
                                <span>{t("billingInputWithCache")}</span>
                                <span className="font-medium text-[var(--fg)]">
                                  {formatExact(m.totalInputTokens)}
                                </span>
                                {isMonth && (
                                  <MonthDeltaInline
                                    current={m.totalInputTokens}
                                    previous={
                                      prev ? prev.totalInputTokens : null
                                    }
                                    newLabel={t("billingDeltaNew")}
                                  />
                                )}
                                {isMonth &&
                                  peaks.inputTokens > 0 &&
                                  m.totalInputTokens === peaks.inputTokens && (
                                    <PeakTag label={t("billingPeakTag")} />
                                  )}
                              </span>

                              <span className="inline-flex items-center gap-1.5">
                                <span>
                                  {t("billingCacheWithRate", {
                                    rate: formatPercent(m.cacheHitRate),
                                  })}
                                </span>
                                <span className="font-medium text-[var(--fg)]">
                                  {formatExact(m.cacheReadTokens)}
                                </span>
                                {isMonth && (
                                  <MonthDeltaInline
                                    current={m.cacheReadTokens}
                                    previous={
                                      prev ? prev.cacheReadTokens : null
                                    }
                                    newLabel={t("billingDeltaNew")}
                                  />
                                )}
                                {isMonth &&
                                  peaks.cacheReadTokens > 0 &&
                                  m.cacheReadTokens ===
                                    peaks.cacheReadTokens && (
                                    <PeakTag label={t("billingPeakTag")} />
                                  )}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>{t("billingOutputShort")}</span>
                              <span className="font-medium text-[var(--fg)]">
                                {formatExact(m.outputTokens)}
                              </span>
                              {isMonth && (
                                <MonthDeltaInline
                                  current={m.outputTokens}
                                  previous={prev ? prev.outputTokens : null}
                                  newLabel={t("billingDeltaNew")}
                                />
                              )}
                              {isMonth &&
                                peaks.outputTokens > 0 &&
                                m.outputTokens === peaks.outputTokens && (
                                  <PeakTag label={t("billingPeakTag")} />
                                )}
                            </div>
                          </div>
                        </td>

                        {/* 第 3 列：额度消耗（5h & 周 并排两行） */}
                        <td
                          className="px-4 py-4 border-b border-[var(--border-subtle)] text-xs tabular-nums"
                          title={t("sessionsQuotaHoverTip")}
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[var(--fg-muted)]">
                                {t("quotaShort5h")}
                              </span>
                              <span
                                className={`font-medium ${
                                  (row.fiveHourRatio ?? 0) >= 1
                                    ? "text-amber-600 dark:text-amber-400"
                                    : "text-[var(--fg)]"
                                }`}
                              >
                                {formatApproxQuota(
                                  row.fiveHourRatio,
                                  approxWord,
                                )}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[var(--fg-muted)]">
                                {t("quotaShortWeek")}
                              </span>
                              <span className="font-medium text-[var(--fg)]">
                                {formatApproxQuota(row.weeklyRatio, approxWord)}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* 第 4 列：成本 + 相对峰值三色进度条 */}
                        {showEstimatedCost && (
                          <td className="py-4 border-b border-[var(--border-subtle)] text-right tabular-nums">
                            <div className="flex items-center justify-end gap-1.5 flex-wrap">
                              <span className="font-semibold text-[var(--fg)]">
                                {formatCostFine(m.estimatedCostUsd)}
                              </span>
                              {isMonth && (
                                <MonthDeltaInline
                                  current={m.estimatedCostUsd}
                                  previous={
                                    prev ? prev.estimatedCostUsd : null
                                  }
                                  newLabel={t("billingDeltaNew")}
                                />
                              )}
                              {isMonth &&
                                peaks.cost > 0 &&
                                m.estimatedCostUsd === peaks.cost && (
                                  <PeakTag label={t("billingPeakTag")} />
                                )}
                            </div>
                            <div className="mt-2 h-2 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
                              <div
                                className={`h-full rounded-full ${costBarTone(costRatio)}`}
                                style={{ width: `${costBarPct}%` }}
                              />
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* 5 小时活动触发窗口明细（可折叠辅助核对） */}
          {quotaSummary && (
            <div className="bento-card overflow-hidden">
              <button
                type="button"
                onClick={() => setWindowsExpanded((v) => !v)}
                className="w-full px-4 py-3 flex items-center justify-between text-xs font-medium hover:bg-[var(--surface-muted)]/50 transition cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  {windowsExpanded ? (
                    <ChevronDown className="w-4 h-4 text-[var(--fg-muted)]" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-[var(--fg-muted)]" />
                  )}
                  <Clock className="w-3.5 h-3.5 text-[var(--fg-muted)]" />
                  {t("billingWindowsToggle", {
                    count: quotaSummary.recentWindows.length,
                  })}
                </span>
                <span className="text-[11px] text-[var(--fg-muted)]">
                  {quotaSummary.window5hIsAuto
                    ? t("quotaAutoBaselineBadge")
                    : t("quotaLocalEstimateBadge")}
                </span>
              </button>

              {windowsExpanded && (
                <div className="border-t border-[var(--border)] overflow-x-auto">
                  {quotaSummary.recentWindows.length === 0 ? (
                    <div className="p-6 text-center text-xs text-[var(--fg-muted)]">
                      {t("billingWindowsEmpty")}
                    </div>
                  ) : (
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border)] bg-[var(--surface-muted)]/60 text-[var(--fg-muted)] text-left">
                          <th className="px-4 py-2.5 font-medium">
                            {t("billingWindowColRange")}
                          </th>
                          <th className="px-3 py-2.5 font-medium">
                            {t("billingWindowColStatus")}
                          </th>
                          <th className="px-3 py-2.5 font-medium text-right">
                            {t("colCalls")}
                          </th>
                          <th className="px-3 py-2.5 font-medium text-right">
                            {t("colTotalTokens")}
                          </th>
                          {showEstimatedCost && (
                            <th className="px-3 py-2.5 font-medium text-right">
                              {t("colEstCost")}
                            </th>
                          )}
                          <th className="px-4 py-2.5 font-medium text-right">
                            {t("billingWindowColRatio")}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                        {quotaSummary.recentWindows.map((w) => (
                          <tr
                            key={w.startMs}
                            className="hover:bg-[var(--surface-muted)]/35 transition"
                          >
                            <td className="px-4 py-2.5 font-mono text-[11px]">
                              {w.startAt} ~ {w.endAt}
                            </td>
                            <td className="px-3 py-2.5">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium ${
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
                            <td className="px-3 py-2.5 text-right">
                              {formatExact(w.calls)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-medium">
                              {formatTokens(w.totalTokens)}
                            </td>
                            {showEstimatedCost && (
                              <td className="px-3 py-2.5 text-right">
                                {formatUsd(w.estimatedCostUsd)}
                              </td>
                            )}
                            <td className="px-4 py-2.5 text-right font-semibold">
                              {quotaSummary.effectiveWindow5hLimit > 0
                                ? formatApproxQuota(w.ratio, approxWord)
                                : "—"}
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
