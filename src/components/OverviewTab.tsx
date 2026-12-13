import { useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  Clock,
  Coins,
  Cpu,
  Database,
  Info,
  Layers,
  Wallet,
} from "lucide-react";
import {
  Area,
  AreaChart,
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
  BudgetPeriodStatus,
  BudgetStatusResponse,
  formatDurationShort,
  formatExact,
  formatPercent,
  formatQuotaPercent,
  formatTokens,
  formatUsd,
  Granularity,
  OverviewResponse,
  QuotaSummaryResponse,
} from "../types";
import { useI18n } from "../i18n";

interface Props {
  data: OverviewResponse | null;
  granularity: Granularity;
  onGranularityChange: (g: Granularity) => void;
  showEstimatedCost: boolean;
  budgetStatus: BudgetStatusResponse | null;
  quotaSummary: QuotaSummaryResponse | null;
  onGoSettings: () => void;
}

type ChartMode = "bar" | "area";

export function OverviewTab({
  data,
  granularity,
  onGranularityChange,
  showEstimatedCost,
  budgetStatus,
  quotaSummary,
  onGoSettings,
}: Props) {
  const { lang, t } = useI18n();
  const isEn = lang === "en-US";
  const [chartMode, setChartMode] = useState<ChartMode>("bar");

  const sparkSeries = useMemo(() => {
    const pts = data?.trend ?? [];
    return {
      total: pts.map((p) => p.totalTokens),
      cacheRate: pts.map((p) => {
        const totalIn = p.inputTokens + p.cacheReadTokens;
        return totalIn > 0 ? p.cacheReadTokens / totalIn : 0;
      }),
      output: pts.map((p) => p.outputTokens),
      cost: pts.map((p) => p.estimatedCostUsd),
      calls: pts.map((p) => p.calls),
    };
  }, [data]);

  if (!data) {
    return (
      <div className="bento-card p-12 text-center text-sm text-[var(--fg-muted)]">
        {t("overviewEmpty")}
      </div>
    );
  }

  const { summary, sessionCount, activeDays, trend } = data;

  return (
    <div className="space-y-5">
      {/* 顶部 Hero Bento 容器：左侧 4 张 Sparkline KPI 子卡 + 右侧今日与预算侧卡 */}
      <div className="bento-card overflow-hidden grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_17rem]">
        {/* 左侧 KPI 区域 */}
        <div className="p-5 space-y-4">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight">
              {t("overviewHeroTitle")}
            </h2>
            <p className="text-xs text-[var(--fg-muted)] mt-0.5">
              {t("overviewHeroSub")}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <SparkKpiCard
              icon={<Layers className="w-3.5 h-3.5" />}
              iconTint="bg-zinc-900/8 text-zinc-800 dark:bg-zinc-100/10 dark:text-zinc-200"
              stroke="#52525b"
              title={t("kpiTotalTokens")}
              value={formatTokens(summary.totalTokens)}
              exact={formatExact(summary.totalTokens)}
              sub={t("kpiTotalTokensSub", {
                calls: formatExact(summary.calls),
                sessions: sessionCount,
              })}
              formula={t("kpiTotalTokensFormula")}
              values={sparkSeries.total}
              gradientId="spark-total"
            />
            <SparkKpiCard
              icon={<Database className="w-3.5 h-3.5" />}
              iconTint="bg-teal-500/10 text-teal-600 dark:text-teal-400"
              stroke="#0d9488"
              title={t("kpiCacheHit")}
              value={formatPercent(summary.cacheHitRate)}
              exact={t("kpiCacheHitExact", {
                total: formatExact(summary.totalInputTokens),
              })}
              sub={t("kpiCacheHitSub", {
                cache: formatTokens(summary.cacheReadTokens),
                input: formatTokens(summary.inputTokens),
              })}
              formula={t("kpiCacheHitFormula")}
              values={sparkSeries.cacheRate}
              gradientId="spark-cache"
            />
            <SparkKpiCard
              icon={<Cpu className="w-3.5 h-3.5" />}
              iconTint="bg-sky-500/10 text-sky-600 dark:text-sky-400"
              stroke="#0284c7"
              title={t("kpiOutput")}
              value={formatTokens(summary.outputTokens)}
              exact={formatExact(summary.outputTokens)}
              sub={t("kpiOutputSub", {
                tools: formatExact(summary.toolCalls),
                days: activeDays,
              })}
              formula={t("kpiOutputFormula")}
              values={sparkSeries.output}
              gradientId="spark-output"
            />
            {showEstimatedCost ? (
              <SparkKpiCard
                icon={<Coins className="w-3.5 h-3.5" />}
                iconTint="bg-amber-500/10 text-amber-600 dark:text-amber-400"
                stroke="#d97706"
                title={t("kpiEstCost")}
                value={formatUsd(summary.estimatedCostUsd)}
                exact={t("kpiEstCostExact")}
                sub={t("kpiEstCostSub")}
                formula={t("kpiEstCostFormula")}
                values={sparkSeries.cost}
                gradientId="spark-cost"
              />
            ) : (
              <SparkKpiCard
                icon={<Activity className="w-3.5 h-3.5" />}
                iconTint="bg-zinc-500/10 text-zinc-700 dark:text-zinc-300"
                stroke="#71717a"
                title={t("kpiActiveSessions")}
                value={formatExact(sessionCount)}
                exact={t("kpiActiveDaysExact", { days: activeDays })}
                sub={t("kpiAvgPerSession", {
                  avg:
                    sessionCount > 0
                      ? formatTokens(Math.round(summary.totalTokens / sessionCount))
                      : 0,
                })}
                formula={t("kpiActiveSessionsFormula")}
                values={sparkSeries.calls}
                gradientId="spark-calls"
              />
            )}
          </div>
        </div>

        {/* 右侧今日与预算状态聚焦栏 */}
        <div className="border-t lg:border-t-0 lg:border-l border-[var(--border)] bg-[var(--surface-muted)]/60 p-4.5 flex flex-col justify-between gap-3">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <span className="w-6 h-6 rounded-full bg-zinc-900/8 dark:bg-zinc-100/10 flex items-center justify-center">
                  <Wallet className="w-3.5 h-3.5" />
                </span>
                {t("overviewBudgetCardTitle")}
              </div>
              <span
                className="inline-flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400"
                title={t("quotaLocalEstimateBadge")}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Local
              </span>
            </div>

            {/* 两个紧凑统计瓷砖 */}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                <div className="text-[10px] text-[var(--fg-muted)]">
                  {t("colRootSessions")}
                </div>
                <div className="text-sm font-bold tabular-nums mt-0.5">
                  {formatExact(sessionCount)}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                <div className="text-[10px] text-[var(--fg-muted)]">
                  {t("billingKpiActiveDays")}
                </div>
                <div className="text-sm font-bold tabular-nums mt-0.5">
                  {formatExact(activeDays)}
                </div>
              </div>
            </div>

            {/* 5 小时与自然周参考额度区块 */}
            {quotaSummary && (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5 space-y-2">
                {/* 当前 5h 窗口 */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1 text-[11px]">
                    <span className="text-[var(--fg-muted)] inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {t("quotaCurrent5hLabel")}
                    </span>
                    <span className="font-semibold tabular-nums">
                      {quotaSummary.effectiveWindow5hLimit > 0
                        ? formatQuotaPercent(quotaSummary.currentWindow.ratio)
                        : quotaSummary.metric === "cost"
                          ? formatUsd(quotaSummary.currentWindow.estimatedCostUsd)
                          : formatTokens(quotaSummary.currentWindow.totalTokens)}
                    </span>
                  </div>
                  {quotaSummary.effectiveWindow5hLimit > 0 && (
                    <div className="h-1.5 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          (quotaSummary.currentWindow.ratio ?? 0) >= 1
                            ? "bg-rose-500"
                            : (quotaSummary.currentWindow.ratio ?? 0) >= 0.8
                              ? "bg-amber-500"
                              : "bg-zinc-900 dark:bg-zinc-100"
                        }`}
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round((quotaSummary.currentWindow.ratio ?? 0) * 100),
                          )}%`,
                        }}
                      />
                    </div>
                  )}
                  <div className="text-[10px] text-[var(--fg-muted)] flex items-center justify-between gap-1 tabular-nums">
                    <span className="truncate">
                      {quotaSummary.currentWindow.active
                        ? t("quotaResetIn", {
                            time: formatDurationShort(
                              quotaSummary.currentWindow.remainingSeconds,
                              isEn,
                            ),
                          })
                        : t("quotaIdleHint")}
                    </span>
                    {quotaSummary.window5hIsAuto ? (
                      <span className="shrink-0 px-1.5 py-px rounded bg-[var(--surface-muted)] text-[9px] text-[var(--fg-muted)]">
                        {t("quotaAutoBaselineBadge")}
                      </span>
                    ) : (
                      !quotaSummary.window5hConfigured && (
                        <span className="shrink-0 text-[var(--fg-muted)]/75">
                          {t("quotaNotConfigured")}
                        </span>
                      )
                    )}
                  </div>
                </div>

                {/* 今日累计 5h 额度 + 本周参考额度 */}
                <div className="pt-1.5 border-t border-[var(--border-subtle)] space-y-1.5">
                  <div className="flex items-center justify-between gap-1 text-[11px] tabular-nums">
                    <span className="text-[var(--fg-muted)]">
                      {t("quotaToday5hLabel")}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {quotaSummary.today.windowCount > 0 && (
                        <span className="text-[10px] text-[var(--fg-muted)]">
                          {t("quotaWindowsCount", {
                            count: quotaSummary.today.windowCount,
                          })}
                        </span>
                      )}
                      <span
                        className={`font-semibold ${
                          (quotaSummary.today.ratio ?? 0) >= 1
                            ? "text-amber-600 dark:text-amber-400"
                            : ""
                        }`}
                      >
                        {quotaSummary.effectiveWindow5hLimit > 0
                          ? formatQuotaPercent(quotaSummary.today.ratio)
                          : quotaSummary.metric === "cost"
                            ? formatUsd(quotaSummary.today.estimatedCostUsd)
                            : formatTokens(quotaSummary.today.totalTokens)}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1 text-[11px] tabular-nums">
                      <span className="text-[var(--fg-muted)]">
                        {t("quotaWeeklyLabel")}
                      </span>
                      <span className="font-semibold">
                        {quotaSummary.effectiveWeeklyLimit > 0
                          ? formatQuotaPercent(quotaSummary.currentWeek.ratio)
                          : quotaSummary.metric === "cost"
                            ? formatUsd(quotaSummary.currentWeek.estimatedCostUsd)
                            : formatTokens(quotaSummary.currentWeek.totalTokens)}
                      </span>
                    </div>
                    {quotaSummary.effectiveWeeklyLimit > 0 && (
                      <div className="h-1.5 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            (quotaSummary.currentWeek.ratio ?? 0) >= 1
                              ? "bg-rose-500"
                              : (quotaSummary.currentWeek.ratio ?? 0) >= 0.8
                                ? "bg-amber-500"
                                : "bg-sky-600 dark:bg-sky-400"
                          }`}
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round((quotaSummary.currentWeek.ratio ?? 0) * 100),
                            )}%`,
                          }}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* 已启用的日/月预算进度条（未启用时不占用额外高度） */}
            {(budgetStatus?.daily.enabled || budgetStatus?.monthly.enabled) && (
              <div className="space-y-2">
                {budgetStatus?.daily.enabled && (
                  <BudgetMiniRow
                    label={t("overviewBudgetDailyLabel")}
                    item={budgetStatus.daily}
                    emptyLabel={t("overviewBudgetNotSet")}
                  />
                )}
                {budgetStatus?.monthly.enabled && (
                  <BudgetMiniRow
                    label={t("overviewBudgetMonthlyLabel")}
                    item={budgetStatus.monthly}
                    emptyLabel={t("overviewBudgetNotSet")}
                  />
                )}
              </div>
            )}
          </div>

          <button
            onClick={onGoSettings}
            className="w-full py-2 px-3.5 rounded-full bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 text-xs font-medium flex items-center justify-between transition cursor-pointer"
          >
            <span>{t("quotaManageBtn")}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Token 构成占比条 */}
      <div className="bento-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-semibold">{t("tokenStructure")}</h3>
          <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--fg-muted)] tabular-nums">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-zinc-800 dark:bg-zinc-200" />
              {t("legendCacheRead")} {formatTokens(summary.cacheReadTokens)}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
              {t("legendNewInput")} {formatTokens(summary.inputTokens)}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-teal-500" />
              {t("legendOutput")} {formatTokens(summary.outputTokens)}
            </span>
          </div>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)] flex gap-0.5">
          {summary.totalTokens > 0 && (
            <>
              <div
                className="bg-zinc-800 dark:bg-zinc-200 rounded-l-full transition-all"
                style={{
                  width: `${(summary.cacheReadTokens / summary.totalTokens) * 100}%`,
                }}
              />
              <div
                className="bg-sky-500 transition-all"
                style={{
                  width: `${(summary.inputTokens / summary.totalTokens) * 100}%`,
                }}
              />
              <div
                className="bg-teal-500 rounded-r-full transition-all"
                style={{
                  width: `${(summary.outputTokens / summary.totalTokens) * 100}%`,
                }}
              />
            </>
          )}
        </div>
      </div>

      {/* 趋势图 Bento 卡片（支持柱状图 / 平滑面积图切换） */}
      <div className="bento-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h3 className="text-sm font-semibold">{t("trendTitle")}</h3>
            <p className="text-xs text-[var(--fg-muted)] mt-0.5">
              {t("trendSubtitle")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* 柱状/面积切换 */}
            <div className="inline-flex rounded-full border border-[var(--border)] p-0.5 bg-[var(--surface-muted)]">
              {(
                [
                  ["bar", t("chartModeBar")],
                  ["area", t("chartModeArea")],
                ] as [ChartMode, string][]
              ).map(([m, label]) => (
                <button
                  key={m}
                  onClick={() => setChartMode(m)}
                  className={`px-2.5 py-1 text-xs rounded-full transition cursor-pointer ${
                    chartMode === m
                      ? "bg-[var(--surface)] text-[var(--fg)] font-medium shadow-xs"
                      : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* 日/周/月切换 */}
            <div className="inline-flex rounded-full border border-[var(--border)] p-0.5 bg-[var(--surface-muted)]">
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
                  className={`px-2.5 py-1 text-xs rounded-full transition cursor-pointer ${
                    granularity === g
                      ? "bg-[var(--surface)] text-[var(--fg)] font-medium shadow-xs"
                      : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {trend.length === 0 ? (
          <div className="h-72 flex items-center justify-center text-sm text-[var(--fg-muted)]">
            {t("trendEmpty")}
          </div>
        ) : (
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {chartMode === "bar" ? (
                <BarChart
                  data={trend}
                  margin={{ top: 8, right: 12, left: 4, bottom: 8 }}
                >
                  <CartesianGrid
                    vertical={false}
                    strokeDasharray="3 3"
                    stroke="#a1a1aa"
                    opacity={0.22}
                  />
                  <XAxis
                    dataKey="bucket"
                    tick={{ fontSize: 11, fill: "#71717a" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v) => formatTokens(Number(v))}
                    tick={{ fontSize: 11, fill: "#71717a" }}
                    axisLine={false}
                    tickLine={false}
                    width={58}
                  />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      formatExact(Number(value ?? 0)),
                      String(name ?? ""),
                    ]}
                    contentStyle={{
                      borderRadius: 12,
                      border: "1px solid #27272a",
                      backgroundColor: "#111114",
                      color: "#fafafa",
                      fontSize: 12,
                    }}
                    itemStyle={{ color: "#fafafa" }}
                    labelStyle={{ color: "#a1a1aa", marginBottom: 4 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar
                    dataKey="cacheReadTokens"
                    name={t("legendCacheRead")}
                    stackId="a"
                    fill="#3f3f46"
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
                    fill="#14b8a6"
                    radius={[5, 5, 0, 0]}
                  />
                </BarChart>
              ) : (
                <AreaChart
                  data={trend}
                  margin={{ top: 8, right: 12, left: 4, bottom: 8 }}
                >
                  <defs>
                    <linearGradient id="areaTotal" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#3f3f46" stopOpacity={0.28} />
                      <stop offset="100%" stopColor="#3f3f46" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="areaOutput" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#14b8a6" stopOpacity={0.32} />
                      <stop offset="100%" stopColor="#14b8a6" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    vertical={false}
                    strokeDasharray="3 3"
                    stroke="#a1a1aa"
                    opacity={0.22}
                  />
                  <XAxis
                    dataKey="bucket"
                    tick={{ fontSize: 11, fill: "#71717a" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v) => formatTokens(Number(v))}
                    tick={{ fontSize: 11, fill: "#71717a" }}
                    axisLine={false}
                    tickLine={false}
                    width={58}
                  />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      formatExact(Number(value ?? 0)),
                      String(name ?? ""),
                    ]}
                    contentStyle={{
                      borderRadius: 12,
                      border: "1px solid #27272a",
                      backgroundColor: "#111114",
                      color: "#fafafa",
                      fontSize: 12,
                    }}
                    itemStyle={{ color: "#fafafa" }}
                    labelStyle={{ color: "#a1a1aa", marginBottom: 4 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Area
                    type="monotone"
                    dataKey="totalTokens"
                    name={t("kpiTotalTokens")}
                    stroke="#52525b"
                    strokeWidth={2}
                    fill="url(#areaTotal)"
                  />
                  <Area
                    type="monotone"
                    dataKey="outputTokens"
                    name={t("legendOutput")}
                    stroke="#14b8a6"
                    strokeWidth={2}
                    fill="url(#areaOutput)"
                  />
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}

function SparkKpiCard({
  icon,
  iconTint,
  stroke,
  title,
  value,
  exact,
  sub,
  formula,
  values,
  gradientId,
}: {
  icon: React.ReactNode;
  iconTint: string;
  stroke: string;
  title: string;
  value: string;
  exact: string;
  sub: string;
  formula: string;
  values: number[];
  gradientId: string;
}) {
  return (
    <div className="bento-subcard p-3.5 flex flex-col justify-between min-h-[144px]">
      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${iconTint}`}
            >
              {icon}
            </span>
            <span className="text-xs font-medium text-[var(--fg-muted)] truncate">
              {title}
            </span>
          </div>
          <span
            className="text-[var(--fg-muted)]/60 hover:text-[var(--fg)] transition cursor-help shrink-0"
            title={formula}
          >
            <Info className="w-3.5 h-3.5" />
          </span>
        </div>

        <div
          className="mt-2.5 text-2xl font-bold tracking-tight tabular-nums"
          title={exact}
        >
          {value}
        </div>
        <div className="mt-0.5 text-[11px] text-[var(--fg-muted)] truncate tabular-nums">
          {sub}
        </div>
      </div>

      <MiniSparkline values={values} stroke={stroke} gradientId={gradientId} />
    </div>
  );
}

/** 轻量无坐标轴 SVG 面积 Sparkline */
function MiniSparkline({
  values,
  stroke,
  gradientId,
}: {
  values: number[];
  stroke: string;
  gradientId: string;
}) {
  const width = 220;
  const height = 34;
  const padY = 4;

  const points = useMemo(() => {
    const src = values.length === 0 ? [0, 0] : values.length === 1 ? [values[0], values[0]] : values;
    const max = Math.max(...src);
    const min = Math.min(...src);
    const span = max - min;
    return src.map((v, idx) => {
      const x = (idx / (src.length - 1)) * width;
      const ratio = span > 0 ? (v - min) / span : 0.2;
      const y = height - padY - ratio * (height - padY * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
  }, [values]);

  const linePath = `M ${points.join(" L ")}`;
  const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="w-full h-8 mt-3 overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.22" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradientId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function BudgetMiniRow({
  label,
  item,
  emptyLabel,
}: {
  label: string;
  item?: BudgetPeriodStatus;
  emptyLabel: string;
}) {
  if (!item || !item.enabled) {
    return (
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-[var(--fg-muted)]">{label}</span>
          <span className="text-[var(--fg-muted)]/70">{emptyLabel}</span>
        </div>
      </div>
    );
  }

  const pct = Math.min(100, Math.round(item.ratio * 100));
  const usedText =
    item.metric === "cost"
      ? formatUsd(item.used)
      : formatTokens(Math.round(item.used));
  const limitText =
    item.metric === "cost"
      ? formatUsd(item.limit)
      : formatTokens(Math.round(item.limit));
  const barColor =
    item.level === "exceeded"
      ? "bg-rose-500"
      : item.level === "warning"
        ? "bg-amber-500"
        : "bg-zinc-900 dark:bg-zinc-100";

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 space-y-1.5">
      <div className="flex items-center justify-between text-[11px] tabular-nums">
        <span className="text-[var(--fg-muted)]">{label}</span>
        <span className="font-medium">
          {usedText} / {limitText} ({Math.round(item.ratio * 100)}%)
        </span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${barColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
