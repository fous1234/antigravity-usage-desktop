import { useEffect, useState } from "react";
import {
  FolderOpen,
  Lock,
  Wrench,
  X,
} from "lucide-react";
import {
  api,
  formatExact,
  formatPercent,
  formatTokens,
  formatUsd,
  SessionDetailResponse,
} from "../types";
import { useI18n } from "../i18n";

interface Props {
  conversationId: string | null;
  startDate: string | null;
  endDate: string | null;
  showEstimatedCost: boolean;
  onClose: () => void;
}

/** 会话逐轮调用时间线侧边抽屉（仅展示结构化指标与工具名称，严守隐私边界） */
export function SessionDetailDrawer({
  conversationId,
  startDate,
  endDate,
  showEstimatedCost,
  onClose,
}: Props) {
  const { t } = useI18n();
  const [detail, setDetail] = useState<SessionDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revealErr, setRevealErr] = useState<string | null>(null);

  useEffect(() => {
    if (!conversationId) {
      setDetail(null);
      setError(null);
      setRevealErr(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setRevealErr(null);

    api
      .getSessionDetail(conversationId, startDate, endDate)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch((e) => {
        if (!cancelled) setError(t("drawerFailed", { err: String(e) }));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [conversationId, startDate, endDate, t]);

  if (!conversationId) return null;

  const handleReveal = async () => {
    setRevealErr(null);
    try {
      await api.revealSessionLog(conversationId);
    } catch (e) {
      setRevealErr(t("drawerRevealFailed", { err: String(e) }));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 抽屉顶部栏 */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
              {t("drawerTitle")}
            </div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white truncate mt-0.5">
              {detail?.title ?? conversationId}
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1">
              {detail?.projectName && <span>{detail.projectName}</span>}
              <span className="font-mono text-[11px] bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                {conversationId.slice(0, 12)}
              </span>
              {detail?.agentName && (
                <span className="text-indigo-600 dark:text-indigo-400">
                  {detail.agentName}
                </span>
              )}
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label={t("close")}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 抽屉主体 */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* 隐私边界提示 + 定位原始日志按钮 */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
              <Lock className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span>{t("drawerPrivacyHint")}</span>
            </div>
            <button
              onClick={handleReveal}
              disabled={!detail?.logExists}
              title={detail?.logExists ? detail.logPath : t("drawerLogMissing")}
              className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              {t("drawerRevealLog")}
            </button>
          </div>

          {detail && !detail.logExists && (
            <div className="text-xs text-amber-600 dark:text-amber-400">
              {t("drawerLogMissing")}
            </div>
          )}

          {revealErr && (
            <div className="text-xs text-rose-600 dark:text-rose-400">
              {revealErr}
            </div>
          )}

          {loading && (
            <div className="py-12 text-center text-sm text-slate-500">
              {t("drawerLoading")}
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {!loading && detail && (
            <>
              {/* 汇总 KPI 条 */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <MiniMetric
                  label={t("colTotalTokens")}
                  value={formatTokens(detail.summary.totalTokens)}
                  title={formatExact(detail.summary.totalTokens)}
                />
                <MiniMetric
                  label={t("colCacheHitRate")}
                  value={formatPercent(detail.summary.cacheHitRate)}
                />
                <MiniMetric
                  label={t("colOutput")}
                  value={formatTokens(detail.summary.outputTokens)}
                  title={formatExact(detail.summary.outputTokens)}
                />
                {showEstimatedCost ? (
                  <MiniMetric
                    label={t("colEstCost")}
                    value={formatUsd(detail.summary.estimatedCostUsd)}
                  />
                ) : (
                  <MiniMetric
                    label={t("colCalls")}
                    value={formatExact(detail.summary.calls)}
                  />
                )}
              </div>

              {/* 逐轮调用时间线 */}
              <div>
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2.5">
                  {t("drawerTurnsTitle", { count: detail.turns.length })}
                </h4>

                {detail.turns.length === 0 ? (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-500">
                    {t("drawerTurnsEmpty")}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {detail.turns.map((turn, idx) => (
                      <div
                        key={turn.seq}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-3 text-xs space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              {t("drawerTurnSeq", { n: idx + 1 })}
                            </span>
                            <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                              {turn.model}
                            </span>
                            {turn.status && (
                              <span className="text-[11px] text-slate-400">
                                {turn.status}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-400 tabular-nums">
                            {turn.createdAt}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums text-slate-600 dark:text-slate-300">
                          <span title={formatExact(turn.totalTokens)}>
                            <strong className="text-slate-900 dark:text-white">
                              {formatTokens(turn.totalTokens)}
                            </strong>{" "}
                            Tokens
                          </span>
                          <span>
                            {t("colNewInput")}: {formatTokens(turn.inputTokens)}
                          </span>
                          <span className="text-indigo-600 dark:text-indigo-400">
                            {t("colCacheRead")}:{" "}
                            {formatTokens(turn.cacheReadTokens)}
                          </span>
                          <span className="text-emerald-600 dark:text-emerald-400">
                            {t("colOutput")}: {formatTokens(turn.outputTokens)}
                          </span>
                          {showEstimatedCost && (
                            <span className="text-amber-600 dark:text-amber-400">
                              {formatUsd(turn.estimatedCostUsd)}
                            </span>
                          )}
                        </div>

                        {(turn.toolNames.length > 0 ||
                          turn.toolCallsCount > 0) && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200/60 dark:border-slate-800/80">
                            <Wrench className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="text-[11px] text-slate-400">
                              {t("drawerTurnTools")} ({turn.toolCallsCount}):
                            </span>
                            {turn.toolNames.length > 0 ? (
                              turn.toolNames.map((name, i) => (
                                <span
                                  key={`${name}-${i}`}
                                  className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-[11px] font-mono text-slate-700 dark:text-slate-300"
                                >
                                  {name}
                                </span>
                              ))
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                {turn.toolCallsCount}x
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function MiniMetric({
  label,
  value,
  title,
}: {
  label: string;
  value: string;
  title?: string;
}) {
  return (
    <div
      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 px-3 py-2"
      title={title}
    >
      <div className="text-[11px] text-slate-500 dark:text-slate-400">
        {label}
      </div>
      <div className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums mt-0.5">
        {value}
      </div>
    </div>
  );
}
