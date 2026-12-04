import React, { useState } from "react";
import { Trash2, X } from "lucide-react";
import { AccountInfo, CalendarEvent, CalendarInfo, EventInput } from "../types/calendar";

interface EventModalProps {
  initialDate: string;
  existingEvent?: CalendarEvent | null;
  calendars: CalendarInfo[];
  accounts?: AccountInfo[];
  onSave: (input: EventInput, existing?: CalendarEvent | null) => Promise<void>;
  onDelete?: (event: CalendarEvent) => Promise<void>;
  onClose: () => void;
}

const EVENT_COLORS = [
  "#38bdf8", // sky
  "#34d399", // emerald
  "#a78bfa", // violet
  "#fbbf24", // amber
  "#fb7185", // rose
];

export const EventModal: React.FC<EventModalProps> = ({
  initialDate,
  existingEvent,
  calendars,
  accounts = [],
  onSave,
  onDelete,
  onClose,
}) => {
  const defaultCalendarId =
    existingEvent?.calendarId ??
    calendars.find((c) => c.primaryCal && c.selected)?.id ??
    calendars.find((c) => c.selected)?.id ??
    "local";

  const [calendarId, setCalendarId] = useState(defaultCalendarId);
  const [title, setTitle] = useState(existingEvent?.title ?? "");
  const [date, setDate] = useState(existingEvent?.date ?? initialDate);
  const [allDay, setAllDay] = useState(existingEvent?.allDay ?? false);
  const [startTime, setStartTime] = useState(existingEvent?.startTime ?? "09:00");
  const [endTime, setEndTime] = useState(existingEvent?.endTime ?? "10:00");
  const [color, setColor] = useState(existingEvent?.color ?? EVENT_COLORS[0]);
  const [location, setLocation] = useState(existingEvent?.location ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(
        {
          calendarId,
          title: title.trim(),
          date,
          allDay,
          startTime: allDay ? undefined : startTime,
          endTime: allDay ? undefined : endTime,
          color,
          location: location.trim() || undefined,
        },
        existingEvent
      );
    } catch (err) {
      setError(String(err));
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!existingEvent || !onDelete || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onDelete(existingEvent);
    } catch (err) {
      setError(String(err));
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-sm"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-white/15 bg-slate-900/95 p-5 text-white shadow-2xl"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold tracking-wide">
            {existingEvent ? "Edit Event" : "New Event"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-white/60 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3">
          <input
            type="text"
            autoFocus
            placeholder="Event title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder-white/40 outline-none focus:border-sky-400"
          />

          {calendars.length > 0 && !existingEvent && (
            <select
              value={calendarId}
              onChange={(e) => setCalendarId(e.target.value)}
              className="w-full rounded-lg border border-white/15 bg-slate-800 px-3 py-1.5 text-xs text-white outline-none focus:border-sky-400"
            >
              {calendars
                .filter((c) => c.selected)
                .map((cal) => {
                  const accEmail =
                    accounts.length > 1
                      ? accounts.find((a) => a.id === cal.accountId)?.email
                      : undefined;
                  return (
                    <option key={cal.id} value={cal.id}>
                      {accEmail ? `${accEmail} — ` : ""}
                      {cal.summary}
                      {cal.primaryCal ? " (Primary)" : ""}
                    </option>
                  );
                })}
              <option value="local">Local Only (Offline)</option>
            </select>
          )}

          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white outline-none focus:border-sky-400"
            />
            <label className="flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/80 cursor-pointer">
              <input
                type="checkbox"
                checked={allDay}
                onChange={(e) => setAllDay(e.target.checked)}
                className="accent-sky-400"
              />
              All day
            </label>
          </div>

          {!allDay && (
            <div className="grid grid-cols-2 gap-2">
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white outline-none focus:border-sky-400"
              />
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white outline-none focus:border-sky-400"
              />
            </div>
          )}

          <input
            type="text"
            placeholder="Location (optional)"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white placeholder-white/40 outline-none focus:border-sky-400"
          />

          {calendarId === "local" && (
            <div className="flex items-center gap-2 pt-1">
              {EVENT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`h-5 w-5 rounded-full transition-transform ${
                    color === c ? "scale-125 ring-2 ring-white" : "opacity-70 hover:opacity-100"
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          )}

          {error && <p className="text-[11px] text-rose-400 leading-snug">{error}</p>}
        </div>

        <div className="mt-5 flex items-center justify-between">
          {existingEvent && onDelete ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleDelete}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-400 hover:bg-rose-500/15 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-white/70 hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-sky-400 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-300 disabled:opacity-50"
            >
              {busy ? "Saving..." : "Save"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
