import { useMemo, useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Cpu,
  FolderGit2,
  PieChart as PieIcon,
  Settings,
} from "lucide-react";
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

// 对齐 Antigravity v0.6 极克制黑白灰 + 低饱和语义色板
const PIE_COLORS = [
  "#18181b",
  "#0284c7",
  "#0d9488",
  "#6366f1",
  "#d97706",
  "#71717a",
  "#a1a1aa",
];

type SortField = "calls" | "tokens" | "credits" | "cache" | "cost";
type VizMode = "donut" | "ranking";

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
  const [vizMode, setVizMode] = useState<VizMode>("donut");
  const [sortField, setSortField] = useState<SortField>("tokens");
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

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDesc((v) => !v);
    } else {
      setSortField(field);
      setSortDesc(true);
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3 h-3 opacity-40" />;
    }
    return sortDesc ? (
      <ArrowDown className="w-3 h-3" />
    ) : (
      <ArrowUp className="w-3 h-3" />
    );
  };

  // 可视化按总 Token（真实 + 本地估算）展示 Top 7
  const pieData = [...items]
    .sort((a, b) => b.metrics.totalTokens - a.metrics.totalTokens)
    .slice(0, 7)
    .map((item, idx) => ({
      key: item.key,
      name: item.label,
      planMode: item.planMode,
      value: item.metrics.totalTokens,
      shareRatio: item.shareRatio,
      hasEstimated: item.hasEstimated,
      color: PIE_COLORS[idx % PIE_COLORS.length],
    }));

  const maxVizTokens = Math.max(1, ...pieData.map((d) => d.value));

  return (
    <div className="space-y-5">
      {/* 顶部维度切换 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full border border-[var(--border)] p-0.5 bg-[var(--surface-muted)]">
          <button
            type="button"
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
            type="button"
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
          {formatTokens(data.totals.totalTokens)} Tokens · {formatExact(data.totals.calls)} calls
        </div>
      </div>

      {items.length === 0 ? (
        <div className="bento-card p-12 text-center text-sm text-[var(--fg-muted)]">
          {t("qoderEmptyRange")}
        </div>
      ) : (
        <>
          {/* 占比可视化 Bento 卡片（厚环 Donut / 排行条双形态切换，1:1 对齐 ModelsTab） */}
          <div className="bento-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-full bg-zinc-900/8 dark:bg-zinc-100/10 flex items-center justify-center">
                  <PieIcon className="w-3.5 h-3.5" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold">
                    {mode === "projects" ? t("qoderTopProjects") : t("modelsVizTitle")}
                  </h3>
                  <p className="text-[11px] text-[var(--fg-muted)] tabular-nums">
                    {formatTokens(data.totals.totalTokens)} Tokens · {items.length}
                  </p>
                </div>
              </div>

              <div className="inline-flex rounded-full border border-[var(--border)] p-0.5 bg-[var(--surface-muted)]">
                <button
                  type="button"
                  onClick={() => setVizMode("donut")}
                  className={`px-3 py-1 text-xs rounded-full transition cursor-pointer ${
                    vizMode === "donut"
                      ? "bg-[var(--surface)] text-[var(--fg)] font-medium shadow-xs"
                      : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
                  }`}
                >
                  {t("modelsVizDonut")}
                </button>
                <button
                  type="button"
                  onClick={() => setVizMode("ranking")}
                  className={`px-3 py-1 text-xs rounded-full transition cursor-pointer ${
                    vizMode === "ranking"
                      ? "bg-[var(--surface)] text-[var(--fg)] font-medium shadow-xs"
                      : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
                  }`}
                >
                  {t("modelsVizRanking")}
                </button>
              </div>
            </div>

            {vizMode === "donut" ? (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
                <div className="md:col-span-5 h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={pieData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={58}
                        outerRadius={88}
                        paddingAngle={2}
                        stroke="none"
                      >
                        {pieData.map((entry) => (
                          <Cell key={entry.key} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          borderRadius: 12,
                          border: "1px solid #27272a",
                          backgroundColor: "#111114",
                          color: "#fafafa",
                          fontSize: 12,
                        }}
                        itemStyle={{ color: "#fafafa" }}
                        labelStyle={{ color: "#a1a1aa", marginBottom: 4 }}
                        formatter={(
                          value: unknown,
                          _name: unknown,
                          entry: { payload?: { shareRatio?: number } },
                        ) => {
                          const pct = ((entry?.payload?.shareRatio ?? 0) * 100).toFixed(1);
                          return [`${formatExact(Number(value ?? 0))} (${pct}%)`, ""];
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                <div className="md:col-span-7 space-y-2.5">
                  {pieData.map((entry) => (
                    <div
                      key={entry.key}
                      className="flex items-center justify-between text-xs gap-3"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: entry.color }}
                        />
                        <span className="truncate font-mono">{entry.name}</span>
                        {mode === "models" && (
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-[var(--surface-muted)] text-[var(--fg-muted)] shrink-0">
                            {modeBadgeLabel(entry.planMode)}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 tabular-nums shrink-0">
                        <span className="font-semibold">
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
            ) : (
              <div className="space-y-3 pt-1">
                {pieData.map((entry) => (
                  <div key={entry.key} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: entry.color }}
                        />
                        <span className="font-mono font-medium truncate">{entry.name}</span>
                        {entry.hasEstimated && (
                          <span className="px-1 py-0.5 rounded text-[10px] bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 shrink-0">
                            {t("qoderEstBadge")}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 tabular-nums shrink-0">
                        <span className="font-semibold">{formatTokens(entry.value)}</span>
                        <span className="text-[var(--fg-muted)] w-12 text-right">
                          {(entry.shareRatio * 100).toFixed(1)}%
                        </span>
                      </div>
                    </div>
                    <div className="h-2 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.max(2, Math.round((entry.value / maxVizTokens) * 100))}%`,
                          backgroundColor: entry.color,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 完整明细表（.bento-card + 排序指示器） */}
          <div className="bento-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {mode === "projects" ? t("qoderTabProjects") : t("qoderTabModels")} ({items.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--fg-muted)] bg-[var(--surface-muted)]/40">
                    <th className="text-left font-medium px-5 py-3">
                      {mode === "projects" ? t("qoderTabProjects") : t("qoderTabModels")}
                    </th>
                    {mode === "models" && (
                      <th className="text-left font-medium px-3 py-3">{t("qoderModeCol")}</th>
                    )}
                    <th className="text-right font-medium px-3 py-3">
                      <button
                        type="button"
                        onClick={() => toggleSort("calls")}
                        className="inline-flex items-center gap-1 hover:text-[var(--fg)] cursor-pointer"
                      >
                        {t("colCalls")}
                        {renderSortIcon("calls")}
                      </button>
                    </th>
                    <th className="text-right font-medium px-3 py-3">
                      <button
                        type="button"
                        onClick={() => toggleSort("tokens")}
                        className="inline-flex items-center gap-1 hover:text-[var(--fg)] cursor-pointer"
                      >
                        {t("colTotalTokens")}
                        {renderSortIcon("tokens")}
                      </button>
                    </th>
                    <th className="text-right font-medium px-3 py-3">
                      <button
                        type="button"
                        onClick={() => toggleSort("credits")}
                        className="inline-flex items-center gap-1 hover:text-[var(--fg)] cursor-pointer"
                      >
                        {t("qoderColCredits")}
                        {renderSortIcon("credits")}
                      </button>
                    </th>
                    <th className="text-right font-medium px-3 py-3">{t("legendNewInput")}</th>
                    <th className="text-right font-medium px-3 py-3">{t("legendCacheRead")}</th>
                    <th className="text-right font-medium px-3 py-3">{t("legendOutput")}</th>
                    <th className="text-right font-medium px-3 py-3">
                      <button
                        type="button"
                        onClick={() => toggleSort("cache")}
                        className="inline-flex items-center gap-1 hover:text-[var(--fg)] cursor-pointer"
                      >
                        {t("colCacheHitRate")}
                        {renderSortIcon("cache")}
                      </button>
                    </th>
                    {showEstimatedCost && (
                      <th className="text-right font-medium px-5 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSort("cost")}
                          className="inline-flex items-center gap-1 hover:text-[var(--fg)] cursor-pointer"
                        >
                          {t("colEstCost")}
                          {renderSortIcon("cost")}
                        </button>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {items.map((item) => (
                    <tr key={item.key} className="hover:bg-[var(--surface-muted)]/35 transition">
                      <td className="px-5 py-3.5 max-w-72">
                        <div className="font-medium truncate font-mono" title={item.subtitle}>
                          {item.label}
                        </div>
                        {item.subtitle !== item.label && (
                          <div className="text-[11px] text-[var(--fg-muted)] truncate mt-0.5" title={item.subtitle}>
                            {item.subtitle}
                          </div>
                        )}
                      </td>
                      {mode === "models" && (
                        <td className="px-3 py-3.5">
                          <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] bg-[var(--surface-muted)] text-[var(--fg-muted)] whitespace-nowrap">
                            {modeBadgeLabel(item.planMode)}
                          </span>
                        </td>
                      )}
                      <td className="text-right px-3 py-3.5 tabular-nums font-medium">
                        {formatExact(item.metrics.calls)}
                      </td>
                      <td
                        className="text-right px-3 py-3.5 tabular-nums font-semibold"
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
                      <td className="text-right px-3 py-3.5 tabular-nums text-amber-600 dark:text-amber-400">
                        {formatCredits(item.credits)}
                      </td>
                      <td className="text-right px-3 py-3.5 tabular-nums text-sky-600 dark:text-sky-400">
                        {formatTokens(item.metrics.inputTokens)}
                      </td>
                      <td className="text-right px-3 py-3.5 tabular-nums text-zinc-700 dark:text-zinc-300">
                        {item.hasTokenUsage ? formatTokens(item.metrics.cacheReadTokens) : "--"}
                      </td>
                      <td className="text-right px-3 py-3.5 tabular-nums text-teal-600 dark:text-teal-400">
                        {formatTokens(item.metrics.outputTokens)}
                      </td>
                      <td className="text-right px-3 py-3.5 tabular-nums">
                        {item.hasTokenUsage ? formatPercent(item.metrics.cacheHitRate) : "--"}
                      </td>
                      {showEstimatedCost && (
                        <td className="text-right px-5 py-3.5 tabular-nums font-medium">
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
