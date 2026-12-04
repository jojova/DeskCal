import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  CalendarDays,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Unlock,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import "./App.css";
import { DateJumpPopover } from "./components/DateJumpPopover";
import { EventModal } from "./components/EventModal";
import { MonthGrid } from "./components/MonthGrid";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { TasksBoard } from "./components/TasksBoard";
import { TimeGrid } from "./components/TimeGrid";
import {
  AuthStatus,
  CalendarEvent,
  CalendarInfo,
  CalendarView,
  DeskCalSettings,
  EventInput,
  MonitorInfo,
  TaskInput,
  TaskItem,
  TaskListInfo,
  WallpaperStatus,
} from "./types/calendar";
import {
  buildMonthGrid,
  buildRollingWeeksGrid,
  buildSingleDayCell,
  formatGridHeader,
  formatMonthHeader,
  toIsoDate,
} from "./utils/calendar";

const SETTINGS_KEY = "deskcal.settings.v2";

const DEFAULT_SETTINGS: DeskCalSettings = {
  leftMargin: 210,
  rightMargin: 28,
  topMargin: 24,
  bottomMargin: 24,
  panelOpacity: 0.45,
  firstDayOfWeek: 1,
  respectTaskbar: true,
  textTheme: "light",
  viewMode: "week",
  hourHeight: 48,
};

function loadSettings(): DeskCalSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    const merged = { ...DEFAULT_SETTINGS, ...parsed };
    if (
      merged.viewMode !== "day" &&
      merged.viewMode !== "week" &&
      merged.viewMode !== "month"
    ) {
      merged.viewMode = "week";
    }
    return merged;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

class CalendarErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-screen w-screen flex-col items-center justify-center gap-3 rounded-2xl border border-rose-400/40 bg-slate-950/90 p-6 text-center text-white">
          <p className="text-sm font-semibold text-rose-300">DeskCal encountered a display error</p>
          <p className="max-w-md text-xs text-white/70">{this.state.error.message}</p>
          <button
            type="button"
            onClick={() => {
              this.setState({ error: null });
              window.location.reload();
            }}
            className="rounded-lg bg-sky-400 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-300"
          >
            Reload DeskCal
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const isUnlockPill =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("unlock") === "1";

  if (isUnlockPill) {
    return (
      <div className="h-screen w-screen flex items-start justify-end bg-transparent">
        <button
          type="button"
          onClick={() => invoke("set_edit_mode", { editMode: true }).catch(() => {})}
          className="inline-flex items-center gap-1 rounded-lg bg-white/20 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-md transition-colors hover:bg-white/30 cursor-pointer"
          title="Unlock DeskCal for interaction (Ctrl+Alt+C)"
        >
          <Unlock className="h-3 w-3" />
          Unlock
        </button>
      </div>
    );
  }

  return (
    <CalendarErrorBoundary>
      <MainCalendar />
    </CalendarErrorBoundary>
  );
}

