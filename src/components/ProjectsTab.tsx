import { FolderGit2 } from "lucide-react";
import {
  formatExact,
  formatPercent,
  formatTokens,
  formatUsd,
  ProjectUsage,
} from "../types";
import { useI18n } from "../i18n";

interface Props {
  projects: ProjectUsage[];
  showEstimatedCost: boolean;
}

export function ProjectsTab({ projects, showEstimatedCost }: Props) {
  const { t } = useI18n();

  if (projects.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-slate-500">
        {t("projectsEmpty")}
      </div>
    );
  }

  const grandTotal = projects.reduce((acc, p) => acc + p.metrics.totalTokens, 0);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            {t("projectsTitle", { count: projects.length })}
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {t("projectsHint")}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 px-4 font-medium">{t("colProject")}</th>
                <th className="py-3 px-3 font-medium text-right">{t("colRootSessions")}</th>
                <th className="py-3 px-3 font-medium text-right">{t("colCalls")}</th>
                <th className="py-3 px-3 font-medium text-right">{t("colTotalTokens")}</th>
                <th className="py-3 px-3 font-medium text-right">{t("colShare")}</th>
                <th className="py-3 px-3 font-medium text-right">{t("colNewInput")}</th>
                <th className="py-3 px-3 font-medium text-right">{t("colCacheRead")}</th>
                <th className="py-3 px-3 font-medium text-right">{t("colOutput")}</th>
                <th className="py-3 px-3 font-medium text-right">{t("colCacheHitRate")}</th>
                {showEstimatedCost && (
                  <th className="py-3 px-4 font-medium text-right">{t("colEstCost")}</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {projects.map((p) => {
                const ratio = grandTotal > 0 ? p.metrics.totalTokens / grandTotal : 0;
                return (
                  <tr
                    key={`${p.projectPath}-${p.projectName}`}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition"
                  >
                    <td className="py-3 px-4 max-w-xs">
                      <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
                        <FolderGit2 className="w-4 h-4 text-indigo-500 shrink-0" />
                        <span className="truncate">{p.projectName}</span>
                      </div>
                      {p.projectPath && (
                        <div
                          className="text-xs text-slate-400 truncate mt-0.5 select-text"
                          title={p.projectPath}
                        >
                          {p.projectPath}
                        </div>
                      )}
                      <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-indigo-500 rounded-full"
                          style={{ width: `${Math.max(ratio * 100, 1)}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                      {p.sessionCount}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                      {formatExact(p.metrics.calls)}
                    </td>
                    <td
                      className="py-3 px-3 text-right tabular-nums font-semibold text-slate-900 dark:text-white"
                      title={formatExact(p.metrics.totalTokens)}
                    >
                      {formatTokens(p.metrics.totalTokens)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-500">
                      {formatPercent(ratio)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-sky-600 dark:text-sky-400">
                      {formatTokens(p.metrics.inputTokens)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-indigo-600 dark:text-indigo-400">
                      {formatTokens(p.metrics.cacheReadTokens)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatTokens(p.metrics.outputTokens)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums">
                      {formatPercent(p.metrics.cacheHitRate)}
                    </td>
                    {showEstimatedCost && (
                      <td className="py-3 px-4 text-right tabular-nums font-medium text-amber-600 dark:text-amber-400">
                        {formatUsd(p.metrics.estimatedCostUsd)}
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
