import { Info } from "lucide-react";
import {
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
  formatExact,
  formatPercent,
  formatTokens,
  formatUsd,
  Granularity,
  OverviewResponse,
} from "../types";

interface Props {
  data: OverviewResponse | null;
  granularity: Granularity;
  onGranularityChange: (g: Granularity) => void;
  showEstimatedCost: boolean;
}

export function OverviewTab({
  data,
  granularity,
  onGranularityChange,
  showEstimatedCost,
}: Props) {
  if (!data) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-slate-500">
        暂无统计数据，请点击右上角刷新或前往设置检查数据目录。
      </div>
    );
  }

  const { summary, sessionCount, activeDays, trend } = data;

  return (
    <div className="space-y-6">
      {/* 核心 KPI 卡片 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          title="总 Token 消耗"
          value={formatTokens(summary.totalTokens)}
          exact={formatExact(summary.totalTokens)}
          sub={`共 ${formatExact(summary.calls)} 次模型调用 · ${sessionCount} 个主会话`}
          formula="总 Token = input_tokens + cache_read_tokens + output_tokens"
        />
        <KpiCard
          title="总输入 / 缓存命中"
          value={formatPercent(summary.cacheHitRate)}
          exact={`总输入 ${formatExact(summary.totalInputTokens)}`}
          sub={`缓存读取 ${formatTokens(summary.cacheReadTokens)} · 新增输入 ${formatTokens(summary.inputTokens)}`}
          formula="缓存命中率 = cache_read_tokens / (input_tokens + cache_read_tokens)"
        />
        <KpiCard
          title="输出 Token"
          value={formatTokens(summary.outputTokens)}
          exact={formatExact(summary.outputTokens)}
          sub={`工具调用 ${formatExact(summary.toolCalls)} 次 · 活跃 ${activeDays} 天`}
          formula="output_tokens（含模型思考与最终回复输出）"
        />
        {showEstimatedCost ? (
          <KpiCard
            title="参考估算费用"
            value={formatUsd(summary.estimatedCostUsd)}
            exact="基于内置/自定义静态单价折算"
            sub="仅作成本感知参考，非官方账单"
            formula="按各模型 input / cache_read / output 百万 Token 单价离线估算"
          />
        ) : (
          <KpiCard
            title="活跃主会话"
            value={formatExact(sessionCount)}
            exact={`活跃天数 ${activeDays} 天`}
            sub={`平均每会话 ${sessionCount > 0 ? formatTokens(Math.round(summary.totalTokens / sessionCount)) : 0} Token`}
            formula="子智能体与侧边追问均自动归入所属根主会话计数"
          />
        )}
      </div>

      {/* Token 构成占比条 */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            Token 结构分布
          </h3>
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" />
              缓存读取 {formatTokens(summary.cacheReadTokens)}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
              新增输入 {formatTokens(summary.inputTokens)}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
              输出 {formatTokens(summary.outputTokens)}
            </span>
          </div>
        </div>
        <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800 flex">
          {summary.totalTokens > 0 && (
            <>
              <div
                className="bg-indigo-500 transition-all"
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
                className="bg-emerald-500 transition-all"
                style={{
                  width: `${(summary.outputTokens / summary.totalTokens) * 100}%`,
                }}
              />
            </>
          )}
        </div>
      </div>

      {/* 趋势柱状图 */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              Token 消耗趋势（按本机时区切分）
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              堆叠展示缓存读取、新增输入与输出 Token 变化
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/60">
            {(
              [
                ["day", "按日"],
                ["week", "按周"],
                ["month", "按月"],
              ] as [Granularity, string][]
            ).map(([g, label]) => (
              <button
                key={g}
                onClick={() => onGranularityChange(g)}
                className={`px-3 py-1 text-xs rounded-md transition cursor-pointer ${
                  granularity === g
                    ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white font-medium shadow-xs"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {trend.length === 0 ? (
          <div className="h-72 flex items-center justify-center text-sm text-slate-400">
            当前时间范围内无调用记录
          </div>
        ) : (
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={trend}
                margin={{ top: 8, right: 12, left: 4, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis
                  dataKey="bucket"
                  tick={{ fontSize: 11 }}
                  stroke="#94a3b8"
                />
                <YAxis
                  tickFormatter={(v) => formatTokens(Number(v))}
                  tick={{ fontSize: 11 }}
                  stroke="#94a3b8"
                />
                <Tooltip
                  formatter={(value: number | string, name: string) => [
                    formatExact(Number(value)),
                    name,
                  ]}
                  contentStyle={{
                    borderRadius: "10px",
                    border: "1px solid #334155",
                    backgroundColor: "#0f172a",
                    color: "#f8fafc",
                    fontSize: "12px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Bar
                  dataKey="cacheReadTokens"
                  name="缓存读取"
                  stackId="a"
                  fill="#6366f1"
                />
                <Bar
                  dataKey="inputTokens"
                  name="新增输入"
                  stackId="a"
                  fill="#0ea5e9"
                />
                <Bar
                  dataKey="outputTokens"
                  name="输出"
                  stackId="a"
                  fill="#10b981"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}

function KpiCard({
  title,
  value,
  exact,
  sub,
  formula,
}: {
  title: string;
  value: string;
  exact: string;
  sub: string;
  formula: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
          {title}
        </span>
        <span
          title={formula}
          className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-help"
        >
          <Info className="w-3.5 h-3.5" />
        </span>
      </div>
      <div className="mt-2">
        <div
          className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white"
          title={exact}
        >
          {value}
        </div>
        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
          {sub}
        </div>
      </div>
    </div>
  );
}
