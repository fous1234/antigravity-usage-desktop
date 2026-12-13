import { useMemo, useState } from "react";
import { AlertCircle, ArrowDown, ArrowUp, ArrowUpDown, Cpu, PieChart as PieIcon } from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import {
  formatExact,
  formatPercent,
  formatTokens,
  formatUsd,
  ModelUsage,
} from "../types";
import { useI18n } from "../i18n";

type ModelSortKey =
  | "model"
  | "calls"
  | "totalTokens"
  | "cacheHitRate"
  | "cost";

type VizMode = "donut" | "ranking";

// 极克制的黑白灰 + 低饱和语义色板
const MODEL_PALETTE = [
  "#18181b",
  "#0284c7",
  "#0d9488",
  "#6366f1",
  "#d97706",
  "#71717a",
  "#a1a1aa",
];

interface Props {
  models: ModelUsage[];
  showEstimatedCost: boolean;
  onGoSettings: () => void;
}

export function ModelsTab({ models, showEstimatedCost, onGoSettings }: Props) {
  const { t } = useI18n();
  const [sortKey, setSortKey] = useState<ModelSortKey>("totalTokens");
  const [sortAsc, setSortAsc] = useState(false);
  const [vizMode, setVizMode] = useState<VizMode>("donut");

  const handleSort = (key: ModelSortKey) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(key === "model");
    }
  };

  const sortedModels = useMemo(() => {
    const list = [...models];
    list.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "model":
          cmp = a.model.localeCompare(b.model);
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
  }, [models, sortKey, sortAsc]);

  const topModels = useMemo(() => {
    return [...models]
      .sort((a, b) => b.metrics.totalTokens - a.metrics.totalTokens)
      .slice(0, 7);
  }, [models]);

  if (models.length === 0) {
    return (
      <div className="bento-card p-12 text-center text-sm text-[var(--fg-muted)]">
        {t("modelsEmpty")}
      </div>
    );
  }

  const grandTotal = models.reduce((acc, m) => acc + m.metrics.totalTokens, 0);
  const hasUnmatched = models.some((m) => !m.pricingMatched);

  const donutData = topModels.map((m, idx) => ({
    name: m.model,
    value: m.metrics.totalTokens,
    ratio: grandTotal > 0 ? m.metrics.totalTokens / grandTotal : 0,
    color: MODEL_PALETTE[idx % MODEL_PALETTE.length],
  }));

  return (
    <div className="space-y-5">
      {showEstimatedCost && hasUnmatched && (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 px-4 py-3 flex items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{t("modelsUnmatchedTip")}</span>
          </div>
          <button
            onClick={onGoSettings}
            className="px-3 py-1 rounded-full bg-amber-600 text-white hover:bg-amber-700 transition cursor-pointer shrink-0 font-medium"
          >
            {t("modelsGoSettings")}
          </button>
        </div>
      )}

      {/* 模型占比可视化 Bento 卡片（厚环 Donut / 排行条切换） */}
      <div className="bento-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-full bg-zinc-900/8 dark:bg-zinc-100/10 flex items-center justify-center">
              <PieIcon className="w-3.5 h-3.5" />
            </span>
            <div>
              <h3 className="text-sm font-semibold">{t("modelsVizTitle")}</h3>
              <p className="text-[11px] text-[var(--fg-muted)] tabular-nums">
                {formatTokens(grandTotal)} Tokens · {models.length}
              </p>
            </div>
          </div>

          <div className="inline-flex rounded-full border border-[var(--border)] p-0.5 bg-[var(--surface-muted)]">
            <button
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
          <div className="grid grid-cols-1 md:grid-cols-[16rem_minmax(0,1fr)] items-center gap-6">
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={donutData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={56}
                    outerRadius={84}
                    paddingAngle={2}
                    cornerRadius={4}
                  >
                    {donutData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} stroke="none" />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => {
                      const num = Number(value ?? 0);
                      const pct =
                        grandTotal > 0 ? formatPercent(num / grandTotal) : "0%";
                      return [
                        `${formatExact(num)} (${pct})`,
                        String(name ?? ""),
                      ];
                    }}
                    contentStyle={{
                      borderRadius: 12,
                      border: "1px solid #27272a",
                      backgroundColor: "#111114",
                      color: "#fafafa",
                      fontSize: 12,
                      padding: "8px 12px",
                      boxShadow: "0 8px 24px rgba(0,0,0,0.35)",
                    }}
                    itemStyle={{ color: "#fafafa", fontWeight: 500 }}
                    labelStyle={{ color: "#a1a1aa", marginBottom: 4 }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="space-y-2.5">
              {donutData.map((item) => (
                <div
                  key={item.name}
                  className="flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="font-mono truncate">{item.name}</span>
                  </div>
                  <div className="flex items-center gap-3 tabular-nums shrink-0">
                    <span className="font-semibold">
                      {formatTokens(item.value)}
                    </span>
                    <span className="w-12 text-right text-[var(--fg-muted)]">
                      {formatPercent(item.ratio)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {donutData.map((item) => (
              <div key={item.name} className="space-y-1">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="font-mono truncate">{item.name}</span>
                  <span className="tabular-nums text-[var(--fg-muted)] shrink-0">
                    <strong className="text-[var(--fg)] font-semibold">
                      {formatTokens(item.value)}
                    </strong>{" "}
                    ({formatPercent(item.ratio)})
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.max(item.ratio * 100, 1.5)}%`,
                      backgroundColor: item.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 模型明细表格 */}
      <div className="bento-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border)]">
          <h3 className="text-sm font-semibold">
            {t("modelsTitle", { count: models.length })}
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-[var(--fg-muted)] bg-[var(--surface-muted)]/70 border-b border-[var(--border)]">
              <tr>
                <ModelSortableTh
                  label={t("colModelId")}
                  active={sortKey === "model"}
                  asc={sortAsc}
                  align="left"
                  onClick={() => handleSort("model")}
                />
                <ModelSortableTh
                  label={t("colCalls")}
                  active={sortKey === "calls"}
                  asc={sortAsc}
                  onClick={() => handleSort("calls")}
                />
                <ModelSortableTh
                  label={t("colTotalTokens")}
                  active={sortKey === "totalTokens"}
                  asc={sortAsc}
                  onClick={() => handleSort("totalTokens")}
                />
                <th className="py-3 px-3 font-medium text-right">{t("colShare")}</th>
                <th className="py-3 px-3 font-medium text-right">{t("colNewInput")}</th>
                <th className="py-3 px-3 font-medium text-right">{t("colCacheRead")}</th>
                <th className="py-3 px-3 font-medium text-right">{t("colOutput")}</th>
                <ModelSortableTh
                  label={t("colCacheHitRate")}
                  active={sortKey === "cacheHitRate"}
                  asc={sortAsc}
                  onClick={() => handleSort("cacheHitRate")}
                />
                {showEstimatedCost && (
                  <ModelSortableTh
                    label={t("colEstCost")}
                    active={sortKey === "cost"}
                    asc={sortAsc}
                    onClick={() => handleSort("cost")}
                  />
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {sortedModels.map((m) => {
                const ratio = grandTotal > 0 ? m.metrics.totalTokens / grandTotal : 0;
                return (
                  <tr
                    key={m.model}
                    className="hover:bg-[var(--surface-muted)]/60 transition"
                  >
                    <td className="py-3.5 px-4">
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-medium px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] select-text">
                        <Cpu className="w-3.5 h-3.5 text-[var(--fg-muted)] shrink-0" />
                        <span>{m.model}</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-right tabular-nums text-[var(--fg-muted)]">
                      {formatExact(m.metrics.calls)}
                    </td>
                    <td
                      className="py-3.5 px-3 text-right tabular-nums font-semibold"
                      title={formatExact(m.metrics.totalTokens)}
                    >
                      {formatTokens(m.metrics.totalTokens)}
                    </td>
                    <td className="py-3.5 px-3 text-right tabular-nums text-[var(--fg-muted)]">
                      {formatPercent(ratio)}
                    </td>
                    <td className="py-3.5 px-3 text-right tabular-nums text-sky-600 dark:text-sky-400">
                      {formatTokens(m.metrics.inputTokens)}
                    </td>
                    <td className="py-3.5 px-3 text-right tabular-nums text-[var(--fg-muted)]">
                      {formatTokens(m.metrics.cacheReadTokens)}
                    </td>
                    <td className="py-3.5 px-3 text-right tabular-nums text-teal-600 dark:text-teal-400">
                      {formatTokens(m.metrics.outputTokens)}
                    </td>
                    <td className="py-3.5 px-3 text-right tabular-nums font-medium">
                      {formatPercent(m.metrics.cacheHitRate)}
                    </td>
                    {showEstimatedCost && (
                      <td className="py-3.5 px-4 text-right tabular-nums">
                        {m.pricingMatched ? (
                          <span className="inline-block px-2 py-0.5 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] text-xs font-medium">
                            {formatUsd(m.metrics.estimatedCostUsd)}
                          </span>
                        ) : (
                          <span className="text-xs text-[var(--fg-muted)]">
                            {t("pricingNotConfigured")}
                          </span>
                        )}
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

function ModelSortableTh({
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
