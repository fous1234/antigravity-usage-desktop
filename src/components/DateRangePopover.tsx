import { RefObject, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useI18n } from "../i18n";

interface DateRangePopoverProps {
  /** 已生效的自定义开始日期（YYYY-MM-DD，可为空） */
  initialStart: string;
  /** 已生效的自定义结束日期（YYYY-MM-DD，可为空） */
  initialEnd: string;
  /** 外部容器（含触发按钮）ref，用于判断点击空白处关闭 */
  containerRef: RefObject<HTMLDivElement | null>;
  /** 点击「应用」正式提交区间 */
  onApply: (start: string, end: string) => void;
  /** 点击「重置为近30天」恢复默认预设 */
  onReset: () => void;
  /** 关闭弹层并丢弃未应用草稿 */
  onClose: () => void;
}

const EN_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** 将本地 Date 格式化为 YYYY-MM-DD */
function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** 解析 YYYY-MM-DD 为 { year, month(0-11), day } */
function parseYmd(ymd: string): { year: number; month: number; day: number } | null {
  const parts = ymd.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  return { year: parts[0], month: parts[1] - 1, day: parts[2] };
}

/** 计算两个 YYYY-MM-DD 之间包含首尾的天数（UTC 差值避免夏令时漂移） */
function countDaysInclusive(a: string, b: string): number {
  const pa = parseYmd(a);
  const pb = parseYmd(b);
  if (!pa || !pb) return 0;
  const ua = Date.UTC(pa.year, pa.month, pa.day);
  const ub = Date.UTC(pb.year, pb.month, pb.day);
  return Math.floor(Math.abs(ub - ua) / 86_400_000) + 1;
}

/**
 * 零依赖自绘单月内联日历区间选择器：
 * - 彻底取代原生 <input type="date">（无 yyyy/mm/日），完美适配深浅双主题与中英双语；
 * - 内置互补快捷项（昨天 / 本周 / 本月 / 上月）；
 * - 支持悬停连片区间预览、反序自动纠正、未来日期禁用、真草稿提交与点击外部/Esc 关闭。
 */
