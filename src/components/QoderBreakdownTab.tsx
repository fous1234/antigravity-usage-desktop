import { useMemo, useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { Cpu, FolderGit2, Settings } from "lucide-react";
import {
  formatCredits,
  formatExact,
  formatPercent,
  formatTokens,
  formatUsd,
  QoderBreakdownItem,
  QoderBreakdownResponse,
} from "../types";
import { useI18n } from "../i18n";

const PIE_COLORS = [
  "#18181b",
  "#0284c7",
  "#0d9488",
  "#6366f1",
  "#d97706",
  "#e11d48",
  "#71717a",
  "#a1a1aa",
];

interface Props {
  data: QoderBreakdownResponse | null;
  qoderEnabled: boolean;
  showEstimatedCost: boolean;
  onGoSettings: () => void;
}

export function QoderBreakdownTab({
  data,
  qoderEnabled,
  showEstimatedCost,
  onGoSettings,
}: Props) {
  const { t } = useI18n();
  const [mode, setMode] = useState<"projects" | "models">("projects");
  const [sortField, setSortField] = useState<"calls" | "tokens" | "credits" | "cache" | "cost">("tokens");
  const [sortDesc, setSortDesc] = useState(true);

  const modeBadgeLabel = (m: string) => {
    if (m === "tokenplan") return t("qoderModeTokenPlan");
    if (m === "free") return t("qoderModeFree");
    if (m === "custom") return t("qoderModeCustom");
    if (m === "official") return t("qoderModeOfficial");
    return t("qoderModeUnclassified");
  };

  const items = useMemo<QoderBreakdownItem[]>(() => {
    const raw = mode === "projects" ? data?.projects ?? [] : data?.models ?? [];
    const copy = [...raw];
    copy.sort((a, b) => {
      let diff = 0;
      if (sortField === "calls") diff = a.metrics.calls - b.metrics.calls;
      else if (sortField === "tokens") diff = a.metrics.totalTokens - b.metrics.totalTokens;
      else if (sortField === "credits") diff = a.credits - b.credits;
      else if (sortField === "cache") diff = a.metrics.cacheHitRate - b.metrics.cacheHitRate;
      else diff = a.metrics.estimatedCostUsd - b.metrics.estimatedCostUsd;
      return sortDesc ? -diff : diff;
    });
    return copy;
  }, [data, mode, sortField, sortDesc]);

  if (!qoderEnabled || !data || !data.dirDetected) {
    return (
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-10 text-center space-y-3">
        <div className="text-sm font-semibold">
          {!qoderEnabled ? t("qoderDisabledTitle") : t("qoderNotDetectedTitle")}
        </div>
        <p className="text-xs text-[var(--fg-muted)] max-w-md mx-auto">
          {!qoderEnabled ? t("qoderDisabledDesc") : t("qoderNotDetectedDesc")}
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

  const toggleSort = (field: "calls" | "tokens" | "credits" | "cache" | "cost") => {
    if (sortField === field) {
      setSortDesc((v) => !v);
    } else {
      setSortField(field);
      setSortDesc(true);
    }
  };

  // 环形图按总 Token（真实 + 本地估算）展示全部模型/项目
  const pieData = items.slice(0, 8).map((item) => ({
    name: item.label,
    value: item.metrics.totalTokens,
    shareRatio: item.shareRatio,
    hasEstimated: item.hasEstimated,
  }));

  return (
    <div className="space-y-5">
      {/* 顶部维度切换 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full border border-[var(--border)] p-0.5 bg-[var(--surface-muted)]">
          <button
            onClick={() => setMode("projects")}
            className={`px-3.5 py-1.5 text-xs rounded-full flex items-center gap-1.5 transition cursor-pointer ${
              mode === "projects"
                ? "bg-[var(--surface)] text-[var(--fg)] font-medium shadow-xs"
                : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
            }`}
          >
            <FolderGit2 className="w-3.5 h-3.5" />
            {t("qoderTabProjects")} ({data.projects.length})
          </button>
          <button
            onClick={() => setMode("models")}
            className={`px-3.5 py-1.5 text-xs rounded-full flex items-center gap-1.5 transition cursor-pointer ${
              mode === "models"
                ? "bg-[var(--surface)] text-[var(--fg)] font-medium shadow-xs"
                : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            {t("qoderTabModels")} ({data.models.length})
          </button>
        </div>

        <div className="text-xs text-[var(--fg-muted)] tabular-nums">
          {formatTokens(data.totals.totalTokens)} Tokens · {data.totals.calls} calls
        </div>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-10 text-center text-xs text-[var(--fg-muted)]">
          {t("qoderEmptyRange")}
        </div>
      ) : (
        <>
          {/* 占比环形图 + 图例 */}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
            <div className="md:col-span-5 h-52">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={56}
                    outerRadius={84}
                    paddingAngle={2}
                  >
                    {pieData.map((entry, idx) => (
                      <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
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
                    formatter={(value: unknown, _name: unknown, entry: { payload?: { shareRatio?: number } }) => {
                      const pct = ((entry?.payload?.shareRatio ?? 0) * 100).toFixed(1);
                      return [`${formatExact(Number(value ?? 0))} (${pct}%)`, ""];
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="md:col-span-7 space-y-2">
              {pieData.map((entry, idx) => (
                <div key={entry.name} className="flex items-center justify-between text-xs gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                    />
                    <span className="truncate font-mono">{entry.name}</span>
                  </div>
                  <div className="flex items-center gap-3 tabular-nums shrink-0">
                    <span className="font-medium">
                      {entry.hasEstimated ? "~" : ""}
                      {formatTokens(entry.value)}
                    </span>
                    <span className="text-[var(--fg-muted)] w-12 text-right">
                      {(entry.shareRatio * 100).toFixed(1)}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 完整明细表 */}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--fg-muted)] bg-[var(--surface-muted)]/50">
                    <th className="text-left font-medium px-4 py-3">
                      {mode === "projects" ? t("qoderTabProjects") : t("qoderTabModels")}
                    </th>
                    {mode === "models" && (
                      <th className="text-left font-medium px-3 py-3">{t("qoderModeCol")}</th>
                    )}
                    <th className="text-right font-medium px-3 py-3 cursor-pointer" onClick={() => toggleSort("calls")}>
                      {t("colCalls")}
                    </th>
                    <th className="text-right font-medium px-3 py-3 cursor-pointer" onClick={() => toggleSort("tokens")}>
                      {t("colTotalTokens")}
                    </th>
                    <th className="text-right font-medium px-3 py-3 cursor-pointer" onClick={() => toggleSort("credits")}>
                      {t("qoderColCredits")}
                    </th>
                    <th className="text-right font-medium px-3 py-3">{t("legendNewInput")}</th>
                    <th className="text-right font-medium px-3 py-3">{t("legendCacheRead")}</th>
                    <th className="text-right font-medium px-3 py-3">{t("legendOutput")}</th>
                    <th className="text-right font-medium px-3 py-3 cursor-pointer" onClick={() => toggleSort("cache")}>
                      {t("colCacheHitRate")}
                    </th>
                    {showEstimatedCost && (
                      <th className="text-right font-medium px-4 py-3 cursor-pointer" onClick={() => toggleSort("cost")}>
                        {t("colEstCost")}
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {items.map((item) => (
                    <tr key={item.key} className="hover:bg-[var(--surface-muted)]/40 transition">
                      <td className="px-4 py-3 max-w-72">
                        <div className="font-medium truncate font-mono" title={item.subtitle}>
                          {item.label}
                        </div>
                        {item.subtitle !== item.label && (
                          <div className="text-[11px] text-[var(--fg-muted)] truncate" title={item.subtitle}>
                            {item.subtitle}
                          </div>
                        )}
                      </td>
                      {mode === "models" && (
                        <td className="px-3 py-3">
                          <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] bg-[var(--surface-muted)] text-[var(--fg-muted)] whitespace-nowrap">
                            {modeBadgeLabel(item.planMode)}
                          </span>
                        </td>
                      )}
                      <td className="text-right px-3 py-3 tabular-nums font-medium">{item.metrics.calls}</td>
                      <td
                        className="text-right px-3 py-3 tabular-nums font-semibold"
                        title={
                          item.hasEstimated
                            ? t("qoderEstBreakdownTip", {
                                real: formatExact(item.realTokens),
                                est: formatExact(item.estimatedTokens),
                              })
                            : formatExact(item.metrics.totalTokens)
                        }
                      >
                        <span>{formatTokens(item.metrics.totalTokens)}</span>
                        {item.hasEstimated && (
                          <span className="ml-1 px-1 py-0.5 rounded text-[10px] font-normal bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300">
                            {t("qoderEstBadge")}
                          </span>
                        )}
                      </td>
                      <td className="text-right px-3 py-3 tabular-nums text-amber-600 dark:text-amber-400">
                        {formatCredits(item.credits)}
                      </td>
                      <td className="text-right px-3 py-3 tabular-nums text-sky-600 dark:text-sky-400">
                        {formatTokens(item.metrics.inputTokens)}
                      </td>
                      <td className="text-right px-3 py-3 tabular-nums text-emerald-600 dark:text-emerald-400">
                        {item.hasTokenUsage ? formatTokens(item.metrics.cacheReadTokens) : "--"}
                      </td>
                      <td className="text-right px-3 py-3 tabular-nums text-violet-600 dark:text-violet-400">
                        {formatTokens(item.metrics.outputTokens)}
                      </td>
                      <td className="text-right px-3 py-3 tabular-nums">
                        {item.hasTokenUsage ? formatPercent(item.metrics.cacheHitRate) : "--"}
                      </td>
                      {showEstimatedCost && (
                        <td className="text-right px-4 py-3 tabular-nums">
                          {item.pricingMatched ? formatUsd(item.metrics.estimatedCostUsd) : "--"}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
