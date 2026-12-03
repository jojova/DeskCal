import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { CalendarView } from "../types/calendar";
import { buildMonthGrid, getWeekdayLabels, startOfDay } from "../utils/calendar";

interface DateJumpPopoverProps {
  viewMode: CalendarView;
  now: Date;
  firstDayOfWeek: 0 | 1;
  dayOffset: number;
  weekOffset: number;
  monthOffset: number;
  textTheme: "light" | "dark";
  onSelectDayOffset: (offset: number) => void;
  onSelectWeekOffset: (offset: number) => void;
  onSelectMonthOffset: (offset: number) => void;
  onClose: () => void;
}

const MONTH_NAMES = [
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

function diffDays(a: Date, b: Date): number {
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcA - utcB) / 86_400_000);
}

export const DateJumpPopover: React.FC<DateJumpPopoverProps> = ({
  viewMode,
  now,
  firstDayOfWeek,
  dayOffset,
  weekOffset,
  monthOffset,
  textTheme,
  onSelectDayOffset,
  onSelectWeekOffset,
  onSelectMonthOffset,
  onClose,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const isLight = textTheme === "light";
  const today = startOfDay(now);

  // Determine which month/year the picker should start on
  const initialDate = useMemo(() => {
    if (viewMode === "day") {
      return new Date(today.getFullYear(), today.getMonth(), today.getDate() + dayOffset);
    }
    if (viewMode === "month") {
      return new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
    }
    return new Date(today.getFullYear(), today.getMonth(), today.getDate() + weekOffset * 7);
  }, [viewMode, today, dayOffset, weekOffset, monthOffset]);

  const [pickerYear, setPickerYear] = useState(initialDate.getFullYear());
  const [pickerMonth, setPickerMonth] = useState(initialDate.getMonth());
  const [pickerLevel, setPickerLevel] = useState<"days" | "months" | "years">(
    viewMode === "month" ? "months" : "days"
  );
  const [hoveredWeekIdx, setHoveredWeekIdx] = useState<number | null>(null);
  const lastWheelRef = useRef(0);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (ref.current && !ref.current.contains(target) && !target?.closest("[data-date-picker-trigger='true']")) {
        onClose();
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  const pickerMonthOffset =
    (pickerYear - today.getFullYear()) * 12 + (pickerMonth - today.getMonth());

  const miniCells = useMemo(
    () => buildMonthGrid(pickerMonthOffset, firstDayOfWeek, now),
    [pickerMonthOffset, firstDayOfWeek, now]
  );

  const weeks = useMemo(() => {
    const rows = [];
    for (let i = 0; i < miniCells.length; i += 7) {
      rows.push(miniCells.slice(i, i + 7));
    }
    return rows;
  }, [miniCells]);

  const weekdays = getWeekdayLabels(firstDayOfWeek);

  const currentWeekStartOffset = (today.getDay() - firstDayOfWeek + 7) % 7;
  const currentWeekStart = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() - currentWeekStartOffset
  );
  const activeWeekStart = new Date(
    currentWeekStart.getFullYear(),
    currentWeekStart.getMonth(),
    currentWeekStart.getDate() + weekOffset * 7
  );
  const activeDay = new Date(today.getFullYear(), today.getMonth(), today.getDate() + dayOffset);
  const activeMonthDate = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);

  const stepPickerMonth = (delta: number) => {
    const next = new Date(pickerYear, pickerMonth + delta, 1);
    setPickerYear(next.getFullYear());
    setPickerMonth(next.getMonth());
  };

  const handleWheel = (e: React.WheelEvent) => {
    const dominant = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (Math.abs(dominant) < 4) return;
    const nowMs = Date.now();
    if (nowMs - lastWheelRef.current < 150) return;
    lastWheelRef.current = nowMs;
    const dir = dominant > 0 ? 1 : -1;
    if (pickerLevel === "years") {
      setPickerYear((y) => y + dir * 10);
    } else if (pickerLevel === "months") {
      setPickerYear((y) => y + dir);
    } else {
      stepPickerMonth(dir);
    }
  };

  const decadeStart = Math.floor(pickerYear / 10) * 10;
  const yearGrid = Array.from({ length: 12 }, (_, i) => decadeStart - 1 + i);

  return (
    <div
      ref={ref}
      onWheel={handleWheel}
      className={`absolute left-0 top-full mt-1 z-50 w-64 rounded-2xl border p-3 shadow-2xl backdrop-blur-xl ${
        isLight
          ? "border-white/15 bg-slate-900/95 text-white"
          : "border-slate-900/15 bg-white/95 text-slate-900"
      }`}
    >
      {pickerLevel === "years" ? (
        <>
          <div className="flex items-center justify-between pb-2.5">
            <button
              type="button"
              onClick={() => setPickerYear((y) => y - 10)}
              className={`rounded-lg p-1 ${isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"}`}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-xs font-semibold tracking-wide">
              {decadeStart} – {decadeStart + 9}
            </span>
            <button
              type="button"
              onClick={() => setPickerYear((y) => y + 10)}
              className={`rounded-lg p-1 ${isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"}`}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {yearGrid.map((yr) => {
              const inDecade = yr >= decadeStart && yr <= decadeStart + 9;
              const isSelected = yr === pickerYear;
              const isRealCurrent = yr === today.getFullYear();
              return (
                <button
                  key={yr}
                  type="button"
                  onClick={() => {
                    setPickerYear(yr);
                    setPickerLevel("months");
                  }}
                  className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
                    isSelected
                      ? "bg-sky-400 text-slate-950 font-semibold"
                      : isRealCurrent
                      ? "ring-1 ring-sky-400/60 hover:bg-sky-400/20"
                      : !inDecade
                      ? "opacity-40 hover:opacity-80"
                      : isLight
                      ? "text-white/85 hover:bg-white/10"
                      : "text-slate-900/85 hover:bg-slate-900/10"
                  }`}
                >
                  {yr}
                </button>
              );
            })}
          </div>
        </>
      ) : pickerLevel === "months" ? (
        <>
          <div className="flex items-center justify-between pb-2.5">
            <button
              type="button"
              onClick={() => setPickerYear((y) => y - 1)}
              className={`rounded-lg p-1 ${isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"}`}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setPickerLevel("years")}
              className={`rounded-lg px-2 py-0.5 text-xs font-semibold tracking-wide transition-colors ${
                isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"
              }`}
              title="Choose year"
            >
              {pickerYear}
            </button>
            <button
              type="button"
              onClick={() => setPickerYear((y) => y + 1)}
              className={`rounded-lg p-1 ${isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"}`}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {MONTH_NAMES.map((label, mIdx) => {
              const isSelected =
                viewMode === "month"
                  ? pickerYear === activeMonthDate.getFullYear() &&
                    mIdx === activeMonthDate.getMonth()
                  : mIdx === pickerMonth;
              const isRealCurrent =
                pickerYear === today.getFullYear() && mIdx === today.getMonth();
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    if (viewMode === "month") {
                      const offset =
                        (pickerYear - today.getFullYear()) * 12 + (mIdx - today.getMonth());
                      onSelectMonthOffset(offset);
                      onClose();
                    } else {
                      setPickerMonth(mIdx);
                      setPickerLevel("days");
                    }
                  }}
                  className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
                    isSelected
                      ? "bg-sky-400 text-slate-950 font-semibold"
                      : isRealCurrent
                      ? "ring-1 ring-sky-400/60 hover:bg-sky-400/20"
                      : isLight
                      ? "text-white/85 hover:bg-white/10"
                      : "text-slate-900/85 hover:bg-slate-900/10"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center justify-between pb-2">
            <button
              type="button"
              onClick={() => stepPickerMonth(-1)}
              className={`rounded-lg p-1 ${isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"}`}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setPickerLevel("months")}
              className={`rounded-lg px-2 py-0.5 text-xs font-semibold tracking-wide transition-colors ${
                isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"
              }`}
              title="Choose month & year"
            >
              {new Date(pickerYear, pickerMonth, 1).toLocaleDateString("en-US", {
                month: "long",
                year: "numeric",
              })}
            </button>
            <button
              type="button"
              onClick={() => stepPickerMonth(1)}
              className={`rounded-lg p-1 ${isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"}`}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 pb-1 text-center text-[10px] font-semibold uppercase opacity-50">
            {weekdays.map((d) => (
              <div key={d}>{d.slice(0, 2)}</div>
            ))}
          </div>

          <div className="space-y-0.5" onMouseLeave={() => setHoveredWeekIdx(null)}>
            {weeks.map((week, wIdx) => {
              const isRowActive =
                viewMode === "week" && diffDays(week[0].date, activeWeekStart) === 0;
              const isRowHovered = viewMode === "week" && hoveredWeekIdx === wIdx;
              return (
                <div
                  key={week[0].isoDate}
                  onMouseEnter={() => {
                    if (viewMode === "week") setHoveredWeekIdx(wIdx);
                  }}
                  className={`grid grid-cols-7 rounded-lg transition-colors ${
                    isRowActive
                      ? "bg-sky-400/20"
                      : isRowHovered
                      ? isLight
                        ? "bg-white/10"
                        : "bg-slate-900/10"
                      : ""
                  }`}
                >
                  {week.map((cell) => {
                    const isSelectedDay =
                      viewMode === "day" && diffDays(cell.date, activeDay) === 0;
                    return (
                      <button
                        key={cell.isoDate}
                        type="button"
                        onClick={() => {
                          if (viewMode === "day") {
                            onSelectDayOffset(diffDays(cell.date, today));
                          } else {
                            const cellWeekStart = week[0].date;
                            onSelectWeekOffset(
                              Math.round(diffDays(cellWeekStart, currentWeekStart) / 7)
                            );
                          }
                          onClose();
                        }}
                        className={`flex h-7 w-full items-center justify-center rounded-lg text-[11px] font-medium transition-colors ${
                          isSelectedDay
                            ? "bg-sky-400 text-slate-950 font-bold"
                            : cell.isToday
                            ? "ring-1 ring-sky-400 text-sky-400 font-bold"
                            : !cell.isCurrentMonth
                            ? "opacity-35"
                            : isLight
                            ? "text-white/90 hover:bg-white/10"
                            : "text-slate-900/90 hover:bg-slate-900/10"
                        }`}
                      >
                        {cell.dayNumber}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
