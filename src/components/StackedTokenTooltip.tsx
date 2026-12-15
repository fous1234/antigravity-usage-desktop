import { formatExact } from "../types";

interface StackedTooltipEntry {
  dataKey?: string | number;
  name?: string | number;
  value?: number | string;
  color?: string;
  fill?: string;
}

interface StackedTokenTooltipProps {
  active?: boolean;
  payload?: StackedTooltipEntry[];
  label?: string | number;
  /** 顶部汇总行文案（如「总 Token」/ "Total Tokens"） */
  totalLabel: string;
}

/**
 * 堆叠 Token 柱状图共用悬停浮窗：
 * 顶部加粗置顶显示三项相加的总 Token，下方用细分割线隔开并附色点展示各分项明细。
 */
export function StackedTokenTooltip({
  active,
  payload,
  label,
  totalLabel,
}: StackedTokenTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const total = payload.reduce((sum, item) => sum + (Number(item.value) || 0), 0);

  return (
    <div
      className="rounded-xl border px-3 py-2.5 shadow-lg"
      style={{
        borderColor: "#27272a",
        backgroundColor: "#111114",
        color: "#fafafa",
        minWidth: 188,
      }}
    >
      {label !== undefined && label !== "" && (
        <div className="text-xs mb-1.5" style={{ color: "#a1a1aa" }}>
          {String(label)}
        </div>
      )}

      <div className="flex items-center justify-between gap-5 text-[13px] font-semibold">
        <span>{totalLabel}</span>
        <span className="tabular-nums">{formatExact(total)}</span>
      </div>

      <div className="my-1.5 border-t" style={{ borderColor: "#27272a" }} />

      <div className="space-y-1">
        {payload.map((entry, idx) => {
          const dotColor = entry.color || entry.fill || "#a1a1aa";
          return (
            <div
              key={`${String(entry.dataKey ?? entry.name ?? idx)}-${idx}`}
              className="flex items-center justify-between gap-5 text-xs"
              style={{ color: "#e4e4e7" }}
            >
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: dotColor }}
                />
                <span>{String(entry.name ?? "")}</span>
              </span>
              <span className="tabular-nums">
                {formatExact(Number(entry.value ?? 0))}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
