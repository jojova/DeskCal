import React, { useEffect, useMemo, useRef } from "react";
import { CalendarEvent } from "../types/calendar";
import { DayCell } from "../utils/calendar";

interface TimeGridProps {
  cells: DayCell[];
  eventsByDate: Record<string, CalendarEvent[]>;
  now: Date;
  editMode: boolean;
  textTheme: "light" | "dark";
  onSelectDay: (isoDate: string) => void;
  onSelectEvent: (event: CalendarEvent) => void;
}

const HOUR_HEIGHT = 48; // px per hour (1152px total for 24h)
const HOURS = Array.from({ length: 24 }, (_, i) => i);

function parseMinutes(hhmm?: string | null): number | null {
  if (!hhmm) return null;
  const parts = hhmm.split(":");
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return Math.max(0, Math.min(24 * 60, h * 60 + m));
}

interface PositionedEvent {
  event: CalendarEvent;
  startMin: number;
  endMin: number;
  col: number;
  totalCols: number;
}

function layoutDayEvents(events: CalendarEvent[]): PositionedEvent[] {
  const timed = events
    .filter((ev) => !ev.allDay)
    .map((ev) => {
      const startMin = parseMinutes(ev.startTime) ?? 9 * 60;
      const parsedEnd = parseMinutes(ev.endTime);
      const endMin =
        parsedEnd !== null && parsedEnd > startMin ? parsedEnd : Math.min(24 * 60, startMin + 30);
      return { event: ev, startMin, endMin };
    })
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  if (timed.length === 0) return [];

  // Cluster overlapping events and assign greedy columns per cluster
  const result: PositionedEvent[] = [];
  let cluster: typeof timed = [];
  let clusterEnd = -1;

  const flushCluster = () => {
    if (cluster.length === 0) return;
    const colEnds: number[] = [];
    const assigned: { item: (typeof timed)[number]; col: number }[] = [];

    for (const item of cluster) {
      let placedCol = colEnds.findIndex((end) => end <= item.startMin);
      if (placedCol === -1) {
        placedCol = colEnds.length;
        colEnds.push(item.endMin);
      } else {
        colEnds[placedCol] = item.endMin;
      }
      assigned.push({ item, col: placedCol });
    }

    const totalCols = Math.max(1, colEnds.length);
    for (const { item, col } of assigned) {
      result.push({
        event: item.event,
        startMin: item.startMin,
        endMin: item.endMin,
        col,
        totalCols,
      });
    }
    cluster = [];
    clusterEnd = -1;
  };

  for (const item of timed) {
    if (cluster.length === 0 || item.startMin < clusterEnd) {
      cluster.push(item);
      clusterEnd = Math.max(clusterEnd, item.endMin);
    } else {
      flushCluster();
      cluster.push(item);
      clusterEnd = item.endMin;
    }
  }
  flushCluster();

  return result;
}

