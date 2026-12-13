import { useState } from "react";
import {
  Bot,
  ChevronDown,
  ChevronRight,
  MessageSquare,
  Search,
} from "lucide-react";
import {
  formatExact,
  formatPercent,
  formatTokens,
  formatUsd,
  SessionRow,
} from "../types";

interface Props {
  sessions: SessionRow[];
  search: string;
  onSearchChange: (s: string) => void;
  sortBy: "time" | "tokens";
  onSortByChange: (s: "time" | "tokens") => void;
  showEstimatedCost: boolean;
}

export function SessionsTab({
  sessions,
  search,
  onSearchChange,
  sortBy,
  onSortByChange,
  showEstimatedCost,
}: Props) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const toggle = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-4">
      {/* 搜索与排序工具栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-60 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="搜索会话标题、项目名、模型或 UUID..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          />
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-900">
          <button
            onClick={() => onSortByChange("time")}
            className={`px-3 py-1.5 text-xs rounded-md transition cursor-pointer ${
              sortBy === "time"
                ? "bg-indigo-600 text-white font-medium"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            按最近活跃
          </button>
          <button
            onClick={() => onSortByChange("tokens")}
            className={`px-3 py-1.5 text-xs rounded-md transition cursor-pointer ${
              sortBy === "tokens"
                ? "bg-indigo-600 text-white font-medium"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            按总 Token 降序
          </button>
        </div>
      </div>

      {/* 会话列表 */}
      {sessions.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-slate-500">
          未找到匹配的会话记录。
        </div>
      ) : (
        <div className="space-y-2.5">
          {sessions.map((s) => {
            const hasChildren = s.children.length > 0;
            const isOpen = !!expanded[s.conversationId];

            return (
              <div
                key={s.conversationId}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
              >
                <div
                  onClick={() => hasChildren && toggle(s.conversationId)}
                  className={`px-4 py-3.5 flex flex-wrap items-center justify-between gap-4 ${
                    hasChildren
                      ? "cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition"
                      : ""
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <div className="mt-0.5 text-slate-400 w-4 shrink-0">
                      {hasChildren ? (
                        isOpen ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )
                      ) : (
                        <MessageSquare className="w-3.5 h-3.5 opacity-50" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="font-medium text-sm text-slate-900 dark:text-slate-100 truncate max-w-xl select-text"
                          title={s.title}
                        >
                          {s.title}
                        </span>
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {s.projectName}
                        </span>
                        {s.subagentCount > 0 && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300">
                            子智能体 ×{s.subagentCount}
                          </span>
                        )}
                        {s.sideQuestionCount > 0 && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-300">
                            侧边追问 ×{s.sideQuestionCount}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                        <span>{s.lastActiveAt || "-"}</span>
                        <span>·</span>
                        <span>{s.models.join(", ")}</span>
                      </div>
                    </div>
                  </div>

                  {/* 右侧合并统计 */}
                  <div className="flex items-center gap-5 text-right shrink-0">
                    <div>
                      <div
                        className="text-sm font-semibold tabular-nums text-slate-900 dark:text-white"
                        title={`合并总 Token: ${formatExact(s.totalMetrics.totalTokens)}`}
                      >
                        {formatTokens(s.totalMetrics.totalTokens)}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        {formatExact(s.totalMetrics.calls)} 次调用 · 命中{" "}
                        {formatPercent(s.totalMetrics.cacheHitRate)}
                      </div>
                    </div>
                    {showEstimatedCost && (
                      <div className="w-16 text-xs font-medium tabular-nums text-amber-600 dark:text-amber-400">
                        {formatUsd(s.totalMetrics.estimatedCostUsd)}
                      </div>
                    )}
                  </div>
                </div>

                {/* 展开后的主会话自身 + 子智能体/追问拆解 */}
                {hasChildren && isOpen && (
                  <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 px-5 py-3 space-y-2">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                      主会话与子任务明细拆解（共 {1 + s.children.length} 个执行上下文）
                    </div>

                    {/* 主会话自身行 */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs py-1.5 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <MessageSquare className="w-3.5 h-3.5 text-sky-500" />
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          主会话自身
                        </span>
                        <span className="text-slate-400 font-mono">
                          {s.conversationId.slice(0, 8)}
                        </span>
                      </div>
                      <div className="flex items-center gap-4 tabular-nums text-slate-600 dark:text-slate-300">
                        <span>{s.ownMetrics.calls} 次</span>
                        <span>总 {formatTokens(s.ownMetrics.totalTokens)}</span>
                        <span className="text-indigo-600 dark:text-indigo-400">
                          缓存 {formatPercent(s.ownMetrics.cacheHitRate)}
                        </span>
                        {showEstimatedCost && (
                          <span className="text-amber-600 dark:text-amber-400 w-14 text-right">
                            {formatUsd(s.ownMetrics.estimatedCostUsd)}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* 子智能体与侧边追问行 */}
                    {s.children.map((c) => (
                      <div
                        key={c.conversationId}
                        className="flex flex-wrap items-center justify-between gap-2 text-xs py-1.5 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Bot
                            className={`w-3.5 h-3.5 shrink-0 ${
                              c.isSideQuestion
                                ? "text-purple-500"
                                : "text-indigo-500"
                            }`}
                          />
                          <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                            {c.agentName}
                          </span>
                          <span className="text-slate-400 font-mono">
                            {c.conversationId.slice(0, 8)}
                          </span>
                          <span className="text-slate-400 truncate hidden sm:inline">
                            ({c.models.join(", ")})
                          </span>
                        </div>
                        <div className="flex items-center gap-4 tabular-nums text-slate-600 dark:text-slate-300">
                          <span>{c.metrics.calls} 次</span>
                          <span>总 {formatTokens(c.metrics.totalTokens)}</span>
                          <span className="text-indigo-600 dark:text-indigo-400">
                            缓存 {formatPercent(c.metrics.cacheHitRate)}
                          </span>
                          {showEstimatedCost && (
                            <span className="text-amber-600 dark:text-amber-400 w-14 text-right">
                              {formatUsd(c.metrics.estimatedCostUsd)}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
