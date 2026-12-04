import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Circle } from "lucide-react";
import { AccountInfo, CalendarEvent, CalendarInfo, TaskItem, TaskListInfo } from "../types/calendar";
import { DayCell, parseMinutes } from "../utils/calendar";
import { AccountAvatar } from "./AccountAvatar";

interface TimeGridProps {
  cells: DayCell[];
  eventsByDate: Record<string, CalendarEvent[]>;
  tasksByDate?: Record<string, TaskItem[]>;
  calendars?: CalendarInfo[];
  taskLists?: TaskListInfo[];
  accounts?: AccountInfo[];
  now: Date;
  hourHeight?: number;
  scrollNonce?: number;
  editMode: boolean;
  textTheme: "light" | "dark";
  onSelectDay: (isoDate: string) => void;
  onSelectEvent: (event: CalendarEvent) => void;
  onToggleTask?: (task: TaskItem) => void;
}

const DEFAULT_HOUR_HEIGHT = 48;
const HOURS = Array.from({ length: 24 }, (_, i) => i);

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
  tasksByDate = {},
  calendars = [],
  taskLists = [],
  accounts = [],
  now,
  hourHeight = DEFAULT_HOUR_HEIGHT,
  scrollNonce = 0,
  editMode,
  textTheme,
  onSelectDay,
  onSelectEvent,
  onToggleTask,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const prevScrollNonceRef = useRef(scrollNonce);
  const [scrollbarWidth, setScrollbarWidth] = useState(4);
  const isLight = textTheme === "light";
  const borderColor = isLight ? "border-white/[0.09]" : "border-slate-900/[0.12]";
  const subBorderColor = isLight ? "border-white/[0.04]" : "border-slate-900/[0.05]";

  const showAccountAvatars = accounts.length > 1;
  const accountById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  );
  const calendarAccountById = useMemo(
    () => new Map(calendars.map((c) => [c.id, accountById.get(c.accountId)])),
    [calendars, accountById]
  );
  const taskListAccountById = useMemo(
    () => new Map(taskLists.map((l) => [l.id, accountById.get(l.accountId)])),
    [taskLists, accountById]
  );

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const nowTop = (nowMinutes / 60) * hourHeight;
  const nowLabel = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      const w = Math.max(0, el.offsetWidth - el.clientWidth);
      setScrollbarWidth((prev) => (prev === w ? prev : w));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Auto-scroll so the current time sits ~30% from the top; glide smoothly on Reset
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const targetTop = Math.max(0, nowTop - el.clientHeight * 0.3);
    const isReset = prevScrollNonceRef.current !== scrollNonce;
    prevScrollNonceRef.current = scrollNonce;
    if (isReset) {
      el.scrollTo({ top: targetTop, behavior: "smooth" });
    } else {
      el.scrollTop = targetTop;
    }
  }, [cells.length, cells[0]?.isoDate, scrollNonce, hourHeight]);

  const hasAllDay = useMemo(
    () =>
      cells.some(
        (c) =>
          (eventsByDate[c.isoDate] ?? []).some((ev) => ev.allDay) ||
          (tasksByDate[c.isoDate] ?? []).length > 0
      ),
    [cells, eventsByDate, tasksByDate]
  );

  const todayVisible = cells.some((c) => c.isToday);

  return (
    <div
      className={`@container flex flex-col flex-1 min-w-0 min-h-0 rounded-xl border overflow-hidden ${borderColor}`}
    >
      {/* Day Column Header */}
      <div
        className={`flex shrink-0 border-b ${borderColor}`}
        style={{ paddingRight: `${scrollbarWidth}px` }}
      >
        <div className={`w-[42px] @[640px]:w-[54px] shrink-0 border-r ${borderColor}`} />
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
                  className={`text-[10px] font-semibold uppercase tracking-wider @[560px]:tracking-widest ${
                    cell.isToday
                      ? "text-sky-400"
                      : isLight
                      ? "text-white/55"
                      : "text-slate-900/60"
                  }`}
                >
                  <span className="hidden @[500px]:inline">{weekday}</span>
                  <span className="@[500px]:hidden">{weekday[0]}</span>
                </span>
                <span
                  className={`mt-0.5 inline-flex h-6 w-6 @[640px]:h-7 @[640px]:w-7 items-center justify-center rounded-full text-xs @[640px]:text-sm font-semibold ${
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
        <div
          className={`flex shrink-0 border-b ${borderColor}`}
          style={{ paddingRight: `${scrollbarWidth}px` }}
        >
          <div
            className={`w-[42px] @[640px]:w-[54px] shrink-0 border-r ${borderColor} flex items-center justify-end pr-1.5 @[640px]:pr-2 text-[10px] font-medium ${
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
              const dayTasks = tasksByDate[cell.isoDate] ?? [];
              return (
                <div
                  key={cell.isoDate}
                  className={`flex flex-col gap-0.5 p-1 min-h-[26px] ${
                    idx < cells.length - 1 ? `border-r ${borderColor}` : ""
                  }`}
                >
                  {allDayEvents.map((ev) => {
                    const evAcc = showAccountAvatars
                      ? calendarAccountById.get(ev.calendarId)
                      : undefined;
                    return (
                    <button
                      key={`${ev.calendarId}-${ev.id}`}
                      type="button"
                      onClick={() => {
                        if (editMode) onSelectEvent(ev);
                      }}
                      className={`flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-left text-[11px] font-medium transition-colors ${
                        isLight
                          ? "bg-slate-950/65 text-white/95 hover:bg-slate-950/85"
                          : "bg-white/85 text-slate-900 hover:bg-white"
                      }`}
                    >
                      <span
                        className="h-2.5 w-[3px] shrink-0 rounded-full"
                        style={{ backgroundColor: ev.color }}
                      />
                      <span className="truncate flex-1">{ev.title}</span>
                      {evAcc && <AccountAvatar account={evAcc} size="xs" className="opacity-85" />}
                    </button>
                    );
                  })}
                  {dayTasks.map((task) => {
                    const taskAcc = showAccountAvatars
                      ? taskListAccountById.get(task.taskListId)
                      : undefined;
                    return (
                    <button
                      key={`task-${task.taskListId}-${task.id}`}
                      type="button"
                      onClick={() => {
                        if (editMode && onToggleTask) onToggleTask(task);
                      }}
                      className={`flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-left text-[11px] font-medium transition-colors ${
                        task.completed ? "opacity-55 line-through" : ""
                      } ${
                        isLight
                          ? "bg-sky-950/55 text-sky-100 hover:bg-sky-950/80"
                          : "bg-sky-100/85 text-slate-900 hover:bg-sky-100"
                      }`}
                      title={task.completed ? "Mark task incomplete" : "Mark task complete"}
                    >
                      {task.completed ? (
                        <CheckCircle2 className="h-3 w-3 shrink-0 text-sky-400" />
                      ) : (
                        <Circle className="h-3 w-3 shrink-0 text-sky-400" />
                      )}
                      <span className="truncate flex-1">{task.title}</span>
                      {taskAcc && <AccountAvatar account={taskAcc} size="xs" className="opacity-85" />}
                    </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Scrollable 24-Hour Time Grid */}
      <div
        ref={scrollRef}
        data-timegrid-scroll="true"
        className="flex-1 min-h-0 overflow-y-scroll"
      >
        <div className="flex relative" style={{ height: `${24 * hourHeight}px` }}>
          {/* Left Time Gutter */}
          <div className={`w-[42px] @[640px]:w-[54px] shrink-0 border-r ${borderColor} relative select-none`}>
            {HOURS.map((hour) => (
              <div key={hour} className="relative" style={{ height: `${hourHeight}px` }}>
                {hour > 0 && (
                  <span
                    className={`absolute -top-2 right-1 @[640px]:right-2 text-[9px] @[640px]:text-[10px] tabular-nums font-medium ${
                      isLight ? "text-white/45" : "text-slate-900/50"
                    }`}
                  >
                    {String(hour).padStart(2, "0")}:00
                  </span>
                )}
              </div>
            ))}
            {todayVisible && (
              <span
                className="pointer-events-none absolute right-1 @[640px]:right-1.5 -translate-y-1/2 rounded bg-sky-400 px-1 py-[1px] text-[9px] @[640px]:text-[10px] font-bold tabular-nums text-slate-950 shadow"
                style={{ top: `${Math.max(9, Math.min(24 * hourHeight - 9, nowTop))}px` }}
              >
                {nowLabel}
              </span>
            )}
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
                      style={{ height: `${hourHeight}px` }}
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
                      <span className="-ml-1.5 h-2.5 w-2.5 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)]" />
                      <div className="h-[2px] flex-1 bg-sky-400/90" />
                    </div>
                  )}

                  {/* Timed Event Blocks (DeskCal Glass + Left Color Bar) */}
                  {positioned.map(({ event: ev, startMin, endMin, col, totalCols }) => {
                    const top = (startMin / 60) * hourHeight;
                    const rawHeight = ((endMin - startMin) / 60) * hourHeight;
                    const height = Math.max(19, rawHeight - 1);
                    const leftPct = (col / totalCols) * 100;
                    const widthPct = (1 / totalCols) * 100;
                    const isCompact = height < 34;
                    const isCompleted = cell.isPast || (cell.isToday && endMin <= nowMinutes);

                    return (
                      <button
                        key={`${ev.calendarId}-${ev.id}`}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (editMode) onSelectEvent(ev);
                        }}
                        title={`${ev.startTime ?? ""}${ev.endTime ? ` – ${ev.endTime}` : ""} · ${ev.title}${ev.location ? ` (${ev.location})` : ""}`}
                        className={`absolute z-10 flex items-stretch gap-1 @[640px]:gap-1.5 overflow-hidden rounded-md px-0.5 @[640px]:px-1.5 py-0.5 text-left border transition-colors ${
                          isCompleted ? "opacity-55 saturate-50" : "opacity-100"
                        } ${
                          isLight
                            ? "border-white/10 bg-slate-950/70 text-white/95 hover:bg-slate-950/90"
                            : "border-slate-900/10 bg-white/85 text-slate-900 hover:bg-white"
                        }`}
                        style={{
                          top: `${top}px`,
                          height: `${height}px`,
                          left: `calc(${leftPct}% + 1px)`,
                          width: `calc(${widthPct}% - 3px)`,
                        }}
                      >
                        <span
                          className="w-[2px] @[640px]:w-[3px] shrink-0 rounded-full my-0.5"
                          style={{ backgroundColor: ev.color }}
                        />
                        {isCompact ? (
                          <div className="flex min-w-0 flex-1 items-center gap-1 text-[10px] leading-tight">
                            {ev.startTime && (
                              <span
                                className={`${
                                  cells.length > 1 ? "hidden @[560px]:inline" : "inline"
                                } shrink-0 font-semibold tabular-nums ${
                                  isLight ? "text-sky-300/90" : "text-sky-700"
                                }`}
                              >
                                {ev.startTime}
                              </span>
                            )}
                            <span className="font-medium truncate">{ev.title}</span>
                          </div>
                        ) : (
                          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
                            {ev.startTime && (
                              <div
                                className={`${
                                  cells.length > 1 ? "hidden @[560px]:block" : "block"
                                } text-[10px] font-semibold leading-tight tabular-nums ${
                                  isLight ? "text-sky-300/90" : "text-sky-700"
                                }`}
                              >
                                {ev.startTime}
                                {ev.endTime ? ` – ${ev.endTime}` : ""}
                              </div>
                            )}
                            <div className="text-[10px] @[640px]:text-[11px] font-medium leading-tight line-clamp-2">
                              {ev.title}
                            </div>
                            {ev.location && height >= 52 && (
                              <div
                                className={`${
                                  cells.length > 1 ? "hidden @[560px]:block" : "block"
                                } text-[10px] truncate leading-tight ${
                                  isLight ? "text-white/55" : "text-slate-600"
                                }`}
                              >
                                {ev.location}
                              </div>
                            )}
                          </div>
                        )}
                        {showAccountAvatars && calendarAccountById.get(ev.calendarId) && (
                          <AccountAvatar
                            account={calendarAccountById.get(ev.calendarId)}
                            size="xs"
                            className="self-start mt-0.5 opacity-85"
                          />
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