export const TimeGrid: React.FC<TimeGridProps> = ({
  cells,
  eventsByDate,
  now,
  editMode,
  textTheme,
  onSelectDay,
  onSelectEvent,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const isLight = textTheme === "light";
  const borderColor = isLight ? "border-white/[0.09]" : "border-slate-900/[0.12]";
  const subBorderColor = isLight ? "border-white/[0.04]" : "border-slate-900/[0.05]";

  // Auto-scroll to 07:00 on mount or when switching between Day and Week
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 7 * HOUR_HEIGHT - 12;
    }
  }, [cells.length]);

  const hasAllDay = useMemo(
    () => cells.some((c) => (eventsByDate[c.isoDate] ?? []).some((ev) => ev.allDay)),
    [cells, eventsByDate]
  );

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const nowTop = (nowMinutes / 60) * HOUR_HEIGHT;

  return (
    <div
      className={`flex flex-col flex-1 min-w-0 min-h-0 rounded-xl border overflow-hidden ${borderColor}`}
    >
      {/* Day Column Header */}
      <div className={`flex shrink-0 border-b ${borderColor}`}>
        <div
          className={`w-[54px] shrink-0 border-r ${borderColor} flex items-end justify-end pr-2 pb-1.5 text-[10px] font-medium ${
            isLight ? "text-white/40" : "text-slate-900/45"
          }`}
        >
          {Intl.DateTimeFormat().resolvedOptions().timeZone.split("/").pop()?.replace("_", " ") ??
            ""}
        </div>
        <div
          className="grid flex-1 min-w-0"
          style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}
        >
          {cells.map((cell, idx) => {
            const weekday = cell.date.toLocaleDateString("en-US", { weekday: "short" });
            return (
              <button
                key={cell.isoDate}
                type="button"
                onClick={() => {
                  if (editMode) onSelectDay(cell.isoDate);
                }}
                className={`flex flex-col items-center justify-center py-2 transition-colors ${
                  idx < cells.length - 1 ? `border-r ${borderColor}` : ""
                } ${cell.isToday ? (isLight ? "bg-sky-400/[0.08]" : "bg-sky-500/[0.08]") : ""} ${
                  editMode
                    ? isLight
                      ? "hover:bg-white/[0.05]"
                      : "hover:bg-slate-900/[0.05]"
                    : "cursor-default"
                }`}
              >
                <span
                  className={`text-[10px] font-semibold uppercase tracking-widest ${
                    cell.isToday
                      ? "text-sky-400"
                      : isLight
                      ? "text-white/55"
                      : "text-slate-900/60"
                  }`}
                >
                  {weekday}
                </span>
                <span
                  className={`mt-0.5 inline-flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold ${
                    cell.isToday
                      ? "bg-sky-400 text-slate-950 font-bold"
                      : cell.isPast
                      ? isLight
                        ? "text-white/50"
                        : "text-slate-900/50"
                      : isLight
                      ? "text-white/95"
                      : "text-slate-900/95"
                  }`}
                >
                  {cell.dayNumber}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* All-Day / Multi-Day Strip */}
      {hasAllDay && (
        <div className={`flex shrink-0 border-b ${borderColor}`}>
          <div
            className={`w-[54px] shrink-0 border-r ${borderColor} flex items-center justify-end pr-2 text-[10px] font-medium ${
              isLight ? "text-white/45" : "text-slate-900/50"
            }`}
          >
            All day
          </div>
          <div
            className="grid flex-1 min-w-0"
            style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}
          >
            {cells.map((cell, idx) => {
              const allDayEvents = (eventsByDate[cell.isoDate] ?? []).filter((ev) => ev.allDay);
              return (
                <div
                  key={cell.isoDate}
                  className={`flex flex-col gap-0.5 p-1 min-h-[26px] ${
                    idx < cells.length - 1 ? `border-r ${borderColor}` : ""
                  }`}
                >
                  {allDayEvents.map((ev) => (
                    <button
                      key={`${ev.calendarId}-${ev.id}`}
                      type="button"
                      onClick={() => {
                        if (editMode) onSelectEvent(ev);
                      }}
                      className="w-full truncate rounded px-1.5 py-0.5 text-left text-[11px] font-medium text-white shadow-xs"
                      style={{ backgroundColor: ev.color }}
                    >
                      {ev.title}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Scrollable 24-Hour Time Grid */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto">
        <div className="flex relative" style={{ height: `${24 * HOUR_HEIGHT}px` }}>
          {/* Left Time Gutter */}
          <div className={`w-[54px] shrink-0 border-r ${borderColor} relative select-none`}>
            {HOURS.map((hour) => (
              <div
                key={hour}
                className="relative"
                style={{ height: `${HOUR_HEIGHT}px` }}
              >
                {hour > 0 && (
                  <span
                    className={`absolute -top-2 right-2 text-[10px] tabular-nums font-medium ${
                      isLight ? "text-white/45" : "text-slate-900/50"
                    }`}
                  >
                    {String(hour).padStart(2, "0")}:00
                  </span>
                )}
              </div>
            ))}
          </div>

          {/* Day Columns */}
          <div
            className="grid flex-1 min-w-0 relative"
            style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}
          >
            {cells.map((cell, colIdx) => {
              const positioned = layoutDayEvents(eventsByDate[cell.isoDate] ?? []);
              return (
                <div
                  key={cell.isoDate}
                  onClick={() => {
                    if (editMode) onSelectDay(cell.isoDate);
                  }}
                  className={`relative ${
                    colIdx < cells.length - 1 ? `border-r ${borderColor}` : ""
                  } ${cell.isToday ? (isLight ? "bg-sky-400/[0.04]" : "bg-sky-500/[0.04]") : ""}`}
                >
                  {/* Hour + Half-Hour Lines */}
                  {HOURS.map((hour) => (
                    <div
                      key={hour}
                      className={`border-b ${borderColor} relative`}
                      style={{ height: `${HOUR_HEIGHT}px` }}
                    >
                      <div
                        className={`absolute inset-x-0 top-1/2 border-b border-dashed ${subBorderColor}`}
                      />
                    </div>
                  ))}

                  {/* Current Time Indicator */}
                  {cell.isToday && (
                    <div
                      className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
                      style={{ top: `${nowTop}px` }}
                    >
                      <span className="-ml-1.5 h-2.5 w-2.5 rounded-full bg-rose-500 shadow" />
                      <div className="h-[2px] flex-1 bg-rose-500" />
                    </div>
                  )}

                  {/* Timed Event Blocks */}
                  {positioned.map(({ event: ev, startMin, endMin, col, totalCols }) => {
                    const top = (startMin / 60) * HOUR_HEIGHT;
                    const rawHeight = ((endMin - startMin) / 60) * HOUR_HEIGHT;
                    const height = Math.max(19, rawHeight - 1);
                    const leftPct = (col / totalCols) * 100;
                    const widthPct = (1 / totalCols) * 100;
                    const isCompact = height < 34;

                    return (
                      <button
                        key={`${ev.calendarId}-${ev.id}`}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (editMode) onSelectEvent(ev);
                        }}
                        title={`${ev.startTime ?? ""}${ev.endTime ? ` – ${ev.endTime}` : ""} · ${ev.title}${ev.location ? ` (${ev.location})` : ""}`}
                        className={`absolute z-10 overflow-hidden rounded-md px-1.5 py-0.5 text-left text-white shadow-sm ring-1 ring-black/20 transition-opacity hover:brightness-110 ${
                          cell.isPast ? "opacity-75" : "opacity-95"
                        }`}
                        style={{
                          top: `${top}px`,
                          height: `${height}px`,
                          left: `calc(${leftPct}% + 1px)`,
                          width: `calc(${widthPct}% - 3px)`,
                          backgroundColor: ev.color,
                        }}
                      >
                        {isCompact ? (
                          <div className="flex items-center gap-1 text-[10px] leading-tight truncate">
                            <span className="font-semibold truncate">{ev.title}</span>
                            {ev.startTime && (
                              <span className="opacity-80 shrink-0 tabular-nums">
                                {ev.startTime}
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="flex flex-col h-full overflow-hidden">
                            <div className="text-[11px] font-semibold leading-tight line-clamp-2">
                              {ev.title}
                            </div>
                            {ev.startTime && (
                              <div className="text-[10px] opacity-85 leading-tight tabular-nums">
                                {ev.startTime}
                                {ev.endTime ? ` – ${ev.endTime}` : ""}
                              </div>
                            )}
                            {ev.location && height >= 52 && (
                              <div className="text-[10px] opacity-80 truncate leading-tight">
                                {ev.location}
                              </div>
                            )}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
