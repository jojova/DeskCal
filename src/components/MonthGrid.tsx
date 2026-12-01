import React, { useRef } from "react";
import { CalendarEvent } from "../types/calendar";
import { DayCell, getWeekdayLabels } from "../utils/calendar";

interface MonthGridProps {
  cells: DayCell[];
  eventsByDate: Record<string, CalendarEvent[]>;
  firstDayOfWeek: 0 | 1;
  editMode: boolean;
  textTheme: "light" | "dark";
  onSelectDay: (isoDate: string) => void;
  onSelectEvent: (event: CalendarEvent) => void;
  onScrollWeeks?: (deltaWeeks: number) => void;
}

export const MonthGrid: React.FC<MonthGridProps> = ({
  cells,
  eventsByDate,
  firstDayOfWeek,
  editMode,
  textTheme,
  onSelectDay,
  onSelectEvent,
  onScrollWeeks,
}) => {
  const weekdays = getWeekdayLabels(firstDayOfWeek);
  const weeks = Math.max(1, Math.ceil(cells.length / 7));
  const isLight = textTheme === "light";
  const lastWheelRef = useRef(0);

  const handleWheel = (e: React.WheelEvent) => {
    if (!editMode || !onScrollWeeks || e.deltaY === 0) return;
    const nowMs = Date.now();
    if (nowMs - lastWheelRef.current < 160) return;
    lastWheelRef.current = nowMs;
    onScrollWeeks(e.deltaY > 0 ? 1 : -1);
  };

  return (
    <div className="flex flex-col flex-1 min-w-0 min-h-0" onWheel={handleWheel}>
      {/* Weekday Header */}
      <div className="grid grid-cols-7 gap-2 pb-2">
        {weekdays.map((day) => (
          <div
            key={day}
            className={`px-2 text-[11px] font-semibold uppercase tracking-widest ${
              isLight ? "text-white/60" : "text-slate-900/65"
            }`}
          >
            {day}
          </div>
        ))}
      </div>

      {/* 4-Week Rolling Calendar Cells */}
      <div
        className="grid grid-cols-7 gap-2 flex-1 min-h-0"
        style={{ gridTemplateRows: `repeat(${weeks}, minmax(0, 1fr))` }}
      >
        {cells.map((cell) => {
          const dayEvents = eventsByDate[cell.isoDate] ?? [];
          const visibleEvents = dayEvents.slice(0, 3);
          const extraCount = dayEvents.length - visibleEvents.length;

          let cardSurface = isLight
            ? "bg-white/[0.06] border-white/[0.12]"
            : "bg-white/[0.40] border-slate-900/[0.12]";
          let dateTextClass = isLight ? "text-white/95" : "text-slate-900/95";

          if (cell.isToday) {
            cardSurface = isLight
              ? "bg-sky-400/[0.18] border-sky-300/65 shadow-[0_0_24px_rgba(56,189,248,0.18)]"
              : "bg-sky-500/[0.18] border-sky-600/65 shadow-[0_0_20px_rgba(14,165,233,0.16)]";
            dateTextClass = isLight ? "text-white font-bold" : "text-slate-950 font-bold";
          } else if (cell.isPast) {
            cardSurface = isLight
              ? "bg-white/[0.025] border-white/[0.06]"
              : "bg-slate-900/[0.03] border-slate-900/[0.06]";
            dateTextClass = isLight ? "text-white/50" : "text-slate-900/50";
          } else if (cell.isTomorrow) {
            cardSurface = isLight
              ? "bg-white/[0.09] border-white/[0.20]"
              : "bg-white/[0.55] border-slate-900/[0.18]";
          }

          return (
            <div
              key={cell.isoDate}
              onClick={() => {
                if (editMode) onSelectDay(cell.isoDate);
              }}
              className={`group relative flex flex-col rounded-xl border p-1.5 transition-colors overflow-hidden ${cardSurface} ${
                editMode
                  ? isLight
                    ? "cursor-pointer hover:bg-white/[0.14] hover:border-white/30"
                    : "cursor-pointer hover:bg-white/[0.75] hover:border-slate-900/30"
                  : ""
              }`}
            >
              {/* Date Number Row */}
              <div className="flex h-[18px] items-center justify-between mb-1.5 shrink-0">
                <span
                  className={`inline-flex items-center gap-1 text-xs leading-none ${dateTextClass}`}
                >
                  {cell.isToday ? (
                    <span className="inline-flex items-center justify-center rounded-full bg-sky-400 px-2 py-0.5 text-[10px] font-bold text-slate-950">
                      {cell.dayNumber} · Today
                    </span>
                  ) : cell.monthLabel ? (
                    <span>
                      <span className="font-semibold opacity-75">{cell.monthLabel}</span>{" "}
                      {cell.dayNumber}
                    </span>
                  ) : (
                    <span>{cell.dayNumber}</span>
                  )}
                </span>

                {editMode && (
                  <span
                    className={`opacity-0 group-hover:opacity-100 text-[11px] font-medium transition-opacity ${
                      isLight ? "text-white/60" : "text-slate-800/60"
                    }`}
                  >
                    +
                  </span>
                )}
              </div>

              {/* Multi-line Readable Event Cards */}
              <div className="flex flex-col gap-1 min-h-0 overflow-hidden">
                {visibleEvents.map((ev) => (
                  <button
                    key={`${ev.calendarId}-${ev.id}`}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (editMode) onSelectEvent(ev);
                    }}
                    className={`flex items-stretch gap-1.5 rounded-md px-1.5 py-1 text-left transition-colors ${
                      cell.isPast ? "opacity-65" : "opacity-100"
                    } ${
                      isLight
                        ? "bg-slate-950/60 text-white/95 hover:bg-slate-950/80"
                        : "bg-white/85 text-slate-900 hover:bg-white"
                    }`}
                  >
                    <span
                      className="w-[3px] shrink-0 rounded-full"
                      style={{ backgroundColor: ev.color }}
                    />
                    <div className="min-w-0 flex-1">
                      {!ev.allDay && ev.startTime && (
                        <div
                          className={`text-[10px] leading-none font-semibold mb-0.5 ${
                            isLight ? "text-sky-300/90" : "text-sky-700"
                          }`}
                        >
                          {ev.startTime}
                        </div>
                      )}
                      <div className="text-[11px] leading-tight line-clamp-1 font-medium">
                        {ev.title}
                      </div>
                    </div>
                  </button>
                ))}
                {extraCount > 0 && (
                  <span
                    className={`px-1 text-[10px] font-medium ${
                      isLight ? "text-white/65" : "text-slate-700/80"
                    }`}
                  >
                    +{extraCount} more
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
