import React from "react";
import { MapPin, Plus } from "lucide-react";
import { CalendarEvent } from "../types/calendar";
import { toIsoDate } from "../utils/calendar";

interface TodayAgendaProps {
  now: Date;
  eventsByDate: Record<string, CalendarEvent[]>;
  editMode: boolean;
  textTheme: "light" | "dark";
  onAddEventForDate: (isoDate: string) => void;
  onSelectEvent: (event: CalendarEvent) => void;
}

export const TodayAgenda: React.FC<TodayAgendaProps> = ({
  now,
  eventsByDate,
  editMode,
  textTheme,
  onAddEventForDate,
  onSelectEvent,
}) => {
  const isLight = textTheme === "light";
  const todayIso = toIsoDate(now);
  const tomorrowDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const tomorrowIso = toIsoDate(tomorrowDate);

  const todayEvents = eventsByDate[todayIso] ?? [];
  const tomorrowEvents = eventsByDate[tomorrowIso] ?? [];

  const todayWeekday = now.toLocaleDateString("en-US", { weekday: "long" });
  const todayMonthDay = now.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
  const tomorrowLabel = tomorrowDate.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  const renderEventCard = (ev: CalendarEvent, compact = false) => {
    const timeLabel = ev.allDay
      ? "All day"
      : ev.endTime
        ? `${ev.startTime ?? ""} – ${ev.endTime}`
        : ev.startTime ?? "";

    return (
      <button
        key={`${ev.calendarId}-${ev.id}`}
        type="button"
        onClick={() => {
          if (editMode) onSelectEvent(ev);
        }}
        className={`group relative flex w-full items-stretch gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors ${
          isLight
            ? "border-white/10 bg-white/[0.06] text-white"
            : "border-slate-900/10 bg-white/75 text-slate-900"
        } ${
          editMode
            ? isLight
              ? "cursor-pointer hover:bg-white/[0.12] hover:border-white/25"
              : "cursor-pointer hover:bg-white hover:border-slate-900/25"
            : "cursor-default"
        }`}
      >
        <span
          className="w-1 shrink-0 rounded-full"
          style={{ backgroundColor: ev.color }}
        />
        <div className="min-w-0 flex-1 space-y-0.5">
          {timeLabel && (
            <div
              className={`text-[11px] font-medium ${
                isLight ? "text-sky-300/90" : "text-sky-700"
              }`}
            >
              {timeLabel}
            </div>
          )}
          <div
            className={`font-medium leading-snug break-words ${
              compact ? "text-xs" : "text-[13px]"
            }`}
          >
            {ev.title}
          </div>
          {!compact && ev.location && (
            <div
              className={`flex items-center gap-1 pt-0.5 text-[11px] ${
                isLight ? "text-white/55" : "text-slate-600"
              }`}
            >
              <MapPin className="h-3 w-3 shrink-0" />
              <span className="truncate">{ev.location}</span>
            </div>
          )}
        </div>
      </button>
    );
  };

  return (
    <aside
      className={`flex w-[26%] min-w-[235px] max-w-[320px] shrink-0 flex-col rounded-2xl border p-3.5 min-h-0 ${
        isLight
          ? "border-sky-300/25 bg-sky-500/[0.08]"
          : "border-sky-600/25 bg-sky-500/[0.10]"
      }`}
    >
      {/* Today Header */}
      <div className="flex items-start justify-between gap-2 pb-3 border-b border-current/10">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-sky-400 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-950">
              Today
            </span>
            <span
              className={`text-xs font-medium ${
                isLight ? "text-white/65" : "text-slate-700"
              }`}
            >
              {todayWeekday}
            </span>
          </div>
          <div className="mt-1 text-2xl font-semibold tracking-tight">
            {todayMonthDay}
          </div>
        </div>

        {editMode && (
          <button
            type="button"
            onClick={() => onAddEventForDate(todayIso)}
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition-colors ${
              isLight
                ? "bg-white/10 text-white hover:bg-white/20"
                : "bg-slate-900/10 text-slate-900 hover:bg-slate-900/20"
            }`}
            title="Add event today"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
        )}
      </div>

      {/* Today's Events */}
      <div className="flex-1 min-h-0 overflow-y-auto py-2.5 space-y-1.5">
        {todayEvents.length === 0 ? (
          <p
            className={`text-xs py-4 ${
              isLight ? "text-white/45" : "text-slate-600"
            }`}
          >
            No events scheduled today.
          </p>
        ) : (
          todayEvents.map((ev) => renderEventCard(ev, false))
        )}
      </div>

      {/* Tomorrow Preview */}
      <div className="pt-3 border-t border-current/10 flex flex-col max-h-[38%] min-h-[110px]">
        <div className="flex h-7 shrink-0 items-center justify-between pb-2">
          <span
            className={`text-[11px] font-semibold uppercase tracking-wider ${
              isLight ? "text-white/60" : "text-slate-700"
            }`}
          >
            Tomorrow · {tomorrowLabel}
          </span>
          {editMode && (
            <button
              type="button"
              onClick={() => onAddEventForDate(tomorrowIso)}
              className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                isLight ? "text-white/60 hover:bg-white/10" : "text-slate-700 hover:bg-slate-900/10"
              }`}
            >
              +
            </button>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5">
          {tomorrowEvents.length === 0 ? (
            <p
              className={`text-[11px] ${
                isLight ? "text-white/40" : "text-slate-500"
              }`}
            >
              Nothing scheduled tomorrow.
            </p>
          ) : (
            tomorrowEvents.map((ev) => renderEventCard(ev, true))
          )}
        </div>
      </div>
    </aside>
  );
};
