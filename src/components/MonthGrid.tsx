import React from "react";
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
}

export const MonthGrid: React.FC<MonthGridProps> = ({
  cells,
  eventsByDate,
  firstDayOfWeek,
  editMode,
  textTheme,
  onSelectDay,
  onSelectEvent,
}) => {
  const weekdays = getWeekdayLabels(firstDayOfWeek);
  const weeks = cells.length / 7;
  const isLight = textTheme === "light";

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Weekday Header */}
      <div className="grid grid-cols-7 gap-1.5 pb-2">
        {weekdays.map((day) => (
          <div
            key={day}
            className={`px-2 text-[11px] font-semibold uppercase tracking-widest ${
              isLight ? "text-white/55" : "text-slate-900/60"
            }`}
          >
            {day}
          </div>
        ))}
      </div>

      {/* Calendar Cells */}
      <div
        className="grid grid-cols-7 gap-1.5 flex-1 min-h-0"
        style={{ gridTemplateRows: `repeat(${weeks}, minmax(0, 1fr))` }}
      >
        {cells.map((cell) => {
          const dayEvents = eventsByDate[cell.isoDate] ?? [];
          const visibleEvents = dayEvents.slice(0, 3);
          const extraCount = dayEvents.length - visibleEvents.length;

          // Visual hierarchy: Today > Upcoming current month > Next month upcoming > Past
          let cardSurface = isLight
            ? "bg-white/[0.04] border-white/[0.08]"
            : "bg-slate-900/[0.05] border-slate-900/[0.10]";
          let dateTextClass = isLight ? "text-white/90" : "text-slate-900/90";

          if (cell.isToday) {
            cardSurface = isLight
              ? "bg-sky-400/[0.18] border-sky-300/60 shadow-[0_0_24px_rgba(56,189,248,0.18)]"
              : "bg-sky-500/[0.18] border-sky-600/60 shadow-[0_0_20px_rgba(14,165,233,0.16)]";
            dateTextClass = isLight ? "text-white font-bold" : "text-slate-950 font-bold";
          } else if (cell.isPast) {
            cardSurface = isLight
              ? "bg-white/[0.02] border-white/[0.04]"
              : "bg-slate-900/[0.02] border-slate-900/[0.05]";
            dateTextClass = isLight ? "text-white/35" : "text-slate-900/35";
          } else if (!cell.isCurrentMonth && cell.isNextMonth) {
            cardSurface = isLight
              ? "bg-white/[0.03] border-white/[0.06]"
              : "bg-slate-900/[0.03] border-slate-900/[0.07]";
            dateTextClass = isLight ? "text-white/65" : "text-slate-900/65";
          } else if (cell.isUpcoming && cell.isCurrentMonth) {
            cardSurface = isLight
              ? "bg-white/[0.06] border-white/[0.12]"
              : "bg-white/[0.35] border-slate-900/[0.12]";
          }

          return (
            <div
              key={cell.isoDate}
              onClick={() => {
                if (editMode) onSelectDay(cell.isoDate);
              }}
              className={`group relative flex flex-col rounded-xl border p-2 transition-colors overflow-hidden ${cardSurface} ${
                editMode
                  ? isLight
                    ? "cursor-pointer hover:bg-white/[0.12] hover:border-white/25"
                    : "cursor-pointer hover:bg-white/[0.55] hover:border-slate-900/25"
                  : ""
              }`}
            >
              {/* Date Number Row */}
              <div className="flex items-center justify-between mb-1">
                <span
                  className={`inline-flex items-center gap-1 text-xs leading-none ${dateTextClass}`}
                >
                  {cell.isToday ? (
                    <span className="inline-flex items-center justify-center rounded-full bg-sky-400 px-2 py-0.5 text-[11px] font-bold text-slate-950">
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

              {/* Events */}
              <div className="flex flex-col gap-1 min-h-0 overflow-hidden">
                {visibleEvents.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (editMode) onSelectEvent(ev);
                    }}
                    className={`flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left text-[11px] leading-tight truncate transition-opacity ${
                      cell.isPast ? "opacity-55" : "opacity-100"
                    } ${
                      isLight
                        ? "bg-black/25 text-white/95 hover:bg-black/40"
                        : "bg-white/70 text-slate-900 hover:bg-white/90"
                    }`}
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: ev.color }}
                    />
                    {!ev.allDay && ev.startTime && (
                      <span className="shrink-0 text-[10px] opacity-70">{ev.startTime}</span>
                    )}
                    <span className="truncate font-medium">{ev.title}</span>
                  </button>
                ))}
                {extraCount > 0 && (
                  <span
                    className={`px-1 text-[10px] font-medium ${
                      isLight ? "text-white/60" : "text-slate-700/75"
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
