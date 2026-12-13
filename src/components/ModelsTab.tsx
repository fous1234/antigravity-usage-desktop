import { useMemo, useState } from "react";
import { AlertCircle, ArrowDown, ArrowUp, ArrowUpDown, Cpu } from "lucide-react";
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

interface Props {
  models: ModelUsage[];
  showEstimatedCost: boolean;
  onGoSettings: () => void;
}

export function ModelsTab({ models, showEstimatedCost, onGoSettings }: Props) {
  const { t } = useI18n();
  const [sortKey, setSortKey] = useState<ModelSortKey>("totalTokens");
  const [sortAsc, setSortAsc] = useState(false);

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

  if (models.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-slate-500">
        {t("modelsEmpty")}
      </div>
    );
  }

  const grandTotal = models.reduce((acc, m) => acc + m.metrics.totalTokens, 0);
  const hasUnmatched = models.some((m) => !m.pricingMatched);

  return (
    <div className="space-y-4">
      {showEstimatedCost && hasUnmatched && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 px-4 py-3 flex items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{t("modelsUnmatchedTip")}</span>
          </div>
          <button
            onClick={onGoSettings}
            className="px-2.5 py-1 rounded-md bg-amber-600 text-white hover:bg-amber-700 transition cursor-pointer shrink-0"
          >
            {t("modelsGoSettings")}
          </button>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            {t("modelsTitle", { count: models.length })}
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800">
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
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {sortedModels.map((m) => {
                const ratio = grandTotal > 0 ? m.metrics.totalTokens / grandTotal : 0;
                return (
                  <tr
                    key={m.model}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition"
                  >
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2 font-mono text-xs font-medium text-slate-900 dark:text-slate-100 select-text">
                        <Cpu className="w-4 h-4 text-sky-500 shrink-0" />
                        <span>{m.model}</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-48 max-w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-sky-500 rounded-full"
                          style={{ width: `${Math.max(ratio * 100, 1)}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                      {formatExact(m.metrics.calls)}
                    </td>
                    <td
                      className="py-3 px-3 text-right tabular-nums font-semibold text-slate-900 dark:text-white"
                      title={formatExact(m.metrics.totalTokens)}
                    >
                      {formatTokens(m.metrics.totalTokens)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-500">
                      {formatPercent(ratio)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-sky-600 dark:text-sky-400">
                      {formatTokens(m.metrics.inputTokens)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-indigo-600 dark:text-indigo-400">
                      {formatTokens(m.metrics.cacheReadTokens)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatTokens(m.metrics.outputTokens)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums">
                      {formatPercent(m.metrics.cacheHitRate)}
                    </td>
                    {showEstimatedCost && (
                      <td className="py-3 px-4 text-right tabular-nums font-medium text-amber-600 dark:text-amber-400">
                        {m.pricingMatched ? (
                          formatUsd(m.metrics.estimatedCostUsd)
                        ) : (
                          <span className="text-xs text-slate-400">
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