export function DateRangePopover({
  initialStart,
  initialEnd,
  containerRef,
  onApply,
  onReset,
  onClose,
}: DateRangePopoverProps) {
  const { t, lang } = useI18n();
  const popoverRef = useRef<HTMLDivElement>(null);

  const todayDate = useMemo(() => new Date(), []);
  const todayYmd = useMemo(() => toYmd(todayDate), [todayDate]);
  const todayYear = todayDate.getFullYear();
  const todayMonth = todayDate.getMonth();

  // 初始化草稿起止日期（若有合法已选区间则回填，否则为空等待选择）
  const [draftStart, setDraftStart] = useState<string>(() =>
    initialStart && initialStart <= todayYmd ? initialStart : "",
  );
  const [draftEnd, setDraftEnd] = useState<string>(() =>
    initialEnd && initialEnd <= todayYmd ? initialEnd : "",
  );
  const [hoverDate, setHoverDate] = useState<string | null>(null);

  // 初始展示月份：优先定位到已选结束日期（或开始日期）所在月，否则为本月
  const initAnchor = parseYmd(initialEnd || initialStart);
  const [viewYear, setViewYear] = useState<number>(
    initAnchor ? initAnchor.year : todayYear,
  );
  const [viewMonth, setViewMonth] = useState<number>(
    initAnchor ? initAnchor.month : todayMonth,
  );

  // 点击弹层外空白区域或按 Esc 关闭并丢弃草稿
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [containerRef, onClose]);

  // 4 个与顶部互补的高频快捷区间
  const quickRanges = useMemo(() => {
    const yesterday = new Date(todayYear, todayMonth, todayDate.getDate() - 1);
    const yesterdayYmd = toYmd(yesterday);

    // 本周一（周日 day=0 视为 7）
    const dow = todayDate.getDay() === 0 ? 7 : todayDate.getDay();
    const monday = new Date(todayYear, todayMonth, todayDate.getDate() - (dow - 1));
    const thisWeekStart = toYmd(monday);

    const thisMonthStart = toYmd(new Date(todayYear, todayMonth, 1));
    const lastMonthStart = toYmd(new Date(todayYear, todayMonth - 1, 1));
    const lastMonthEnd = toYmd(new Date(todayYear, todayMonth, 0));

    return [
      { key: "yesterday", label: t("dateQuickYesterday"), start: yesterdayYmd, end: yesterdayYmd },
      { key: "thisWeek", label: t("dateQuickThisWeek"), start: thisWeekStart, end: todayYmd },
      { key: "thisMonth", label: t("dateQuickThisMonth"), start: thisMonthStart, end: todayYmd },
      { key: "lastMonth", label: t("dateQuickLastMonth"), start: lastMonthStart, end: lastMonthEnd },
    ];
  }, [todayDate, todayMonth, todayYear, t]);

  // 计算当月 6 行（或 5 行）周一至周日的日期格子
  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    // 周一为 0，周日为 6
    const startOffset = (firstDay.getDay() + 6) % 7;

    const cells: Array<{ ymd: string; day: number; inMonth: boolean }> = [];
    // 前置补齐上月尾部日期
    const prevMonthLastDay = new Date(viewYear, viewMonth, 0).getDate();
    for (let i = startOffset - 1; i >= 0; i--) {
      const d = new Date(viewYear, viewMonth - 1, prevMonthLastDay - i);
      cells.push({ ymd: toYmd(d), day: d.getDate(), inMonth: false });
    }
    // 当月日期
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(viewYear, viewMonth, day);
      cells.push({ ymd: toYmd(d), day, inMonth: true });
    }
    // 后置补齐至整周（最多 42 格）
    const remainder = cells.length % 7;
    if (remainder > 0) {
      const tail = 7 - remainder;
      for (let i = 1; i <= tail; i++) {
        const d = new Date(viewYear, viewMonth + 1, i);
        cells.push({ ymd: toYmd(d), day: d.getDate(), inMonth: false });
      }
    }
    return cells;
  }, [viewYear, viewMonth]);

  // 计算用于视觉高亮的起止范围（含悬停实时预览）
  const [rangeStart, rangeEnd] = useMemo<[string, string]>(() => {
    if (!draftStart) return ["", ""];
    if (draftEnd) {
      return draftStart <= draftEnd
        ? [draftStart, draftEnd]
        : [draftEnd, draftStart];
    }
    if (hoverDate && hoverDate <= todayYmd) {
      return draftStart <= hoverDate
        ? [draftStart, hoverDate]
        : [hoverDate, draftStart];
    }
    return [draftStart, draftStart];
  }, [draftStart, draftEnd, hoverDate, todayYmd]);

  const handleDayClick = (ymd: string) => {
    if (ymd > todayYmd) return;
    // 若尚未选起点，或已选完起止：开启新一轮区间选择
    if (!draftStart || draftEnd) {
      setDraftStart(ymd);
      setDraftEnd("");
      return;
    }
    // 第二次点击：自动纠正起止顺序为 早 -> 晚
    if (ymd < draftStart) {
      setDraftEnd(draftStart);
      setDraftStart(ymd);
    } else {
      setDraftEnd(ymd);
    }
    setHoverDate(null);
  };

  const handleQuickSelect = (start: string, end: string) => {
    setDraftStart(start);
    setDraftEnd(end);
    setHoverDate(null);
    const anchor = parseYmd(end);
    if (anchor) {
      setViewYear(anchor.year);
      setViewMonth(anchor.month);
    }
  };

  const isCurrentMonth = viewYear === todayYear && viewMonth === todayMonth;

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (isCurrentMonth) return;
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const jumpToCurrentMonth = () => {
    setViewYear(todayYear);
    setViewMonth(todayMonth);
  };

  const weekdays = t("datePickerWeekdays").split(",");
  const monthTitle =
    lang === "zh-CN"
      ? `${viewYear} 年 ${viewMonth + 1} 月`
      : `${EN_MONTHS[viewMonth]} ${viewYear}`;

  const canApply = Boolean(draftStart);
  const committedStart = draftStart;
  const committedEnd = draftEnd || draftStart;
  const selectedDays =
    committedStart && committedEnd
      ? countDaysInclusive(committedStart, committedEnd)
      : 0;

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={t("datePickerTitle")}
      className="absolute right-0 top-10 w-[328px] rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xl p-3.5 z-30 space-y-3 select-none"
    >
      {/* 标题栏 */}
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--fg)]">
          <CalendarDays className="w-3.5 h-3.5 text-[var(--fg-muted)]" />
          {t("datePickerTitle")}
        </span>
        <button
          type="button"
          onClick={onClose}
          title={t("close")}
          className="p-1 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-muted)] transition cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* 顶部可读区间预览胶囊（取代 yyyy/mm/日） */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2 flex items-center justify-between gap-2 text-xs">
        {draftStart ? (
          <>
            <span className="font-medium tabular-nums text-[var(--fg)] truncate">
              {draftEnd
                ? draftStart === draftEnd
                  ? draftStart
                  : `${draftStart} → ${draftEnd}`
                : `${draftStart} → ...`}
            </span>
            <span className="text-[11px] text-[var(--fg-muted)] shrink-0 tabular-nums">
              {draftEnd
                ? selectedDays === 1
                  ? t("datePickerSingleDay")
                  : t("datePickerDaysCount", { days: selectedDays })
                : t("datePickerPickingEnd")}
            </span>
          </>
        ) : (
          <span className="text-[var(--fg-muted)]">{t("datePickerHint")}</span>
        )}
      </div>

      {/* 4 个互补快捷区间 */}
      <div className="grid grid-cols-4 gap-1.5">
        {quickRanges.map((q) => {
          const isActive = draftStart === q.start && draftEnd === q.end;
          return (
            <button
              key={q.key}
              type="button"
              onClick={() => handleQuickSelect(q.start, q.end)}
              className={`py-1 px-1.5 text-[11px] rounded-lg border transition cursor-pointer truncate ${
                isActive
                  ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950 font-medium"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-muted)]"
              }`}
            >
              {q.label}
            </button>
          );
        })}
      </div>

      {/* 月份导航头 */}
      <div className="flex items-center justify-between px-0.5 pt-0.5">
        <button
          type="button"
          onClick={goPrevMonth}
          className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-muted)] transition cursor-pointer"
          aria-label="Previous month"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={jumpToCurrentMonth}
          title={t("datePickerBackToday")}
          className="text-xs font-semibold text-[var(--fg)] hover:bg-[var(--surface-muted)] px-2.5 py-1 rounded-lg transition cursor-pointer tabular-nums"
        >
          {monthTitle}
        </button>
        <button
          type="button"
          onClick={goNextMonth}
          disabled={isCurrentMonth}
          className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-muted)] disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer"
          aria-label="Next month"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* 星期表头（周一至周日） */}
      <div className="grid grid-cols-7 text-center text-[11px] text-[var(--fg-muted)] font-medium">
        {weekdays.map((w) => (
          <div key={w} className="py-1">
            {w}
          </div>
        ))}
      </div>

      {/* 日期网格 */}
      <div
        className="grid grid-cols-7 gap-y-1 text-xs"
        onMouseLeave={() => setHoverDate(null)}
      >
        {calendarCells.map((cell) => {
          const isFuture = cell.ymd > todayYmd;
          const isToday = cell.ymd === todayYmd;
          const isStart = Boolean(rangeStart && cell.ymd === rangeStart);
          const isEnd = Boolean(rangeEnd && cell.ymd === rangeEnd);
          const isEndpoint = isStart || isEnd;
          const isInRange =
            Boolean(rangeStart && rangeEnd) &&
            cell.ymd > rangeStart &&
            cell.ymd < rangeEnd;
          const isSingleEndpoint = isStart && isEnd;

          // 连片区间背景条（起止点半圆角衔接）
          let rangeBgClass = "";
          if (isInRange) {
            rangeBgClass = "bg-zinc-900/10 dark:bg-zinc-100/15";
          } else if (isStart && !isSingleEndpoint) {
            rangeBgClass = "bg-zinc-900/10 dark:bg-zinc-100/15 rounded-l-lg";
          } else if (isEnd && !isSingleEndpoint) {
            rangeBgClass = "bg-zinc-900/10 dark:bg-zinc-100/15 rounded-r-lg";
          }

          return (
            <div key={cell.ymd} className={`flex items-center justify-center ${rangeBgClass}`}>
              <button
                type="button"
                disabled={isFuture}
                data-ymd={cell.ymd}
                onClick={() => handleDayClick(cell.ymd)}
                onMouseEnter={() => {
                  if (!isFuture && draftStart && !draftEnd) {
                    setHoverDate(cell.ymd);
                  }
                }}
                className={`w-9 h-8 rounded-lg tabular-nums transition flex items-center justify-center ${
                  isFuture
                    ? "opacity-30 cursor-not-allowed text-[var(--fg-muted)]"
                    : isEndpoint
                      ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950 font-semibold cursor-pointer shadow-xs"
                      : isInRange
                        ? "text-[var(--fg)] font-medium hover:bg-zinc-900/15 dark:hover:bg-zinc-100/20 cursor-pointer"
                        : cell.inMonth
                          ? "text-[var(--fg)] hover:bg-[var(--surface-muted)] cursor-pointer"
                          : "text-[var(--fg-muted)]/55 hover:bg-[var(--surface-muted)] cursor-pointer"
                } ${
                  isToday && !isEndpoint
                    ? "ring-1 ring-inset ring-zinc-400 dark:ring-zinc-500 font-semibold"
                    : ""
                }`}
              >
                {cell.day}
              </button>
            </div>
          );
        })}
      </div>

      {/* 底部操作栏 */}
      <div className="flex items-center justify-between pt-2.5 border-t border-[var(--border)]">
        <button
          type="button"
          onClick={onReset}
          className="px-2.5 py-1 text-xs rounded-full border border-[var(--border)] text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-muted)] transition cursor-pointer"
        >
          {t("dateRangeReset")}
        </button>
        <button
          type="button"
          disabled={!canApply}
          onClick={() => {
            if (!canApply) return;
            onApply(committedStart, committedEnd);
          }}
          className="px-3.5 py-1 text-xs font-medium rounded-full bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition"
        >
          {t("datePickerApply")}
        </button>
      </div>
    </div>
  );
}
