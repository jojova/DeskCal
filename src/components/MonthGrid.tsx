import React, { useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { AccountInfo, CalendarEvent, CalendarInfo } from "../types/calendar";
import { DayCell, getWeekdayLabels, isEventCompleted } from "../utils/calendar";
import { AccountAvatar } from "./AccountAvatar";

interface MonthGridProps {
  cells: DayCell[];
  eventsByDate: Record<string, CalendarEvent[]>;
  calendars?: CalendarInfo[];
  accounts?: AccountInfo[];
  now: Date;
  firstDayOfWeek: 0 | 1;
  editMode: boolean;
  textTheme: "light" | "dark";
  onSelectDay: (isoDate: string) => void;
  onSelectEvent: (event: CalendarEvent) => void;
  onScrollWeeks?: (deltaWeeks: number) => void;
}

const MAX_VISIBLE_EVENTS = 3;

export const MonthGrid: React.FC<MonthGridProps> = ({
  cells,
  eventsByDate,
  calendars = [],
  accounts = [],
  now,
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
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const lastWheelRef = useRef(0);
  const showAccountAvatars = accounts.length > 1;
  const calendarAccountById = useMemo(() => {
    const accountById = new Map(accounts.map((a) => [a.id, a]));
    return new Map(calendars.map((c) => [c.id, accountById.get(c.accountId)]));
  }, [calendars, accounts]);
  const [expandedDay, setExpandedDay] = useState<string | null>(null);

  const handleWheel = (e: React.WheelEvent) => {
    if (!editMode || !onScrollWeeks || e.deltaY === 0) return;
    const nowMs = Date.now();
    if (nowMs - lastWheelRef.current < 160) return;
    lastWheelRef.current = nowMs;
    onScrollWeeks(e.deltaY > 0 ? 1 : -1);
  };

  const borderColor = isLight ? "border-white/[0.09]" : "border-slate-900/[0.12]";
  const expandedEvents = expandedDay ? eventsByDate[expandedDay] ?? [] : [];

  return (
    <div
      className={`@container relative flex flex-col flex-1 min-w-0 min-h-0 rounded-xl border overflow-hidden ${borderColor}`}
      onWheel={handleWheel}
    >
      {/* Weekday Header */}
      <div className={`grid grid-cols-7 border-b shrink-0 ${borderColor}`}>
        {weekdays.map((day, idx) => (
          <div
            key={day}
            className={`py-1.5 text-center text-[10px] @[500px]:text-[11px] font-semibold uppercase tracking-wider @[500px]:tracking-widest ${
              idx < 6 ? `border-r ${borderColor}` : ""
            } ${isLight ? "text-white/55" : "text-slate-900/60"}`}
          >
            <span className="hidden @[500px]:inline">{day}</span>
            <span className="@[500px]:hidden">{day[0]}</span>
          </div>
        ))}
      </div>

      {/* Unified Hairline 4-Week Grid */}
      <div
        className="grid grid-cols-7 flex-1 min-h-0"
        style={{ gridTemplateRows: `repeat(${weeks}, minmax(0, 1fr))` }}
      >
        {cells.map((cell, index) => {
          const dayEvents = eventsByDate[cell.isoDate] ?? [];
          const visibleEvents = dayEvents.slice(0, MAX_VISIBLE_EVENTS);
          const extraCount = dayEvents.length - visibleEvents.length;
          const isLastCol = index % 7 === 6;
          const isLastRow = index >= (weeks - 1) * 7;

          let cellBg = "bg-transparent";
          let dateTextClass = isLight ? "text-white/90" : "text-slate-900/90";

          if (cell.isToday) {
            cellBg = isLight ? "bg-sky-400/[0.10]" : "bg-sky-500/[0.10]";
            dateTextClass = "text-slate-950 font-bold";
          } else if (!cell.isCurrentMonth || cell.isPast) {
            cellBg = isLight ? "bg-black/[0.08]" : "bg-slate-900/[0.03]";
            dateTextClass = isLight ? "text-white/45" : "text-slate-900/45";
          }

          return (
            <div
              key={cell.isoDate}
              onClick={() => {
                if (editMode) onSelectDay(cell.isoDate);
              }}
              className={`group relative flex flex-col px-0.5 @[640px]:px-1.5 pt-1 pb-1 transition-colors overflow-hidden ${
                !isLastCol ? `border-r ${borderColor}` : ""
              } ${!isLastRow ? `border-b ${borderColor}` : ""} ${cellBg} ${
                editMode
                  ? isLight
                    ? "cursor-pointer hover:bg-white/[0.06]"
                    : "cursor-pointer hover:bg-slate-900/[0.05]"
                  : ""
              }`}
            >
              {/* Date Number Row (fixed height so locked/unlocked never shifts) */}
              <div className="flex h-6 shrink-0 items-center justify-between mb-0.5">
                <div className="flex-1 flex justify-center">
                  {cell.isToday ? (
                    <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-sky-400 px-1.5 text-xs font-bold text-slate-950">
                      {cell.dayNumber}
                    </span>
                  ) : (
                    <span className={`text-xs font-medium leading-none ${dateTextClass}`}>
                      {cell.monthLabel ? `${cell.monthLabel} ${cell.dayNumber}` : cell.dayNumber}
                    </span>
                  )}
                </div>

                {editMode && (
                  <span
                    className={`w-3 text-right opacity-0 group-hover:opacity-100 text-[11px] font-medium transition-opacity ${
                      isLight ? "text-white/55" : "text-slate-800/55"
                    }`}
                  >
                    +
                  </span>
                )}
              </div>

              {/* Google Calendar-style Single-Line Event Rows */}
              <div className="flex flex-col gap-0.5 min-h-0 overflow-hidden">
                {visibleEvents.map((ev) => {
                  const isCompleted = isEventCompleted(ev, cell.isPast, cell.isToday, nowMinutes);
                  return (
                  <button
                    key={`${ev.calendarId}-${ev.id}`}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (editMode) onSelectEvent(ev);
                    }}
                    className={`flex items-center gap-1 @[640px]:gap-1.5 rounded px-0.5 @[640px]:px-1.5 py-[3px] text-left text-[10px] @[640px]:text-[11px] leading-tight transition-colors ${
                      isCompleted ? "opacity-55 saturate-50" : "opacity-100"
                    } ${
                      ev.allDay
                        ? "text-white font-medium shadow-xs"
                        : isLight
                        ? "text-white/95 hover:bg-white/10"
                        : "text-slate-900 hover:bg-slate-900/10"
                    }`}
                    style={ev.allDay ? { backgroundColor: ev.color } : undefined}
                  >
                    {!ev.allDay && (
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: ev.color }}
                      />
                    )}
                    {!ev.allDay && ev.startTime && (
                      <span
                        className={`hidden @[600px]:inline shrink-0 tabular-nums text-[10px] font-medium ${
                          isLight ? "text-white/65" : "text-slate-900/65"
                        }`}
                      >
                        {ev.startTime}
                      </span>
                    )}
                    <span className="truncate flex-1 font-medium">{ev.title}</span>
                    {showAccountAvatars && calendarAccountById.get(ev.calendarId) && (
                      <AccountAvatar
                        account={calendarAccountById.get(ev.calendarId)}
                        size="xs"
                        className="opacity-85"
                      />
                    )}
                  </button>
                  );
                })}

                {extraCount > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (editMode) setExpandedDay(cell.isoDate);
                    }}
                    className={`px-1.5 py-[2px] text-left text-[10px] font-semibold rounded transition-colors ${
                      isLight
                        ? "text-white/65 hover:bg-white/10 hover:text-white"
                        : "text-slate-700/80 hover:bg-slate-900/10 hover:text-slate-950"
                    }`}
                  >
                    +{extraCount} more
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Day Overflow Popover */}
      {expandedDay && editMode && (
        <div
          className="absolute inset-0 z-30 flex items-center justify-center bg-black/35 backdrop-blur-xs"
          onClick={() => setExpandedDay(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-72 max-h-[80%] flex flex-col rounded-2xl border border-white/15 bg-slate-900/95 p-3.5 text-white shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2.5 border-b border-white/10">
              <span className="text-xs font-semibold tracking-wide">{expandedDay}</span>
              <button
                type="button"
                onClick={() => setExpandedDay(null)}
                className="rounded-md p-1 text-white/60 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-2 space-y-1">
              {expandedEvents.map((ev) => (
                <button
                  key={`${ev.calendarId}-${ev.id}`}
                  type="button"
                  onClick={() => {
                    setExpandedDay(null);
                    onSelectEvent(ev);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-white/10"
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: ev.color }}
                  />
                  {!ev.allDay && ev.startTime && (
                    <span className="shrink-0 tabular-nums text-[11px] text-white/60">
                      {ev.startTime}
                    </span>
                  )}
                  <span className="truncate flex-1 font-medium">{ev.title}</span>
                  {showAccountAvatars && calendarAccountById.get(ev.calendarId) && (
                    <AccountAvatar
                      account={calendarAccountById.get(ev.calendarId)}
                      size="xs"
                      className="opacity-85"
                    />
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
