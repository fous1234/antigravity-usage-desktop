import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Cpu, FolderGit2, Layers, Settings } from "lucide-react";
import {
  formatCredits,
  formatExact,
  formatPercent,
  formatTokens,
  formatUsd,
  QoderOverviewResponse,
} from "../types";
import { useI18n } from "../i18n";

interface Props {
  data: QoderOverviewResponse | null;
  qoderEnabled: boolean;
  showEstimatedCost: boolean;
  onGoSettings: () => void;
}

export function QoderOverviewTab({
  data,
  qoderEnabled,
  showEstimatedCost,
  onGoSettings,
}: Props) {
  const { t } = useI18n();
  const [trendMode, setTrendMode] = useState<"tokens" | "calls">("tokens");

  const modeBadgeLabel = (mode: string) => {
    if (mode === "tokenplan") return t("qoderModeTokenPlan");
    if (mode === "free") return t("qoderModeFree");
    if (mode === "custom") return t("qoderModeCustom");
    if (mode === "official") return t("qoderModeOfficial");
    return t("qoderModeUnclassified");
  };

  if (!qoderEnabled) {
    return (
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-10 text-center space-y-3">
        <div className="text-sm font-semibold">{t("qoderDisabledTitle")}</div>
        <p className="text-xs text-[var(--fg-muted)] max-w-md mx-auto">
          {t("qoderDisabledDesc")}
        </p>
        <button
          onClick={onGoSettings}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950 cursor-pointer"
        >
          <Settings className="w-3.5 h-3.5" />
          {t("qoderGoSettings")}
        </button>
      </div>
    );
  }

  if (!data || !data.dirDetected) {
    return (
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-10 text-center space-y-3">
        <div className="text-sm font-semibold">{t("qoderNotDetectedTitle")}</div>
        <p className="text-xs text-[var(--fg-muted)] max-w-md mx-auto">
          {t("qoderNotDetectedDesc")}
        </p>
        <button
          onClick={onGoSettings}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950 cursor-pointer"
        >
          <Settings className="w-3.5 h-3.5" />
          {t("qoderGoSettings")}
        </button>
      </div>
    );
  }

  const { totals } = data;
  const totalSafe = Math.max(1, totals.totalTokens);
  const inputPct = (totals.inputTokens / totalSafe) * 100;
  const cachePct = (totals.cacheReadTokens / totalSafe) * 100;
  const outputPct = (totals.outputTokens / totalSafe) * 100;

  return (
    <div className="space-y-5">
      {/* 核心 KPI 网格 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--fg-muted)]">
            <span>{t("kpiTotalTokens")}</span>
            {data.hasEstimated && (
              <span
                className="px-1.5 py-0.5 rounded-md text-[10px] bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60"
                title={t("qoderEstBreakdownTip", {
                  real: formatTokens(data.realTokens),
                  est: formatTokens(data.estimatedTokens),
                })}
              >
                {t("qoderEstBadge")}
              </span>
            )}
          </div>
          <div
            className="text-2xl font-bold tracking-tight mt-1 tabular-nums"
            title={
              data.hasEstimated
                ? t("qoderEstBreakdownTip", {
                    real: formatExact(data.realTokens),
                    est: formatExact(data.estimatedTokens),
                  })
                : formatExact(totals.totalTokens)
            }
          >
            {formatTokens(totals.totalTokens)}
          </div>
          <div className="text-[11px] text-[var(--fg-muted)] mt-1.5 tabular-nums">
            {t("kpiTotalTokensSub", {
              calls: totals.calls,
              sessions: data.totalSessions,
            })}
            {data.hasEstimated && (
              <>
                {" "}
                · {formatTokens(data.realTokens)} + ~{formatTokens(data.estimatedTokens)}
              </>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs text-[var(--fg-muted)]">{t("qoderKpiCredits")}</div>
          <div className="text-2xl font-bold tracking-tight mt-1 tabular-nums text-amber-600 dark:text-amber-400">
            {formatCredits(data.totalCredits)}
          </div>
          <div className="text-[11px] text-[var(--fg-muted)] mt-1.5 tabular-nums">
            {t("qoderKpiCreditsSub")}
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs text-[var(--fg-muted)]">{t("kpiCacheHit")}</div>
          <div className="text-2xl font-bold tracking-tight mt-1 tabular-nums text-emerald-600 dark:text-emerald-400">
            {totals.totalInputTokens > 0 ? formatPercent(totals.cacheHitRate) : "--"}
          </div>
          <div className="text-[11px] text-[var(--fg-muted)] mt-1.5 tabular-nums">
            {t("kpiActiveDaysExact", { days: data.activeDays })} ·{" "}
            {t("qoderSubagentCount", { count: data.subagentSessions })}
          </div>
        </div>

        {showEstimatedCost ? (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="text-xs text-[var(--fg-muted)]">{t("kpiEstCost")}</div>
            <div className="text-2xl font-bold tracking-tight mt-1 tabular-nums">
              {data.pricingMatched ? formatUsd(totals.estimatedCostUsd) : "--"}
            </div>
            <div className="text-[11px] text-[var(--fg-muted)] mt-1.5">
              {data.pricingMatched ? t("kpiEstCostSub") : t("qoderUnpricedHint")}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="text-xs text-[var(--fg-muted)]">{t("kpiOutput")}</div>
            <div
              className="text-2xl font-bold tracking-tight mt-1 tabular-nums text-violet-600 dark:text-violet-400"
              title={formatExact(totals.outputTokens)}
            >
              {totals.outputTokens > 0 ? formatTokens(totals.outputTokens) : "--"}
            </div>
            <div className="text-[11px] text-[var(--fg-muted)] mt-1.5 tabular-nums">
              {t("qoderSubagentCount", { count: data.subagentSessions })}
            </div>
          </div>
        )}
      </div>

      {/* Token 构成占比条 */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[var(--fg-muted)]" />
            {t("tokenStructure")}
          </span>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--fg-muted)] tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-sky-500" />
              {t("legendNewInput")} {formatTokens(totals.inputTokens)} ({inputPct.toFixed(1)}%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              {t("legendCacheRead")} {formatTokens(totals.cacheReadTokens)} ({cachePct.toFixed(1)}%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-violet-500" />
              {t("legendOutput")} {formatTokens(totals.outputTokens)} ({outputPct.toFixed(1)}%)
            </span>
          </div>
        </div>
        <div className="h-2.5 w-full rounded-full overflow-hidden bg-[var(--surface-muted)] flex">
          <div className="bg-sky-500 h-full" style={{ width: `${inputPct}%` }} />
          <div className="bg-emerald-500 h-full" style={{ width: `${cachePct}%` }} />
          <div className="bg-violet-500 h-full" style={{ width: `${outputPct}%` }} />
        </div>
      </div>

      {/* 按日趋势图（支持按调用次数 / 按 Token 切换，确保未上报 Token 的历史日期也完整可见） */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-semibold">{t("trendTitle")}</h2>
            <span className="text-[11px] text-[var(--fg-muted)] tabular-nums">
              {t("kpiActiveDaysExact", { days: data.activeDays })}
            </span>
          </div>
          <div className="inline-flex rounded-full border border-[var(--border)] p-0.5 bg-[var(--surface-muted)] text-[11px]">
            <button
              type="button"
              onClick={() => setTrendMode("tokens")}
              className={`px-2.5 py-1 rounded-full transition cursor-pointer ${
                trendMode === "tokens"
                  ? "bg-[var(--surface)] text-[var(--fg)] font-medium shadow-xs"
                  : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
              }`}
            >
              {t("qoderTrendByTokens")}
            </button>
            <button
              type="button"
              onClick={() => setTrendMode("calls")}
              className={`px-2.5 py-1 rounded-full transition cursor-pointer ${
                trendMode === "calls"
                  ? "bg-[var(--surface)] text-[var(--fg)] font-medium shadow-xs"
                  : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
              }`}
            >
              {t("qoderTrendByCalls")}
            </button>
          </div>
        </div>
        {data.dailySeries.length === 0 ? (
          <div className="h-56 flex items-center justify-center text-xs text-[var(--fg-muted)]">
            {t("qoderEmptyRange")}
          </div>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                key={trendMode}
                data={data.dailySeries}
                margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.1} />
                <XAxis dataKey="bucket" tick={{ fontSize: 11 }} />
                <YAxis
                  tickFormatter={(v) =>
                    trendMode === "calls" ? String(v) : formatTokens(Number(v))
                  }
                  tick={{ fontSize: 11 }}
                  width={56}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: 12,
                    border: "1px solid #27272a",
                    backgroundColor: "rgba(9, 9, 11, 0.94)",
                    color: "#fafafa",
                    fontSize: 12,
                  }}
                  itemStyle={{ color: "#fafafa" }}
                  labelStyle={{ color: "#a1a1aa", marginBottom: 4 }}
                  formatter={(value: unknown, name: unknown) => [
                    formatExact(Number(value ?? 0)),
                    String(name ?? ""),
                  ]}
                />
                {trendMode === "calls" && (
                  <Bar
                    dataKey="calls"
                    name={t("colCalls")}
                    fill="#6366f1"
                    radius={[4, 4, 0, 0]}
                  />
                )}
                {trendMode === "tokens" && (
                  <Bar dataKey="inputTokens" name={t("legendNewInput")} stackId="a" fill="#0ea5e9" />
                )}
                {trendMode === "tokens" && (
                  <Bar dataKey="cacheReadTokens" name={t("legendCacheRead")} stackId="a" fill="#10b981" />
                )}
                {trendMode === "tokens" && (
                  <Bar
                    dataKey="outputTokens"
                    name={t("legendOutput")}
                    stackId="a"
                    fill="#8b5cf6"
                    radius={[4, 4, 0, 0]}
                  />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Top 项目 & Top 模型速览 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <FolderGit2 className="w-4 h-4 text-[var(--fg-muted)]" />
            {t("qoderTopProjects")}
          </div>
          {data.topProjects.length === 0 ? (
            <div className="text-xs text-[var(--fg-muted)] py-6 text-center">{t("qoderEmptyRange")}</div>
          ) : (
            <div className="space-y-2.5">
              {data.topProjects.map((item) => (
                <div key={item.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-medium truncate" title={item.subtitle}>
                      {item.label}
                    </span>
                    <span
                      className="tabular-nums text-[var(--fg-muted)] shrink-0"
                      title={
                        item.hasEstimated
                          ? t("qoderEstBreakdownTip", {
                              real: formatTokens(item.realTokens),
                              est: formatTokens(item.estimatedTokens),
                            })
                          : undefined
                      }
                    >
                      {item.hasEstimated ? "~" : ""}
                      {formatTokens(item.metrics.totalTokens)} ·{" "}
                      {(item.shareRatio * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                    <div
                      className="h-full bg-zinc-900 dark:bg-zinc-100 rounded-full"
                      style={{ width: `${Math.max(3, item.shareRatio * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Cpu className="w-4 h-4 text-[var(--fg-muted)]" />
            {t("qoderTopModels")}
          </div>
          {data.topModels.length === 0 ? (
            <div className="text-xs text-[var(--fg-muted)] py-6 text-center">{t("qoderEmptyRange")}</div>
          ) : (
            <div className="space-y-2.5">
              {data.topModels.map((item) => (
                <div key={item.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono truncate" title={item.subtitle}>
                        {item.label}
                      </span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] bg-[var(--surface-muted)] text-[var(--fg-muted)] shrink-0">
                        {modeBadgeLabel(item.planMode)}
                      </span>
                    </div>
                    <span
                      className="tabular-nums text-[var(--fg-muted)] shrink-0"
                      title={
                        item.hasEstimated
                          ? t("qoderEstBreakdownTip", {
                              real: formatTokens(item.realTokens),
                              est: formatTokens(item.estimatedTokens),
                            })
                          : undefined
                      }
                    >
                      {item.hasEstimated ? "~" : ""}
                      {formatTokens(item.metrics.totalTokens)} ·{" "}
                      {(item.shareRatio * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 rounded-full"
                      style={{ width: `${Math.max(3, item.shareRatio * 100)}%` }}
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
