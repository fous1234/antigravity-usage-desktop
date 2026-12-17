import { useMemo, useState } from "react";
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
  ArrowRight,
  Coins,
  Cpu,
  Database,
  FolderGit2,
  Layers,
  Settings,
  Sparkles,
} from "lucide-react";
import {
  formatCredits,
  formatExact,
  formatPercent,
  formatTokens,
  formatUsd,
  Granularity,
  QoderOverviewResponse,
} from "../types";
import { useI18n } from "../i18n";
import { StackedTokenTooltip } from "./StackedTokenTooltip";

interface Props {
  data: QoderOverviewResponse | null;
  qoderEnabled: boolean;
  showEstimatedCost: boolean;
  granularity: Granularity;
  onGranularityChange: (g: Granularity) => void;
  onGoSettings: () => void;
}

type TrendMode = "tokens" | "calls";
type ChartMode = "bar" | "area";

export function QoderOverviewTab({
  data,
  qoderEnabled,
  showEstimatedCost,
  granularity,
  onGranularityChange,
  onGoSettings,
}: Props) {
  const { t } = useI18n();
  const [trendMode, setTrendMode] = useState<TrendMode>("tokens");
  const [chartMode, setChartMode] = useState<ChartMode>("bar");

  const sparkSeries = useMemo(() => {
    const pts = data?.dailySeries ?? [];
    return {
      total: pts.map((p) => p.totalTokens),
      calls: pts.map((p) => p.calls),
      cacheRate: pts.map((p) => {
        const totalIn = p.inputTokens + p.cacheReadTokens;
        return totalIn > 0 ? p.cacheReadTokens / totalIn : 0;
      }),
      output: pts.map((p) => p.outputTokens),
      cost: pts.map((p) => p.estimatedCostUsd),
    };
  }, [data]);

  const modeBadgeLabel = (mode: string) => {
    if (mode === "tokenplan") return t("qoderModeTokenPlan");
    if (mode === "free") return t("qoderModeFree");
    if (mode === "custom") return t("qoderModeCustom");
    if (mode === "official") return t("qoderModeOfficial");
    return t("qoderModeUnclassified");
  };

  if (!qoderEnabled) {
    return (
      <div className="bento-card p-12 text-center space-y-3">
        <div className="text-sm font-semibold">{t("qoderDisabledTitle")}</div>
        <p className="text-xs text-[var(--fg-muted)] max-w-md mx-auto">
          {t("qoderDisabledDesc")}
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

  if (!data || !data.dirDetected) {
    return (
      <div className="bento-card p-12 text-center space-y-3">
        <div className="text-sm font-semibold">{t("qoderNotDetectedTitle")}</div>
        <p className="text-xs text-[var(--fg-muted)] max-w-md mx-auto">
          {t("qoderNotDetectedDesc")}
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

  const { totals } = data;
  const totalSafe = Math.max(1, totals.totalTokens);
  const cachePct = (totals.cacheReadTokens / totalSafe) * 100;
  const inputPct = (totals.inputTokens / totalSafe) * 100;
  const outputPct = (totals.outputTokens / totalSafe) * 100;
  const realPct = (data.realTokens / totalSafe) * 100;
  const estPct = (data.estimatedTokens / totalSafe) * 100;

  return (
    <div className="space-y-5">
      {/* 顶部 Hero Bento 容器：左侧 2×2 Sparkline KPI 子卡 + 右侧数据构成与估算侧卡 */}
      <div className="bento-card overflow-hidden grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_17rem]">
        {/* 左侧 KPI 区域 */}
        <div className="p-5 space-y-4">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight">
              {t("qoderHeroTitle")}
            </h2>
            <p className="text-xs text-[var(--fg-muted)] mt-0.5">
              {t("qoderHeroSub")}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <QoderSparkKpiCard
              icon={<Layers className="w-3.5 h-3.5" />}
              iconTint="bg-zinc-900/8 text-zinc-800 dark:bg-zinc-100/10 dark:text-zinc-200"
              stroke="#52525b"
              title={t("kpiTotalTokens")}
              badge={data.hasEstimated ? t("qoderEstBadge") : undefined}
              badgeTip={
                data.hasEstimated
                  ? t("qoderEstBreakdownTip", {
                      real: formatTokens(data.realTokens),
                      est: formatTokens(data.estimatedTokens),
                    })
                  : undefined
              }
              value={formatTokens(totals.totalTokens)}
              exact={
                data.hasEstimated
                  ? t("qoderEstBreakdownTip", {
                      real: formatExact(data.realTokens),
                      est: formatExact(data.estimatedTokens),
                    })
                  : formatExact(totals.totalTokens)
              }
              sub={t("kpiTotalTokensSub", {
                calls: formatExact(totals.calls),
                sessions: data.totalSessions,
              })}
              values={sparkSeries.total}
              gradientId="qoder-spark-total"
            />

            <QoderSparkKpiCard
              icon={<Sparkles className="w-3.5 h-3.5" />}
              iconTint="bg-amber-500/10 text-amber-600 dark:text-amber-400"
              stroke="#d97706"
              title={t("qoderKpiCredits")}
              value={formatCredits(data.totalCredits)}
              exact={formatCredits(data.totalCredits)}
              sub={t("qoderKpiCreditsSub")}
              values={sparkSeries.calls}
              gradientId="qoder-spark-credits"
            />

            <QoderSparkKpiCard
              icon={<Database className="w-3.5 h-3.5" />}
              iconTint="bg-teal-500/10 text-teal-600 dark:text-teal-400"
              stroke="#0d9488"
              title={t("kpiCacheHit")}
              value={totals.totalInputTokens > 0 ? formatPercent(totals.cacheHitRate) : "--"}
              exact={t("kpiCacheHitExact", {
                total: formatExact(totals.totalInputTokens),
              })}
              sub={`${t("kpiActiveDaysExact", { days: data.activeDays })} · ${t("qoderSubagentCount", { count: data.subagentSessions })}`}
              values={sparkSeries.cacheRate}
              gradientId="qoder-spark-cache"
            />

            {showEstimatedCost ? (
              <QoderSparkKpiCard
                icon={<Coins className="w-3.5 h-3.5" />}
                iconTint="bg-sky-500/10 text-sky-600 dark:text-sky-400"
                stroke="#0284c7"
                title={t("kpiEstCost")}
                value={data.pricingMatched ? formatUsd(totals.estimatedCostUsd) : "--"}
                exact={data.pricingMatched ? formatUsd(totals.estimatedCostUsd) : t("qoderUnpricedHint")}
                sub={data.pricingMatched ? t("kpiEstCostSub") : t("qoderUnpricedHint")}
                values={sparkSeries.cost}
                gradientId="qoder-spark-cost"
              />
            ) : (
              <QoderSparkKpiCard
                icon={<Cpu className="w-3.5 h-3.5" />}
                iconTint="bg-sky-500/10 text-sky-600 dark:text-sky-400"
                stroke="#0284c7"
                title={t("kpiOutput")}
                value={totals.outputTokens > 0 ? formatTokens(totals.outputTokens) : "--"}
                exact={formatExact(totals.outputTokens)}
                sub={t("qoderSubagentCount", { count: data.subagentSessions })}
                values={sparkSeries.output}
                gradientId="qoder-spark-output"
              />
            )}
          </div>
        </div>

        {/* 右侧：Qoder 数据构成与估算侧卡（对齐 Antigravity Hero 右侧卡比例） */}
        <div className="border-t lg:border-t-0 lg:border-l border-[var(--border)] bg-[var(--surface-muted)]/35 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                {t("qoderSideCardTitle")}
              </div>
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-zinc-900/8 dark:bg-zinc-100/10 text-[var(--fg-muted)]">
                Local
              </span>
            </div>

            {/* 真实 vs 估算 Token 占比卡片 */}
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2.5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] tabular-nums">
                  <span className="text-[var(--fg-muted)] flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-zinc-800 dark:bg-zinc-200" />
                    {t("qoderRealReportedLabel")}
                  </span>
                  <span className="font-semibold">
                    {formatTokens(data.realTokens)} ({realPct.toFixed(1)}%)
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] tabular-nums">
                  <span className="text-[var(--fg-muted)] flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                    {t("qoderEstimatedLabel")}
                  </span>
                  <span className="font-semibold text-amber-600 dark:text-amber-400">
                    ~{formatTokens(data.estimatedTokens)} ({estPct.toFixed(1)}%)
                  </span>
                </div>
              </div>

              <div className="h-2 w-full rounded-full overflow-hidden bg-[var(--surface-muted)] flex gap-0.5">
                {data.realTokens > 0 && (
                  <div
                    className="h-full bg-zinc-800 dark:bg-zinc-200 transition-all"
                    style={{ width: `${realPct}%` }}
                  />
                )}
                {data.estimatedTokens > 0 && (
                  <div
                    className="h-full bg-amber-500/85 transition-all"
                    style={{ width: `${estPct}%` }}
                  />
                )}
              </div>
            </div>

            {/* 关键计数摘要 */}
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2 text-[11px] tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-[var(--fg-muted)]">{t("kpiActiveSessions")}</span>
                <span className="font-semibold">
                  {data.totalSessions} · {t("qoderSubagentCount", { count: data.subagentSessions })}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--fg-muted)]">{t("colCalls")}</span>
                <span className="font-semibold">{formatExact(totals.calls)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--fg-muted)]">{t("qoderColCredits")}</span>
                <span className="font-semibold text-amber-600 dark:text-amber-400">
                  {formatCredits(data.totalCredits)}
                </span>
              </div>
            </div>
          </div>

          <button
            onClick={onGoSettings}
            className="w-full py-2 px-3.5 rounded-full bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 text-xs font-medium flex items-center justify-between transition cursor-pointer"
          >
            <span>{t("qoderManageAliasBtn")}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Token 构成占比条（对齐 Antigravity v0.6 低饱和语义色板） */}
      <div className="bento-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-semibold">{t("tokenStructure")}</h3>
          <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--fg-muted)] tabular-nums">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-zinc-800 dark:bg-zinc-200" />
              {t("legendCacheRead")} {formatTokens(totals.cacheReadTokens)} ({cachePct.toFixed(1)}%)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
              {t("legendNewInput")} {formatTokens(totals.inputTokens)} ({inputPct.toFixed(1)}%)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-teal-500" />
              {t("legendOutput")} {formatTokens(totals.outputTokens)} ({outputPct.toFixed(1)}%)
            </span>
          </div>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)] flex gap-0.5">
          {totals.totalTokens > 0 && (
            <>
              {cachePct > 0 && (
                <div
                  className="bg-zinc-800 dark:bg-zinc-200 rounded-l-full transition-all"
                  style={{ width: `${cachePct}%` }}
                />
              )}
              {inputPct > 0 && (
                <div
                  className="bg-sky-500 transition-all"
                  style={{ width: `${inputPct}%` }}
                />
              )}
              {outputPct > 0 && (
                <div
                  className="bg-teal-500 rounded-r-full transition-all"
                  style={{ width: `${outputPct}%` }}
                />
              )}
            </>
          )}
        </div>
      </div>

      {/* 趋势图 Bento 卡片（支持按 Token/按调用次数 × 柱状图/面积图 4 种组合切换） */}
      <div className="bento-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold">{t("trendTitle")}</h3>
              <span className="text-[11px] text-[var(--fg-muted)] tabular-nums">
                {t("kpiActiveDaysExact", { days: data.activeDays })}
              </span>
            </div>
            <p className="text-xs text-[var(--fg-muted)] mt-0.5">
              {t("qoderTrendSub")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 柱状图 / 面积图切换 */}
            <div className="inline-flex rounded-full border border-[var(--border)] p-0.5 bg-[var(--surface-muted)]">
              {(
                [
                  ["bar", t("chartModeBar")],
                  ["area", t("chartModeArea")],
                ] as [ChartMode, string][]
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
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

            {/* 按 Token / 按调用次数切换 */}
            <div className="inline-flex rounded-full border border-[var(--border)] p-0.5 bg-[var(--surface-muted)]">
              {(
                [
                  ["tokens", t("qoderTrendByTokens")],
                  ["calls", t("qoderTrendByCalls")],
                ] as [TrendMode, string][]
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setTrendMode(m)}
                  className={`px-2.5 py-1 text-xs rounded-full transition cursor-pointer ${
                    trendMode === m
                      ? "bg-[var(--surface)] text-[var(--fg)] font-medium shadow-xs"
                      : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* 粒度切换（按时 / 按日 / 按周 / 按月） */}
            <div className="inline-flex rounded-full border border-[var(--border)] p-0.5 bg-[var(--surface-muted)]">
              {(
                [
                  ["hour", t("granHour")],
                  ["day", t("granDay")],
                  ["week", t("granWeek")],
                  ["month", t("granMonth")],
                ] as [Granularity, string][]
              ).map(([g, label]) => (
                <button
                  key={g}
                  type="button"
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

        {data.dailySeries.length === 0 ? (
          <div className="h-72 flex items-center justify-center text-sm text-[var(--fg-muted)]">
            {t("qoderEmptyRange")}
          </div>
        ) : (
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {chartMode === "bar" ? (
                <BarChart
                  key={`bar-${trendMode}`}
                  data={data.dailySeries}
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
                    minTickGap={24}
                  />
                  <YAxis
                    tickFormatter={(v) =>
                      trendMode === "calls" ? String(v) : formatTokens(Number(v))
                    }
                    tick={{ fontSize: 11, fill: "#71717a" }}
                    axisLine={false}
                    tickLine={false}
                    width={58}
                  />
                  {trendMode === "tokens" ? (
                    <Tooltip
                      content={
                        <StackedTokenTooltip
                          totalLabel={t("colTotalTokens")}
                          cacheHitLabel={t("colCacheHitRate")}
                        />
                      }
                    />
                  ) : (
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
                  )}
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  {trendMode === "calls" && (
                    <Bar
                      dataKey="calls"
                      name={t("colCalls")}
                      fill="#6366f1"
                      radius={[5, 5, 0, 0]}
                    />
                  )}
                  {trendMode === "tokens" && (
                    <Bar
                      dataKey="cacheReadTokens"
                      name={t("legendCacheRead")}
                      stackId="a"
                      fill="#3f3f46"
                    />
                  )}
                  {trendMode === "tokens" && (
                    <Bar
                      dataKey="inputTokens"
                      name={t("legendNewInput")}
                      stackId="a"
                      fill="#0ea5e9"
                    />
                  )}
                  {trendMode === "tokens" && (
                    <Bar
                      dataKey="outputTokens"
                      name={t("legendOutput")}
                      stackId="a"
                      fill="#14b8a6"
                      radius={[5, 5, 0, 0]}
                    />
                  )}
                </BarChart>
              ) : (
                <AreaChart
                  key={`area-${trendMode}`}
                  data={data.dailySeries}
                  margin={{ top: 8, right: 12, left: 4, bottom: 8 }}
                >
                  <defs>
                    <linearGradient id="qoderAreaTotal" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#0284c7" stopOpacity={0.28} />
                      <stop offset="100%" stopColor="#0284c7" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="qoderAreaOutput" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#14b8a6" stopOpacity={0.32} />
                      <stop offset="100%" stopColor="#14b8a6" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="qoderAreaCalls" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#6366f1" stopOpacity={0.3} />
                      <stop offset="100%" stopColor="#6366f1" stopOpacity={0.02} />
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
                    minTickGap={24}
                  />
                  <YAxis
                    tickFormatter={(v) =>
                      trendMode === "calls" ? String(v) : formatTokens(Number(v))
                    }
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
                  {trendMode === "calls" && (
                    <Area
                      type="monotone"
                      dataKey="calls"
                      name={t("colCalls")}
                      stroke="#6366f1"
                      strokeWidth={2}
                      fill="url(#qoderAreaCalls)"
                    />
                  )}
                  {trendMode === "tokens" && (
                    <Area
                      type="monotone"
                      dataKey="totalTokens"
                      name={t("kpiTotalTokens")}
                      stroke="#0284c7"
                      strokeWidth={2}
                      fill="url(#qoderAreaTotal)"
                    />
                  )}
                  {trendMode === "tokens" && (
                    <Area
                      type="monotone"
                      dataKey="outputTokens"
                      name={t("legendOutput")}
                      stroke="#14b8a6"
                      strokeWidth={2}
                      fill="url(#qoderAreaOutput)"
                    />
                  )}
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Top 项目 & Top 模型速览（.bento-card 统一视觉） */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bento-card p-5 space-y-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <span className="w-7 h-7 rounded-full bg-zinc-900/8 dark:bg-zinc-100/10 flex items-center justify-center">
              <FolderGit2 className="w-3.5 h-3.5" />
            </span>
            {t("qoderTopProjects")}
          </div>
          {data.topProjects.length === 0 ? (
            <div className="text-xs text-[var(--fg-muted)] py-6 text-center">
              {t("qoderEmptyRange")}
            </div>
          ) : (
            <div className="space-y-3">
              {data.topProjects.map((item) => (
                <div key={item.key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-medium truncate" title={item.subtitle}>
                      {item.label}
                    </span>
                    <span className="text-[var(--fg-muted)] tabular-nums shrink-0">
                      {item.hasEstimated ? "~" : ""}
                      {formatTokens(item.metrics.totalTokens)} ·{" "}
                      {(item.shareRatio * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-zinc-900 dark:bg-zinc-100 transition-all"
                      style={{
                        width: `${Math.max(2, Math.round(item.shareRatio * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bento-card p-5 space-y-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <span className="w-7 h-7 rounded-full bg-teal-500/10 text-teal-600 dark:text-teal-400 flex items-center justify-center">
              <Cpu className="w-3.5 h-3.5" />
            </span>
            {t("qoderTopModels")}
          </div>
          {data.topModels.length === 0 ? (
            <div className="text-xs text-[var(--fg-muted)] py-6 text-center">
              {t("qoderEmptyRange")}
            </div>
          ) : (
            <div className="space-y-3">
              {data.topModels.map((item) => (
                <div key={item.key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-medium truncate font-mono" title={item.subtitle}>
                        {item.label}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-[var(--surface-muted)] text-[var(--fg-muted)] shrink-0">
                        {modeBadgeLabel(item.planMode)}
                      </span>
                      {item.hasEstimated && (
                        <span className="px-1 py-0.5 rounded text-[10px] bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 shrink-0">
                          {t("qoderEstBadge")}
                        </span>
                      )}
                    </div>
                    <span className="text-[var(--fg-muted)] tabular-nums shrink-0">
                      {formatTokens(item.metrics.totalTokens)} ·{" "}
                      {(item.shareRatio * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-teal-500 transition-all"
                      style={{
                        width: `${Math.max(2, Math.round(item.shareRatio * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** 对齐 Antigravity v0.6 的 Sparkline KPI 子卡 */
function QoderSparkKpiCard({
  icon,
  iconTint,
  stroke,
  title,
  badge,
  badgeTip,
  value,
  exact,
  sub,
  values,
  gradientId,
}: {
  icon: React.ReactNode;
  iconTint: string;
  stroke: string;
  title: string;
  badge?: string;
  badgeTip?: string;
  value: string;
  exact: string;
  sub: string;
  values: number[];
  gradientId: string;
}) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col justify-between transition hover:border-zinc-400/70 dark:hover:border-zinc-600">
      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${iconTint}`}>
              {icon}
            </span>
            <span className="text-xs text-[var(--fg-muted)] truncate">{title}</span>
          </div>
          {badge && (
            <span
              className="px-1.5 py-0.5 rounded-md text-[10px] bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60 shrink-0"
              title={badgeTip}
            >
              {badge}
            </span>
          )}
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

      <QoderMiniSparkline values={values} stroke={stroke} gradientId={gradientId} />
    </div>
  );
}

/** 轻量无坐标轴 SVG 面积 Sparkline（与 OverviewTab 风格一致） */
function QoderMiniSparkline({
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
    const src =
      values.length === 0
        ? [0, 0]
        : values.length === 1
          ? [values[0], values[0]]
          : values;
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
