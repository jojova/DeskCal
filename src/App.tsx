import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ChevronLeft, ChevronRight, Plus, Settings } from "lucide-react";
import "./App.css";
import { EventModal } from "./components/EventModal";
import { MonthGrid } from "./components/MonthGrid";
import { SettingsDrawer } from "./components/SettingsDrawer";
import {
  CalendarEvent,
  DeskCalSettings,
  MonitorInfo,
  WallpaperStatus,
} from "./types/calendar";
import { buildMonthGrid, toIsoDate } from "./utils/calendar";

const SETTINGS_KEY = "deskcal.settings.v1";
const EVENTS_KEY = "deskcal.events.v1";

const DEFAULT_SETTINGS: DeskCalSettings = {
  leftMargin: 210,
  rightMargin: 28,
  topMargin: 24,
  bottomMargin: 24,
  panelOpacity: 0.25,
  firstDayOfWeek: 1,
  respectTaskbar: true,
  textTheme: "light",
};

function loadSettings(): DeskCalSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadEvents(): CalendarEvent[] {
  try {
    const raw = localStorage.getItem(EVENTS_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export default function App() {
  const [now, setNow] = useState(() => new Date());
  const [viewDate, setViewDate] = useState(() => new Date());
  const [settings, setSettings] = useState<DeskCalSettings>(loadSettings);
  const [events, setEvents] = useState<CalendarEvent[]>(loadEvents);
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  const [status, setStatus] = useState<WallpaperStatus>({
    attached: false,
    editMode: false,
    fallbackMode: false,
    activeMonitor: 0,
  });

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [modalDate, setModalDate] = useState<string | null>(null);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);

  // Keep "today" fresh across midnight
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  // Persist settings & events
  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    localStorage.setItem(EVENTS_KEY, JSON.stringify(events));
  }, [events]);

  // Connect to Tauri Win32 backend
  useEffect(() => {
    invoke<WallpaperStatus>("get_wallpaper_status")
      .then(setStatus)
      .catch(() => {});
    invoke<MonitorInfo[]>("get_monitors")
      .then(setMonitors)
      .catch(() => {});

    const unlistenPromise = listen<WallpaperStatus>("wallpaper-status", (event) => {
      setStatus(event.payload);
      if (!event.payload.editMode) {
        setSettingsOpen(false);
        setModalDate(null);
        setEditingEvent(null);
      }
    });

    return () => {
      unlistenPromise.then((unlisten) => unlisten());
    };
  }, []);

  // Press Esc in Edit Mode to return to Wallpaper Mode
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && status.editMode) {
        if (modalDate || editingEvent) {
          setModalDate(null);
          setEditingEvent(null);
        } else if (settingsOpen) {
          setSettingsOpen(false);
        } else {
          invoke("set_edit_mode", { editMode: false }).catch(() => {});
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [status.editMode, modalDate, editingEvent, settingsOpen]);

  const cells = useMemo(
    () =>
      buildMonthGrid(
        viewDate.getFullYear(),
        viewDate.getMonth(),
        settings.firstDayOfWeek,
        now
      ),
    [viewDate, settings.firstDayOfWeek, now]
  );

  const eventsByDate = useMemo(() => {
    const map: Record<string, CalendarEvent[]> = {};
    for (const ev of events) {
      if (!map[ev.date]) map[ev.date] = [];
      map[ev.date].push(ev);
    }
    return map;
  }, [events]);

  const isLight = settings.textTheme === "light";
  const monthTitle = viewDate.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  const handleSaveEvent = (data: Omit<CalendarEvent, "id">, id?: string) => {
    if (id) {
      setEvents((prev) => prev.map((ev) => (ev.id === id ? { ...data, id } : ev)));
    } else {
      setEvents((prev) => [...prev, { ...data, id: crypto.randomUUID() }]);
    }
    setModalDate(null);
    setEditingEvent(null);
  };

  const handleDeleteEvent = (id: string) => {
    setEvents((prev) => prev.filter((ev) => ev.id !== id));
    setModalDate(null);
    setEditingEvent(null);
  };

  return (
    <div
      className="h-screen w-screen flex flex-col box-border"
      style={{
        paddingLeft: `${settings.leftMargin}px`,
        paddingRight: `${settings.rightMargin}px`,
        paddingTop: `${settings.topMargin}px`,
        paddingBottom: `${settings.bottomMargin}px`,
      }}
    >
      <div
        className={`flex flex-col flex-1 min-h-0 rounded-2xl border p-5 backdrop-blur-md transition-colors ${
          isLight
            ? "border-white/10 text-white"
            : "border-slate-900/10 text-slate-900"
        }`}
        style={{
          backgroundColor: isLight
            ? `rgba(10, 14, 23, ${settings.panelOpacity})`
            : `rgba(248, 250, 252, ${settings.panelOpacity})`,
        }}
      >
        {/* Top Header */}
        <header className="flex items-center justify-between pb-4">
          <div className="flex items-baseline gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{monthTitle}</h1>
            <span
              className={`text-xs font-medium ${
                isLight ? "text-white/50" : "text-slate-900/50"
              }`}
            >
              {status.editMode ? "Edit Mode · Esc to lock" : "Ctrl+Alt+C to edit"}
            </span>
          </div>

          {status.editMode && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() - 1, 1))
                }
                className={`rounded-lg p-1.5 transition-colors ${
                  isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"
                }`}
                title="Previous month"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewDate(new Date())}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                  isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() =>
                  setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1))
                }
                className={`rounded-lg p-1.5 transition-colors ${
                  isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"
                }`}
                title="Next month"
              >
                <ChevronRight className="h-4 w-4" />
              </button>

              <div className="mx-1 h-4 w-px bg-current opacity-15" />

              <button
                type="button"
                onClick={() => {
                  setEditingEvent(null);
                  setModalDate(toIsoDate(now));
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-sky-400 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-sky-300"
              >
                <Plus className="h-3.5 w-3.5" />
                Event
              </button>

              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className={`rounded-lg p-1.5 transition-colors ${
                  isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"
                }`}
                title="Settings"
              >
                <Settings className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => invoke("set_edit_mode", { editMode: false }).catch(() => {})}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                  isLight
                    ? "bg-white/10 hover:bg-white/20"
                    : "bg-slate-900/10 hover:bg-slate-900/20"
                }`}
              >
                Done
              </button>
            </div>
          )}
        </header>

        {/* Monthly Grid */}
        <MonthGrid
          cells={cells}
          eventsByDate={eventsByDate}
          firstDayOfWeek={settings.firstDayOfWeek}
          editMode={status.editMode}
          textTheme={settings.textTheme}
          onSelectDay={(isoDate) => {
            setEditingEvent(null);
            setModalDate(isoDate);
          }}
          onSelectEvent={(ev) => {
            setEditingEvent(ev);
            setModalDate(ev.date);
          }}
        />
      </div>

      {modalDate && (
        <EventModal
          initialDate={modalDate}
          existingEvent={editingEvent}
          onSave={handleSaveEvent}
          onDelete={handleDeleteEvent}
          onClose={() => {
            setModalDate(null);
            setEditingEvent(null);
          }}
        />
      )}

      {settingsOpen && (
        <SettingsDrawer
          settings={settings}
          monitors={monitors}
          status={status}
          onUpdate={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
          onSelectMonitor={(index) =>
            invoke("set_target_monitor", {
              monitorIndex: index,
              respectTaskbar: settings.respectTaskbar,
            }).catch(() => {})
          }
          onReattach={() => invoke("reattach_wallpaper").catch(() => {})}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