function MainCalendar() {
  const [now, setNow] = useState(() => new Date());
  const [weekOffset, setWeekOffset] = useState(0);
  const [dayOffset, setDayOffset] = useState(0);
  const [monthOffset, setMonthOffset] = useState(0);
  const [scrollNonce, setScrollNonce] = useState(0);
  const [settings, setSettings] = useState<DeskCalSettings>(loadSettings);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [calendars, setCalendars] = useState<CalendarInfo[]>([]);
  const [authStatus, setAuthStatus] = useState<AuthStatus>({
    signedIn: false,
    hasClientId: false,
    hasBuiltInOAuth: false,
    accounts: [],
  });
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  const [status, setStatus] = useState<WallpaperStatus>({
    attached: false,
    editMode: true,
    fallbackMode: false,
    activeMonitor: 0,
  });

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"calendar" | "tasks">("calendar");
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [taskLists, setTaskLists] = useState<TaskListInfo[]>([]);
  const [tasksError, setTasksError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [dragInset, setDragInset] = useState({ left: 0, right: 0, top: 0, bottom: 0 });
  const lockBtnRef = useRef<HTMLButtonElement>(null);
  const [modalDate, setModalDate] = useState<string | null>(null);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [toast, setToast] = useState<{
    message: string;
    kind: "info" | "error" | "success";
  } | null>(null);

  const showToast = useCallback(
    (message: string, kind: "info" | "error" | "success" = "info") => {
      setToast({ message, kind });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  const refreshData = useCallback(async () => {
    try {
      const [evList, calList, auth, syncTime, tList, tlList] = await Promise.all([
        invoke<CalendarEvent[]>("list_events"),
        invoke<CalendarInfo[]>("list_calendars"),
        invoke<AuthStatus>("get_auth_status"),
        invoke<string | null>("get_last_sync"),
        invoke<TaskItem[]>("list_tasks"),
        invoke<TaskListInfo[]>("list_task_lists"),
      ]);
      setEvents(evList);
      setCalendars(calList);
      setAuthStatus(auth);
      setLastSyncAt(syncTime);
      setTasks(tList);
      setTaskLists(tlList);
    } catch {
      // Ignore outside Tauri runtime
    }
  }, []);

  // Keep current time synced to the minute (1s check, only re-renders when minute changes)
  useEffect(() => {
    let lastMinuteKey = -1;

    const syncClock = () => {
      const d = new Date();
      const key =
        ((d.getFullYear() * 12 + d.getMonth()) * 31 + d.getDate()) * 1440 +
        d.getHours() * 60 +
        d.getMinutes();
      if (key !== lastMinuteKey) {
        lastMinuteKey = key;
        setNow(d);
      }
    };

    syncClock();
    const timer = setInterval(syncClock, 1000);
    window.addEventListener("focus", syncClock);
    document.addEventListener("visibilitychange", syncClock);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", syncClock);
      document.removeEventListener("visibilitychange", syncClock);
    };
  }, []);

  // Persist UI settings
  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }, [settings]);

  // Sync native window margins only when margin values change
  useEffect(() => {
    invoke("set_window_margins", {
      left: settings.leftMargin,
      right: settings.rightMargin,
      top: settings.topMargin,
      bottom: settings.bottomMargin,
    }).catch(() => {});
  }, [
    settings.leftMargin,
    settings.rightMargin,
    settings.topMargin,
    settings.bottomMargin,
  ]);

  // Connect to Tauri Win32 & SQLite/Google backend
  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return;
    }

    invoke<WallpaperStatus>("get_wallpaper_status")
      .then(setStatus)
      .catch(() => {});
    invoke<MonitorInfo[]>("get_monitors")
      .then(setMonitors)
      .catch(() => {});

    refreshData();

    const unlistenStatus = listen<WallpaperStatus>("wallpaper-status", (event) => {
      setStatus(event.payload);
      if (!event.payload.editMode) {
        setSettingsOpen(false);
        setPickerOpen(false);
        setModalDate(null);
        setEditingEvent(null);
      }
    });

    const unlistenEvents = listen("events-updated", () => {
      refreshData();
    });

    return () => {
      unlistenStatus.then((fn) => fn()).catch(() => {});
      unlistenEvents.then((fn) => fn()).catch(() => {});
    };
  }, [refreshData]);

  // Press Esc in Edit Mode to return to Wallpaper Mode, and support Ctrl +/-/0 zoom
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && status.editMode) {
        if (modalDate || editingEvent) {
          setModalDate(null);
          setEditingEvent(null);
        } else if (settingsOpen) {
          setSettingsOpen(false);
        } else if (pickerOpen) {
          setPickerOpen(false);
        } else {
          const r = lockBtnRef.current?.getBoundingClientRect();
          invoke("set_edit_mode", {
            editMode: false,
            lockTop: r?.top,
            lockRight: r ? window.innerWidth - r.right : undefined,
          }).catch(() => {});
        }
        return;
      }

      if (status.editMode && activeTab === "calendar" && !modalDate && !editingEvent && !settingsOpen) {
        const target = e.target as HTMLElement | null;
        const isTyping =
          target?.tagName === "INPUT" ||
          target?.tagName === "TEXTAREA" ||
          target?.tagName === "SELECT" ||
          target?.isContentEditable;
        if (isTyping) return;

        if ((e.ctrlKey || e.metaKey) && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          e.preventDefault();
          const order: CalendarView[] = ["day", "week", "month"];
          setSettings((prev) => {
            const idx = order.indexOf(prev.viewMode);
            const nextIdx =
              e.key === "ArrowDown"
                ? (idx + 1) % order.length
                : (idx - 1 + order.length) % order.length;
            return { ...prev, viewMode: order[nextIdx] };
          });
          return;
        }

        if (!e.ctrlKey && !e.metaKey && !e.altKey) {
          if (e.key === "ArrowLeft") {
            e.preventDefault();
            if (settings.viewMode === "day") setDayOffset((d) => d - 1);
            else if (settings.viewMode === "month") setMonthOffset((m) => m - 1);
            else setWeekOffset((w) => w - 1);
            return;
          }
          if (e.key === "ArrowRight") {
            e.preventDefault();
            if (settings.viewMode === "day") setDayOffset((d) => d + 1);
            else if (settings.viewMode === "month") setMonthOffset((m) => m + 1);
            else setWeekOffset((w) => w + 1);
            return;
          }
          if ((e.key === "ArrowUp" || e.key === "ArrowDown") && settings.viewMode !== "month") {
            const scroller = document.querySelector<HTMLElement>("[data-timegrid-scroll='true']");
            if (scroller) {
              e.preventDefault();
              const step = settings.hourHeight ?? 48;
              scroller.scrollBy({ top: e.key === "ArrowDown" ? step : -step, behavior: "smooth" });
            }
            return;
          }
          const lower = e.key.toLowerCase();
          if (lower === "d") {
            setSettings((prev) => ({ ...prev, viewMode: "day" }));
            return;
          }
          if (lower === "w") {
            setSettings((prev) => ({ ...prev, viewMode: "week" }));
            return;
          }
          if (lower === "m") {
            setSettings((prev) => ({ ...prev, viewMode: "month" }));
            return;
          }
          if (lower === "t") {
            setDayOffset(0);
            setWeekOffset(0);
            setMonthOffset(0);
            setSettings((prev) => ({ ...prev, hourHeight: DEFAULT_SETTINGS.hourHeight }));
            setScrollNonce((n) => n + 1);
            return;
          }
        }
      }

      if (status.editMode && settings.viewMode !== "month" && (e.ctrlKey || e.metaKey)) {
        if (e.key === "=" || e.key === "+") {
          e.preventDefault();
          setSettings((prev) => ({
            ...prev,
            hourHeight: Math.max(24, Math.min(84, (prev.hourHeight ?? 48) + 8)),
          }));
        } else if (e.key === "-" || e.key === "_") {
          e.preventDefault();
          setSettings((prev) => ({
            ...prev,
            hourHeight: Math.max(24, Math.min(84, (prev.hourHeight ?? 48) - 8)),
          }));
        } else if (e.key === "0") {
          e.preventDefault();
          setSettings((prev) => ({
            ...prev,
            hourHeight: DEFAULT_SETTINGS.hourHeight,
          }));
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    status.editMode,
    activeTab,
    settings.viewMode,
    settings.hourHeight,
    modalDate,
    editingEvent,
    settingsOpen,
    pickerOpen,
  ]);

  // Support Ctrl + Scroll and Touchpad Pinch-to-Zoom (which dispatches ctrlKey wheel events)
  useEffect(() => {
    if (!status.editMode || activeTab !== "calendar" || settings.viewMode === "month") return;
    let accum = 0;
    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey || e.deltaY === 0) return;
      e.preventDefault();
      if ((accum > 0 && e.deltaY < 0) || (accum < 0 && e.deltaY > 0)) {
        accum = 0;
      }
      accum += e.deltaY;
      if (Math.abs(accum) < 6) return;
      const delta = accum < 0 ? 6 : -6;
      accum = 0;
      setSettings((prev) => ({
        ...prev,
        hourHeight: Math.max(24, Math.min(84, (prev.hourHeight ?? 48) + delta)),
      }));
    };
    window.addEventListener("wheel", handleWheel, { passive: false, capture: true });
    return () => window.removeEventListener("wheel", handleWheel, { capture: true });
  }, [status.editMode, settings.viewMode]);

  const cells = useMemo(() => {
    if (settings.viewMode === "day") {
      return [buildSingleDayCell(dayOffset, now)];
    }
    if (settings.viewMode === "month") {
      return buildMonthGrid(monthOffset, settings.firstDayOfWeek, now);
    }
    return buildRollingWeeksGrid(weekOffset, 1, settings.firstDayOfWeek, now);
  }, [settings.viewMode, dayOffset, weekOffset, monthOffset, settings.firstDayOfWeek, now]);

  const eventsByDate = useMemo(() => {
    const map: Record<string, CalendarEvent[]> = {};
    const pushDay = (iso: string, ev: CalendarEvent) => {
      if (!map[iso]) map[iso] = [];
      map[iso].push(ev);
    };
    for (const ev of events) {
      pushDay(ev.date, ev);
      if (ev.endDate && ev.endDate > ev.date) {
        const cur = new Date(`${ev.date}T00:00:00`);
        const end = new Date(`${ev.endDate}T00:00:00`);
        for (let i = 0; i < 60 && cur < end; i++) {
          cur.setDate(cur.getDate() + 1);
          pushDay(toIsoDate(cur), ev);
        }
      }
    }
    return map;
  }, [events]);

  const isLight = settings.textTheme === "light";
  const rangeTitle =
    settings.viewMode === "day" && cells[0]
      ? cells[0].date.toLocaleDateString("en-US", {
          weekday: "short",
          month: "short",
          day: "numeric",
          year: "numeric",
        })
      : settings.viewMode === "month"
      ? formatMonthHeader(monthOffset, now)
      : formatGridHeader(cells);

  const stepRange = (delta: number) => {
    if (settings.viewMode === "day") {
      setDayOffset((d) => d + delta);
    } else if (settings.viewMode === "month") {
      setMonthOffset((m) => m + delta);
    } else {
      setWeekOffset((w) => w + delta);
    }
  };

  const resetToday = () => {
    setDayOffset(0);
    setWeekOffset(0);
    setMonthOffset(0);
    setSettings((prev) => ({ ...prev, hourHeight: DEFAULT_SETTINGS.hourHeight }));
    setScrollNonce((n) => n + 1);
  };

  const animateResetLayout = () => {
    const start = {
      left: settings.leftMargin,
      right: settings.rightMargin,
      top: settings.topMargin,
      bottom: settings.bottomMargin,
    };
    const target = {
      left: DEFAULT_SETTINGS.leftMargin,
      right: DEFAULT_SETTINGS.rightMargin,
      top: DEFAULT_SETTINGS.topMargin,
      bottom: DEFAULT_SETTINGS.bottomMargin,
    };
    if (
      start.left === target.left &&
      start.right === target.right &&
      start.top === target.top &&
      start.bottom === target.bottom
    ) {
      return;
    }

    const duration = 260;
    const t0 = performance.now();
    let ipcInFlight = false;
    let hwndMargins = { ...start };

    const step = (nowMs: number) => {
      const progress = Math.min(1, (nowMs - t0) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const left = Math.round(start.left + (target.left - start.left) * eased);
      const right = Math.round(start.right + (target.right - start.right) * eased);
      const top = Math.round(start.top + (target.top - start.top) * eased);
      const bottom = Math.round(start.bottom + (target.bottom - start.bottom) * eased);
      const dpr = window.devicePixelRatio || 1;

      if (progress < 1) {
        // Expand HWND outward when needed, and preview inward shrinkage via CSS dragInset
        const hwndLeft = Math.min(hwndMargins.left, left);
        const hwndRight = Math.min(hwndMargins.right, right);
        const hwndTop = Math.min(hwndMargins.top, top);
        const hwndBottom = Math.min(hwndMargins.bottom, bottom);
        if (
          !ipcInFlight &&
          (hwndLeft !== hwndMargins.left ||
            hwndRight !== hwndMargins.right ||
            hwndTop !== hwndMargins.top ||
            hwndBottom !== hwndMargins.bottom)
        ) {
          hwndMargins = { left: hwndLeft, right: hwndRight, top: hwndTop, bottom: hwndBottom };
          ipcInFlight = true;
          invoke("set_window_margins", hwndMargins)
            .catch(() => {})
            .finally(() => {
              ipcInFlight = false;
            });
        }
        setDragInset({
          left: Math.max(0, (left - hwndMargins.left) / dpr),
          right: Math.max(0, (right - hwndMargins.right) / dpr),
          top: Math.max(0, (top - hwndMargins.top) / dpr),
          bottom: Math.max(0, (bottom - hwndMargins.bottom) / dpr),
        });
        requestAnimationFrame(step);
      } else {
        setDragInset({ left: 0, right: 0, top: 0, bottom: 0 });
        setSettings((prev) => ({
          ...prev,
          leftMargin: target.left,
          rightMargin: target.right,
          topMargin: target.top,
          bottomMargin: target.bottom,
        }));
      }
    };

    requestAnimationFrame(step);
  };

  const adjustZoom = (delta: number) => {
    setSettings((prev) => ({
      ...prev,
      hourHeight: Math.max(24, Math.min(84, (prev.hourHeight ?? 48) + delta)),
    }));
  };

  const isAtDefaultZoom =
    settings.viewMode === "month" || (settings.hourHeight ?? 48) === DEFAULT_SETTINGS.hourHeight;

  const isAtCurrentRange =
    isAtDefaultZoom &&
    (settings.viewMode === "day"
      ? dayOffset === 0
      : settings.viewMode === "month"
      ? monthOffset === 0
      : weekOffset === 0);
  const stepUnitLabel =
    settings.viewMode === "day"
      ? "day"
      : settings.viewMode === "week"
      ? "week"
      : "month";

  const handleSaveEvent = async (input: EventInput, existing?: CalendarEvent | null) => {
    if (existing) {
      await invoke("update_calendar_event", {
        eventId: existing.id,
        input,
      });
    } else {
      await invoke("create_calendar_event", { input });
    }
    await refreshData();
    setModalDate(null);
    setEditingEvent(null);
  };

  const handleDeleteEvent = async (ev: CalendarEvent) => {
    await invoke("delete_calendar_event", {
      calendarId: ev.calendarId,
      eventId: ev.id,
    });
    await refreshData();
    setModalDate(null);
    setEditingEvent(null);
  };

  const tasksByDate = useMemo(() => {
    const map: Record<string, TaskItem[]> = {};
    for (const t of tasks) {
      if (t.dueDate) {
        if (!map[t.dueDate]) map[t.dueDate] = [];
        map[t.dueDate].push(t);
      }
    }
    return map;
  }, [tasks]);

  const pendingTaskCount = useMemo(
    () => tasks.filter((t) => !t.completed).length,
    [tasks]
  );

  const handleSyncTasks = async () => {
    setSyncing(true);
    try {
      await invoke("sync_tasks");
      setTasksError(null);
      await refreshData();
    } catch (err) {
      setTasksError(String(err));
    } finally {
      setSyncing(false);
    }
  };

  const handleCreateTask = async (input: TaskInput) => {
    await invoke("create_task", { input });
    await refreshData();
  };

  const handleToggleTask = async (task: TaskItem) => {
    await invoke("toggle_task", {
      taskListId: task.taskListId,
      taskId: task.id,
      completed: !task.completed,
    });
    await refreshData();
  };

  const handleDeleteTask = async (task: TaskItem) => {
    await invoke("delete_task", {
      taskListId: task.taskListId,
      taskId: task.id,
    });
    await refreshData();
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      await invoke("sync_now");
      try {
        await invoke("sync_tasks");
        setTasksError(null);
      } catch (err) {
        setTasksError(String(err));
      }
      await refreshData();
    } finally {
      setSyncing(false);
    }
  };

  type DragMode = "move" | "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se";

  const startWindowDrag = (mode: DragMode, e: React.PointerEvent) => {
    if (!status.editMode || modalDate || editingEvent || e.button !== 0) return;
    if (mode === "move" && (e.target as HTMLElement).closest("button, a, input, select")) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();

    const dpr = window.devicePixelRatio || 1;
    const startX = e.screenX;
    const startY = e.screenY;
    const startMargins = {
      left: settings.leftMargin,
      right: settings.rightMargin,
      top: settings.topMargin,
      bottom: settings.bottomMargin,
    };
    const totalW = Math.round(window.innerWidth * dpr) + startMargins.left + startMargins.right;
    const totalH = Math.round(window.innerHeight * dpr) + startMargins.top + startMargins.bottom;
    const minW = 420;
    const minH = 300;
    let rafId = 0;
    let ipcInFlight = false;
    let pendingSync = false;
    let latestMargins = { ...startMargins };
    let latestHwndMargins = { ...startMargins };

    const flushMargins = () => {
      if (ipcInFlight) {
        pendingSync = true;
        return;
      }
      ipcInFlight = true;
      pendingSync = false;
      const { left, right, top, bottom } = latestHwndMargins;
      invoke("set_window_margins", { left, right, top, bottom })
        .catch(() => {})
        .finally(() => {
          ipcInFlight = false;
          if (pendingSync) flushMargins();
        });
    };

    const applyMove = (ev: PointerEvent) => {
      const dx = Math.round((ev.screenX - startX) * dpr);
      const dy = Math.round((ev.screenY - startY) * dpr);

      let left = startMargins.left;
      let right = startMargins.right;
      let top = startMargins.top;
      let bottom = startMargins.bottom;

      if (mode === "move") {
        const horizSpace = startMargins.left + startMargins.right;
        const vertSpace = startMargins.top + startMargins.bottom;
        left = Math.max(0, Math.min(horizSpace, startMargins.left + dx));
        right = horizSpace - left;
        top = Math.max(0, Math.min(vertSpace, startMargins.top + dy));
        bottom = vertSpace - top;
      } else {
        if (mode.includes("w")) {
          left = Math.max(0, Math.min(totalW - right - minW, startMargins.left + dx));
        }
        if (mode.includes("e")) {
          right = Math.max(0, Math.min(totalW - left - minW, startMargins.right - dx));
        }
        if (mode.includes("n")) {
          top = Math.max(0, Math.min(totalH - bottom - minH, startMargins.top + dy));
        }
        if (mode.includes("s")) {
          bottom = Math.max(0, Math.min(totalH - top - minH, startMargins.bottom - dy));
        }
      }

      if (
        latestMargins.left !== left ||
        latestMargins.right !== right ||
        latestMargins.top !== top ||
        latestMargins.bottom !== bottom
      ) {
        latestMargins = { left, right, top, bottom };
        if (mode === "move") {
          latestHwndMargins = { left, right, top, bottom };
          flushMargins();
        } else {
          // Never shrink the native HWND mid-drag (avoids DirectComposition clipping/flicker);
          // only expand HWND when dragging outward, and preview inward resize via CSS inset.
          const hwndLeft = Math.min(latestHwndMargins.left, left);
          const hwndRight = Math.min(latestHwndMargins.right, right);
          const hwndTop = Math.min(latestHwndMargins.top, top);
          const hwndBottom = Math.min(latestHwndMargins.bottom, bottom);
          if (
            hwndLeft !== latestHwndMargins.left ||
            hwndRight !== latestHwndMargins.right ||
            hwndTop !== latestHwndMargins.top ||
            hwndBottom !== latestHwndMargins.bottom
          ) {
            latestHwndMargins = {
              left: hwndLeft,
              right: hwndRight,
              top: hwndTop,
              bottom: hwndBottom,
            };
            flushMargins();
          }
          setDragInset({
            left: Math.max(0, (left - hwndLeft) / dpr),
            right: Math.max(0, (right - hwndRight) / dpr),
            top: Math.max(0, (top - hwndTop) / dpr),
            bottom: Math.max(0, (bottom - hwndBottom) / dpr),
          });
        }
      }
    };

    let latestEvent: PointerEvent | null = null;
    const onMove = (ev: PointerEvent) => {
      latestEvent = ev;
      if (rafId === 0) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          if (latestEvent) applyMove(latestEvent);
        });
      }
    };

    const onUp = () => {
      if (rafId !== 0) cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      setDragInset({ left: 0, right: 0, top: 0, bottom: 0 });
      setSettings((prev) => ({
        ...prev,
        leftMargin: latestMargins.left,
        rightMargin: latestMargins.right,
        topMargin: latestMargins.top,
        bottomMargin: latestMargins.bottom,
      }));
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  return (
    <div
      className="relative h-screen w-screen flex flex-col box-border"
      style={{
        paddingLeft: `${2 + dragInset.left}px`,
        paddingRight: `${2 + dragInset.right}px`,
        paddingTop: `${2 + dragInset.top}px`,
        paddingBottom: `${2 + dragInset.bottom}px`,
      }}
    >
      <div
        className={`@container relative flex flex-col flex-1 min-h-0 rounded-2xl border border-sky-400/90 p-3 @[680px]:p-5 transition-colors ${
          settings.panelOpacity > 0 ? "backdrop-blur-md" : ""
        } ${isLight ? "text-white" : "text-slate-900"}`}
        style={{
          backgroundColor: isLight
            ? `rgba(10, 14, 23, ${settings.panelOpacity})`
            : `rgba(248, 250, 252, ${settings.panelOpacity})`,
        }}
      >
        {/* Top Header (drag empty space to move calendar) */}
        <header
          onPointerDown={(e) => startWindowDrag("move", e)}
          className={`flex flex-wrap @[760px]:flex-nowrap min-h-12 @[760px]:h-12 shrink-0 items-center justify-between gap-x-2 gap-y-1.5 pb-2.5 @[760px]:pb-4 ${
            status.editMode ? "cursor-grab active:cursor-grabbing" : ""
          }`}
        >
          <div className="relative flex items-center gap-2 @[680px]:gap-3 whitespace-nowrap min-w-0">
            {activeTab === "tasks" ? (
              <h1 className="text-base @[680px]:text-xl font-semibold tracking-tight truncate">
                Tasks
              </h1>
            ) : status.editMode ? (
              <button
                type="button"
                data-date-picker-trigger="true"
                onClick={() => setPickerOpen((o) => !o)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 -ml-2 text-base @[680px]:text-xl font-semibold tracking-tight transition-colors ${
                  isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"
                }`}
                title="Jump to date"
              >
                <span className="truncate">{rangeTitle}</span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 opacity-60 transition-transform ${
                    pickerOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
            ) : (
              <h1 className="text-base @[680px]:text-xl font-semibold tracking-tight truncate">
                {rangeTitle}
              </h1>
            )}
            {!status.editMode && (
              <span
                className={`hidden @[520px]:inline-block rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  isLight
                    ? "bg-white/[0.06] text-white/60"
                    : "bg-slate-900/[0.06] text-slate-900/60"
                }`}
              >
                Locked · Ctrl+Alt+C to unlock
              </span>
            )}
            {pickerOpen && status.editMode && activeTab === "calendar" && (
              <DateJumpPopover
                viewMode={settings.viewMode}
                now={now}
                firstDayOfWeek={settings.firstDayOfWeek}
                dayOffset={dayOffset}
                weekOffset={weekOffset}
                monthOffset={monthOffset}
                textTheme={settings.textTheme}
                onSelectDayOffset={setDayOffset}
                onSelectWeekOffset={setWeekOffset}
                onSelectMonthOffset={setMonthOffset}
                onClose={() => setPickerOpen(false)}
              />
            )}
          </div>

          {status.editMode && (
            <>
              <div className="order-3 w-full @[760px]:order-none @[760px]:w-auto @[760px]:ml-auto flex items-center justify-between @[760px]:justify-end gap-1.5 @[760px]:gap-2">
                {activeTab === "calendar" && (
                  <>
                    <div className="flex items-center gap-0.5 @[760px]:gap-1">
                      <button
                        type="button"
                        onClick={resetToday}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 @[760px]:px-2.5 py-1 text-xs font-medium transition-colors ${
                          isAtCurrentRange
                            ? isLight
                              ? "border-white/10 bg-white/[0.04] text-white/65 hover:bg-white/10 hover:text-white"
                              : "border-slate-900/10 bg-slate-900/[0.04] text-slate-900/65 hover:bg-slate-900/10 hover:text-slate-950"
                            : "border-sky-400/50 bg-sky-400/15 text-sky-300 hover:bg-sky-400/25"
                        }`}
                        title="Reset to current date, time & zoom"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span className="hidden @[760px]:inline">Reset</span>
                      </button>
                      <div className="inline-flex items-center">
                        <button
                          type="button"
                          onClick={() => stepRange(-1)}
                          className={`rounded-lg p-1.5 transition-colors ${
                            isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"
                          }`}
                          title={`Previous ${stepUnitLabel}`}
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => stepRange(1)}
                          className={`rounded-lg p-1.5 transition-colors ${
                            isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"
                          }`}
                          title={`Next ${stepUnitLabel}`}
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div
                      className={`inline-flex rounded-lg border p-0.5 text-xs ${
                        isLight
                          ? "border-white/15 bg-white/5"
                          : "border-slate-900/15 bg-slate-900/5"
                      }`}
                    >
                      {(
                        [
                          ["day", "Day"],
                          ["week", "Week"],
                          ["month", "Month"],
                        ] as [CalendarView, string][]
                      ).map(([mode, label]) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setSettings((prev) => ({ ...prev, viewMode: mode }))}
                          className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                            settings.viewMode === mode
                              ? "bg-sky-400 text-slate-950 font-semibold"
                              : isLight
                              ? "text-white/70 hover:text-white"
                              : "text-slate-900/70 hover:text-slate-950"
                          }`}
                        >
                          <span className="hidden @[560px]:inline">{label}</span>
                          <span className="@[560px]:hidden">{label[0]}</span>
                        </button>
                      ))}
                    </div>

                    <div className="hidden @[760px]:block h-4 w-px bg-current opacity-15" />
                  </>
                )}

                <div className="flex items-center gap-1 @[760px]:gap-2">
                  {authStatus.signedIn ? (
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={() => handleSyncNow().catch(() => {})}
                      className={`rounded-lg p-1.5 transition-colors ${
                        isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"
                      }`}
                      title="Sync Google Calendar"
                    >
                      <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      className={`rounded-lg px-2 @[760px]:px-2.5 py-1 text-xs font-medium transition-colors ${
                        isLight
                          ? "border border-white/15 bg-white/5 hover:bg-white/15"
                          : "border border-slate-900/15 bg-slate-900/5 hover:bg-slate-900/15"
                      }`}
                      title="Connect Google Calendar (optional)"
                    >
                      <span className="hidden @[760px]:inline">Connect Google</span>
                      <span className="@[760px]:hidden">Google</span>
                    </button>
                  )}

                  {activeTab === "calendar" && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingEvent(null);
                        setModalDate(toIsoDate(now));
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-400 px-2 @[680px]:px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-sky-300"
                      title="Create event"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span className="hidden @[680px]:inline">Event</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setSettingsOpen(true);
                    }}
                    className={`rounded-lg p-1.5 transition-colors ${
                      isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"
                    }`}
                    title="Settings"
                  >
                    <Settings className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Standalone Main Tab Switcher: Calendar | Tasks */}
              <div
                className={`inline-flex shrink-0 rounded-xl border p-0.5 text-xs @[680px]:text-[13px] ${
                  isLight
                    ? "border-white/15 bg-white/5"
                    : "border-slate-900/15 bg-slate-900/5"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveTab("calendar")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition-colors ${
                    activeTab === "calendar"
                      ? "bg-sky-400 text-slate-950 font-semibold shadow-xs"
                      : isLight
                      ? "text-white/70 hover:text-white"
                      : "text-slate-900/70 hover:text-slate-950"
                  }`}
                  title="Calendar"
                >
                  <CalendarDays className="h-4 w-4" />
                  <span className="hidden @[560px]:inline">Calendar</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPickerOpen(false);
                    setActiveTab("tasks");
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition-colors ${
                    activeTab === "tasks"
                      ? "bg-sky-400 text-slate-950 font-semibold shadow-xs"
                      : isLight
                      ? "text-white/70 hover:text-white"
                      : "text-slate-900/70 hover:text-slate-950"
                  }`}
                  title="Tasks"
                >
                  <CheckSquare className="h-4 w-4" />
                  <span className="hidden @[560px]:inline">Tasks</span>
                  {pendingTaskCount > 0 && (
                    <span
                      className={`rounded-full px-1.5 text-[10px] font-bold leading-tight ${
                        activeTab === "tasks"
                          ? "bg-slate-950/20 text-slate-950"
                          : "bg-sky-400/25 text-sky-300"
                      }`}
                    >
                      {pendingTaskCount > 9 ? "9+" : pendingTaskCount}
                    </span>
                  )}
                </button>
              </div>

              <button
                ref={lockBtnRef}
                type="button"
                onClick={() => {
                  const r = lockBtnRef.current?.getBoundingClientRect();
                  invoke("set_edit_mode", {
                    editMode: false,
                    lockTop: r?.top,
                    lockRight: r ? window.innerWidth - r.right : undefined,
                  }).catch(() => {});
                }}
                className={`inline-flex items-center gap-1 rounded-lg px-2 @[640px]:px-2.5 py-1 text-xs font-medium transition-colors ${
                  isLight
                    ? "bg-white/10 hover:bg-white/20"
                    : "bg-slate-900/10 hover:bg-slate-900/20"
                }`}
                title="Temporarily make calendar click-through (Ctrl+Alt+C to unlock)"
              >
                <Lock className="h-3 w-3" />
                <span className="hidden @[640px]:inline">Lock</span>
              </button>
            </>
          )}
        </header>

        {/* Google Calendar-style Day / Week / Month / Tasks View */}
        <div className="relative flex flex-1 min-h-0">
          {activeTab === "tasks" ? (
            <TasksBoard
              tasks={tasks}
              taskLists={taskLists}
              accounts={authStatus.accounts}
              signedIn={authStatus.signedIn}
              syncError={tasksError}
              syncing={syncing}
              editMode={status.editMode}
              textTheme={settings.textTheme}
              onCreateTask={handleCreateTask}
              onToggleTask={handleToggleTask}
              onDeleteTask={handleDeleteTask}
              onSyncTasks={handleSyncTasks}
            />
          ) : settings.viewMode === "month" ? (
            <MonthGrid
              cells={cells}
              eventsByDate={eventsByDate}
              calendars={calendars}
              accounts={authStatus.accounts}
              now={now}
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
              onScrollWeeks={(delta) => setMonthOffset((m) => m + delta)}
            />
          ) : (
            <TimeGrid
              cells={cells}
              eventsByDate={eventsByDate}
              tasksByDate={tasksByDate}
              calendars={calendars}
              taskLists={taskLists}
              accounts={authStatus.accounts}
              now={now}
              hourHeight={settings.hourHeight ?? 48}
              scrollNonce={scrollNonce}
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
              onToggleTask={(task) => {
                handleToggleTask(task).catch(() => {});
              }}
            />
          )}

          {/* Floating Bottom-Right Timebar Zoom Pill */}
          {status.editMode && activeTab === "calendar" && settings.viewMode !== "month" && (
            <div
              className={`absolute bottom-3 right-4 z-30 inline-flex items-center gap-0.5 rounded-xl border p-1 shadow-lg backdrop-blur-md opacity-75 transition-opacity hover:opacity-100 ${
                isLight
                  ? "border-white/15 bg-slate-900/80 text-white"
                  : "border-slate-900/15 bg-white/85 text-slate-900"
              }`}
            >
              <button
                type="button"
                disabled={(settings.hourHeight ?? 48) <= 24}
                onClick={() => adjustZoom(-8)}
                className={`rounded-lg p-1.5 transition-colors disabled:opacity-35 ${
                  isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"
                }`}
                title="Zoom out (Ctrl + -)"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={(settings.hourHeight ?? 48) >= 84}
                onClick={() => adjustZoom(8)}
                className={`rounded-lg p-1.5 transition-colors disabled:opacity-35 ${
                  isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10"
                }`}
                title="Zoom in (Ctrl + +)"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {settingsOpen && (
          <SettingsDrawer
            settings={settings}
            monitors={monitors}
            status={status}
            authStatus={authStatus}
            calendars={calendars}
            lastSyncAt={lastSyncAt}
            syncing={syncing}
            onUpdate={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
            onResetLayout={animateResetLayout}
            onSelectMonitor={(index) =>
              invoke("set_target_monitor", {
                monitorIndex: index,
                respectTaskbar: settings.respectTaskbar,
              }).catch(() => {})
            }
            onReattach={() => invoke("reattach_wallpaper").catch(() => {})}
            onSaveOAuth={async (clientId, clientSecret) => {
              const updated = await invoke<AuthStatus>("save_oauth_credentials", {
                clientId,
                clientSecret: clientSecret ?? null,
              });
              setAuthStatus(updated);
            }}
            onGoogleSignIn={async () => {
              await invoke("start_google_signin");
              await refreshData();
              showToast("Google Calendar connected.", "success");
            }}
            onCancelGoogleSignIn={async () => {
              await invoke("cancel_google_signin");
            }}
            onGoogleSignOut={async () => {
              await invoke("sign_out_google");
              await refreshData();
              showToast("Signed out of Google Calendar.", "info");
            }}
            onSignOutAccount={async (accountId) => {
              await invoke("sign_out_account", { accountId });
              await refreshData();
              showToast("Signed out of Google account.", "info");
            }}
            onNotify={showToast}
            onSyncNow={handleSyncNow}
            onToggleCalendar={async (calendarId, selected) => {
              await invoke("set_calendar_selected", { calendarId, selected });
              await refreshData();
            }}
            onClose={() => setSettingsOpen(false)}
          />
        )}
      </div>

      {modalDate && (
        <EventModal
          initialDate={modalDate}
          existingEvent={editingEvent}
          calendars={calendars}
          accounts={authStatus.accounts}
          onSave={handleSaveEvent}
          onDelete={handleDeleteEvent}
          onClose={() => {
            setModalDate(null);
            setEditingEvent(null);
          }}
        />
      )}

      {toast && (
        <div
          className={`fixed bottom-6 right-6 z-[60] flex max-w-sm items-center gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-2xl backdrop-blur-md ${
            toast.kind === "error"
              ? "border-rose-400/35 bg-rose-950/90 text-rose-100"
              : toast.kind === "success"
                ? "border-emerald-400/35 bg-emerald-950/90 text-emerald-100"
                : "border-white/20 bg-slate-900/90 text-white"
          }`}
        >
          <span className="leading-snug">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-white/60 hover:text-white"
          >
            ×
          </button>
        </div>
      )}

      {/* Edge & Corner Resize Handles (Unlocked Mode) */}
      {status.editMode && (
        <>
          <div
            onPointerDown={(e) => startWindowDrag("n", e)}
            className="fixed inset-x-3 top-0 z-40 h-1.5 cursor-ns-resize"
          />
          <div
            onPointerDown={(e) => startWindowDrag("s", e)}
            className="fixed inset-x-3 bottom-0 z-40 h-1.5 cursor-ns-resize"
          />
          <div
            onPointerDown={(e) => startWindowDrag("w", e)}
            className="fixed inset-y-3 left-0 z-40 w-1.5 cursor-ew-resize"
          />
          <div
            onPointerDown={(e) => startWindowDrag("e", e)}
            className="fixed inset-y-3 right-0 z-40 w-1.5 cursor-ew-resize"
          />
          <div
            onPointerDown={(e) => startWindowDrag("nw", e)}
            className="fixed top-0 left-0 z-40 h-3 w-3 cursor-nwse-resize"
          />
          <div
            onPointerDown={(e) => startWindowDrag("ne", e)}
            className="fixed top-0 right-0 z-40 h-3 w-3 cursor-nesw-resize"
          />
          <div
            onPointerDown={(e) => startWindowDrag("sw", e)}
            className="fixed bottom-0 left-0 z-40 h-3 w-3 cursor-nesw-resize"
          />
          <div
            onPointerDown={(e) => startWindowDrag("se", e)}
            className="fixed bottom-0 right-0 z-40 h-3 w-3 cursor-nwse-resize"
          />
        </>
      )}
    </div>
  );
}
