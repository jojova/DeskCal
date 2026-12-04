import React, { useMemo, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  ListChecks,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { AccountInfo, TaskInput, TaskItem, TaskListInfo } from "../types/calendar";
import { toIsoDate } from "../utils/calendar";
import { AccountAvatar } from "./AccountAvatar";

interface TasksBoardProps {
  tasks: TaskItem[];
  taskLists: TaskListInfo[];
  accounts?: AccountInfo[];
  signedIn: boolean;
  syncError: string | null;
  syncing: boolean;
  editMode: boolean;
  textTheme: "light" | "dark";
  onCreateTask: (input: TaskInput) => Promise<void>;
  onToggleTask: (task: TaskItem) => Promise<void>;
  onDeleteTask: (task: TaskItem) => Promise<void>;
  onSyncTasks: () => Promise<void>;
}

function formatDueBadge(dueDate: string, todayIso: string): { label: string; tone: "overdue" | "today" | "upcoming" } {
  if (dueDate === todayIso) return { label: "Today", tone: "today" };
  if (dueDate < todayIso) return { label: dueDate, tone: "overdue" };
  const [y, m, d] = dueDate.split("-").map(Number);
  if (!y || !m || !d) return { label: dueDate, tone: "upcoming" };
  const dt = new Date(y, m - 1, d);
  const label = dt.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  return { label, tone: "upcoming" };
}

export const TasksBoard: React.FC<TasksBoardProps> = ({
  tasks,
  taskLists,
  accounts = [],
  signedIn,
  syncError,
  syncing,
  editMode,
  textTheme,
  onCreateTask,
  onToggleTask,
  onDeleteTask,
  onSyncTasks,
}) => {
  const isLight = textTheme === "light";
  const todayIso = toIsoDate(new Date());

  const [filterMode, setFilterMode] = useState<"all" | "today">("all");
  const [hiddenListIds, setHiddenListIds] = useState<Record<string, boolean>>({});
  const [addingListId, setAddingListId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftDue, setDraftDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [expandedCompleted, setExpandedCompleted] = useState<Record<string, boolean>>({});

  const accountById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  );

  // Ensure there's always at least a local list if user isn't signed in or has no lists yet
  const effectiveLists: TaskListInfo[] = useMemo(() => {
    const hasLocalTasks = tasks.some((t) => t.taskListId === "local");
    if (taskLists.length === 0) {
      return [{ id: "local", accountId: "local", title: "My Tasks", selected: true }];
    }
    if (hasLocalTasks && !taskLists.some((l) => l.id === "local")) {
      return [...taskLists, { id: "local", accountId: "local", title: "Local Tasks", selected: true }];
    }
    return taskLists;
  }, [taskLists, tasks]);

  const visibleLists = useMemo(
    () => effectiveLists.filter((l) => !hiddenListIds[l.id]),
    [effectiveLists, hiddenListIds]
  );

  const tasksByList = useMemo(() => {
    const map = new Map<string, TaskItem[]>();
    for (const t of tasks) {
      const arr = map.get(t.taskListId) ?? [];
      arr.push(t);
      map.set(t.taskListId, arr);
    }
    return map;
  }, [tasks]);

  const todayOrOverdueTasks = useMemo(
    () => tasks.filter((t) => !t.completed && t.dueDate && t.dueDate <= todayIso),
    [tasks, todayIso]
  );

  const toggleListVisible = (listId: string) => {
    setHiddenListIds((prev) => ({ ...prev, [listId]: !prev[listId] }));
  };

  const startAddingTo = (listId: string) => {
    setAddingListId(listId);
    setDraftTitle("");
    setDraftDue(filterMode === "today" ? todayIso : "");
  };

  const handleSubmitAdd = async (e: React.FormEvent, listId: string) => {
    e.preventDefault();
    if (!draftTitle.trim() || busy) return;
    setBusy(true);
    try {
      await onCreateTask({
        taskListId: listId,
        title: draftTitle.trim(),
        dueDate: draftDue || undefined,
      });
      setDraftTitle("");
      setDraftDue("");
      setAddingListId(null);
    } finally {
      setBusy(false);
    }
  };

  const borderColor = isLight ? "border-white/10" : "border-slate-900/15";
  const cardBg = isLight
    ? "border-white/12 bg-slate-950/55 text-white"
    : "border-slate-900/12 bg-white/75 text-slate-900";
  const mutedText = isLight ? "text-white/55" : "text-slate-900/55";
  const hoverBg = isLight ? "hover:bg-white/10" : "hover:bg-slate-900/10";
  const inputCls = isLight
    ? "border-white/15 bg-slate-950/70 text-white placeholder-white/40"
    : "border-slate-900/15 bg-white/90 text-slate-900 placeholder-slate-400";

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden">
      {/* Left Navigation Sidebar (Google Tasks-style) */}
      <aside
        className={`hidden @[560px]:flex w-44 @[760px]:w-56 shrink-0 flex-col border-r ${borderColor} p-3 gap-3 overflow-y-auto`}
      >
        {editMode && (
          <button
            type="button"
            onClick={() => {
              const firstList = visibleLists[0] ?? effectiveLists[0];
              if (firstList) {
                setFilterMode("all");
                startAddingTo(firstList.id);
              }
            }}
            className={`inline-flex items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold shadow-sm transition-colors ${
              isLight
                ? "bg-sky-400 text-slate-950 hover:bg-sky-300"
                : "bg-sky-500 text-white hover:bg-sky-400"
            }`}
          >
            <Plus className="h-4 w-4" />
            Create
          </button>
        )}

        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => setFilterMode("all")}
            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
              filterMode === "all"
                ? isLight
                  ? "bg-sky-400/20 text-sky-300"
                  : "bg-sky-500/15 text-sky-700"
                : `${hoverBg} ${isLight ? "text-white/80" : "text-slate-800"}`
            }`}
          >
            <ListChecks className="h-3.5 w-3.5 shrink-0" />
            <span className="flex-1 text-left">All tasks</span>
            <span className={`text-[10px] tabular-nums ${mutedText}`}>
              {tasks.filter((t) => !t.completed).length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setFilterMode("today")}
            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
              filterMode === "today"
                ? isLight
                  ? "bg-sky-400/20 text-sky-300"
                  : "bg-sky-500/15 text-sky-700"
                : `${hoverBg} ${isLight ? "text-white/80" : "text-slate-800"}`
            }`}
          >
            <Calendar className="h-3.5 w-3.5 shrink-0" />
            <span className="flex-1 text-left">Today & Overdue</span>
            {todayOrOverdueTasks.length > 0 && (
              <span className={`text-[10px] tabular-nums ${mutedText}`}>
                {todayOrOverdueTasks.length}
              </span>
            )}
          </button>
        </div>

        <div className={`border-t ${borderColor} pt-2.5 space-y-2`}>
          <div className="flex items-center justify-between px-1.5">
            <span className={`text-[10px] font-semibold uppercase tracking-wider ${mutedText}`}>
              Lists
            </span>
            {signedIn && editMode && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => onSyncTasks().catch(() => {})}
                className={`rounded p-1 ${mutedText} ${hoverBg} disabled:opacity-40`}
                title="Sync Google Tasks"
              >
                <RefreshCw className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`} />
              </button>
            )}
          </div>

          {accounts.length > 1 ? (
            <div className="space-y-2.5">
              {accounts.map((acc) => {
                const accLists = effectiveLists.filter((l) => l.accountId === acc.id);
                if (accLists.length === 0) return null;
                return (
                  <div key={acc.id} className="space-y-0.5">
                    <div className="flex items-center gap-1.5 px-1.5 py-0.5">
                      <AccountAvatar account={acc} size="xs" />
                      <span className={`truncate text-[10px] font-medium ${mutedText}`}>
                        {acc.email}
                      </span>
                    </div>
                    {accLists.map((l) => {
                      const pendingCount = (tasksByList.get(l.id) ?? []).filter(
                        (t) => !t.completed
                      ).length;
                      return (
                        <label
                          key={l.id}
                          className={`flex items-center gap-2 rounded-lg px-2 py-1 text-xs cursor-pointer ${hoverBg}`}
                        >
                          <input
                            type="checkbox"
                            checked={!hiddenListIds[l.id]}
                            onChange={() => {
                              setFilterMode("all");
                              toggleListVisible(l.id);
                            }}
                            className="accent-sky-400"
                          />
                          <span className="flex-1 truncate">{l.title}</span>
                          {pendingCount > 0 && (
                            <span className={`text-[10px] tabular-nums ${mutedText}`}>
                              {pendingCount}
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-0.5">
              {effectiveLists.map((l) => {
                const pendingCount = (tasksByList.get(l.id) ?? []).filter(
                  (t) => !t.completed
                ).length;
                return (
                  <label
                    key={l.id}
                    className={`flex items-center gap-2 rounded-lg px-2 py-1 text-xs cursor-pointer ${hoverBg}`}
                  >
                    <input
                      type="checkbox"
                      checked={!hiddenListIds[l.id]}
                      onChange={() => {
                        setFilterMode("all");
                        toggleListVisible(l.id);
                      }}
                      className="accent-sky-400"
                    />
                    <span className="flex-1 truncate">{l.title}</span>
                    {pendingCount > 0 && (
                      <span className={`text-[10px] tabular-nums ${mutedText}`}>
                        {pendingCount}
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* Main Board Area */}
      <div className="flex flex-1 min-w-0 flex-col overflow-hidden p-3 @[640px]:p-4 gap-3">
        {syncError && (
          <div className="shrink-0 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200 leading-snug">
            {syncError}
          </div>
        )}

        {filterMode === "today" ? (
          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className={`mx-auto max-w-xl rounded-2xl border backdrop-blur-md p-3.5 ${cardBg}`}>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold">Today & Overdue</h3>
                <span className={`text-xs tabular-nums ${mutedText}`}>
                  {todayOrOverdueTasks.length}
                </span>
              </div>
              {todayOrOverdueTasks.length === 0 ? (
                <p className={`py-8 text-center text-xs ${mutedText}`}>
                  Nothing due today. You're all caught up!
                </p>
              ) : (
                <div className="space-y-1">
                  {todayOrOverdueTasks.map((task) => {
                    const list = effectiveLists.find((l) => l.id === task.taskListId);
                    const acc = list ? accountById.get(list.accountId) : undefined;
                    const badge = task.dueDate ? formatDueBadge(task.dueDate, todayIso) : null;
                    return (
                      <div
                        key={`${task.taskListId}-${task.id}`}
                        className={`group flex items-start gap-2.5 rounded-xl px-2.5 py-2 transition-colors ${hoverBg}`}
                      >
                        <button
                          type="button"
                          onClick={() => editMode && onToggleTask(task).catch(() => {})}
                          className={`mt-0.5 shrink-0 ${mutedText} hover:text-sky-400`}
                          title="Mark complete"
                        >
                          <Circle className="h-4 w-4" />
                        </button>
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-medium leading-snug break-words">
                            {task.title}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            {badge && (
                              <span
                                className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                                  badge.tone === "overdue"
                                    ? "bg-rose-500/20 text-rose-300"
                                    : "bg-sky-400/20 text-sky-300"
                                }`}
                              >
                                {badge.label}
                              </span>
                            )}
                            {list && (
                              <span className={`text-[10px] ${mutedText}`}>{list.title}</span>
                            )}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1 pt-0.5">
                          {accounts.length > 1 && acc && (
                            <AccountAvatar account={acc} size="xs" />
                          )}
                          {editMode && (
                            <button
                              type="button"
                              onClick={() => onDeleteTask(task).catch(() => {})}
                              className="opacity-0 group-hover:opacity-100 rounded p-1 text-white/45 hover:bg-rose-500/20 hover:text-rose-300 transition-opacity"
                              title="Delete task"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-1 min-h-0 items-start gap-3.5 overflow-x-auto pb-1">
            {visibleLists.length === 0 ? (
              <div className={`m-auto text-xs ${mutedText}`}>
                No lists selected. Check a list in the sidebar to display it.
              </div>
            ) : (
              visibleLists.map((list) => {
                const listTasks = tasksByList.get(list.id) ?? [];
                const pending = listTasks.filter((t) => !t.completed);
                const completed = listTasks.filter((t) => t.completed);
                const acc = accountById.get(list.accountId);
                const isAddingHere = addingListId === list.id;
                const isCompletedOpen = Boolean(expandedCompleted[list.id]);

                return (
                  <section
                    key={list.id}
                    className={`flex w-72 @[860px]:w-80 shrink-0 max-h-full flex-col rounded-2xl border backdrop-blur-md ${cardBg}`}
                  >
                    {/* Card Header */}
                    <div className="flex items-center justify-between gap-2 px-3.5 pt-3 pb-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {accounts.length > 1 && acc && (
                          <AccountAvatar account={acc} size="sm" />
                        )}
                        <h3 className="truncate text-sm font-semibold tracking-tight">
                          {list.title}
                        </h3>
                      </div>
                      <span className={`text-xs font-medium tabular-nums ${mutedText}`}>
                        {pending.length}
                      </span>
                    </div>

                    {/* Inline "Add a task" */}
                    {editMode && (
                      <div className="px-2.5 pb-2">
                        {isAddingHere ? (
                          <form
                            onSubmit={(e) => handleSubmitAdd(e, list.id)}
                            className={`rounded-xl border ${borderColor} p-2 space-y-2`}
                          >
                            <input
                              type="text"
                              autoFocus
                              placeholder="Title"
                              value={draftTitle}
                              onChange={(e) => setDraftTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") setAddingListId(null);
                              }}
                              className={`w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none focus:border-sky-400 ${inputCls}`}
                            />
                            <div className="flex items-center gap-2">
                              <input
                                type="date"
                                value={draftDue}
                                onChange={(e) => setDraftDue(e.target.value)}
                                className={`flex-1 min-w-0 rounded-lg border px-2 py-1 text-[11px] outline-none focus:border-sky-400 ${inputCls}`}
                              />
                              <button
                                type="button"
                                onClick={() => setAddingListId(null)}
                                className={`rounded-lg px-2 py-1 text-[11px] ${mutedText} ${hoverBg}`}
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                disabled={!draftTitle.trim() || busy}
                                className="rounded-lg bg-sky-400 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-sky-300 disabled:opacity-40"
                              >
                                Save
                              </button>
                            </div>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startAddingTo(list.id)}
                            className={`flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-xs font-medium text-sky-400 transition-colors ${hoverBg}`}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add a task
                          </button>
                        )}
                      </div>
                    )}

                    {/* Pending Tasks */}
                    <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-2 space-y-0.5">
                      {pending.length === 0 ? (
                        <p className={`py-6 text-center text-xs ${mutedText}`}>
                          No tasks yet
                        </p>
                      ) : (
                        pending.map((task) => {
                          const badge = task.dueDate
                            ? formatDueBadge(task.dueDate, todayIso)
                            : null;
                          return (
                            <div
                              key={`${task.taskListId}-${task.id}`}
                              className={`group flex items-start gap-2.5 rounded-xl px-2 py-1.5 transition-colors ${hoverBg}`}
                            >
                              <button
                                type="button"
                                onClick={() => editMode && onToggleTask(task).catch(() => {})}
                                className={`mt-0.5 shrink-0 ${mutedText} hover:text-sky-400`}
                                title="Mark complete"
                              >
                                <Circle className="h-4 w-4" />
                              </button>
                              <div className="flex-1 min-w-0">
                                <div className="text-xs leading-snug break-words">
                                  {task.title}
                                </div>
                                {task.notes && (
                                  <div className={`mt-0.5 text-[11px] line-clamp-2 ${mutedText}`}>
                                    {task.notes}
                                  </div>
                                )}
                                {badge && (
                                  <span
                                    className={`mt-1 inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${
                                      badge.tone === "overdue"
                                        ? "border-rose-400/30 bg-rose-500/15 text-rose-300"
                                        : badge.tone === "today"
                                        ? "border-sky-400/30 bg-sky-400/15 text-sky-300"
                                        : `${borderColor} ${mutedText}`
                                    }`}
                                  >
                                    {badge.label}
                                  </span>
                                )}
                              </div>
                              {editMode && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteTask(task).catch(() => {})}
                                  className="opacity-0 group-hover:opacity-100 shrink-0 rounded p-1 text-white/45 hover:bg-rose-500/20 hover:text-rose-300 transition-opacity"
                                  title="Delete task"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* Completed Section */}
                    {completed.length > 0 && (
                      <div className={`border-t ${borderColor} px-2 py-1.5`}>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedCompleted((prev) => ({
                              ...prev,
                              [list.id]: !prev[list.id],
                            }))
                          }
                          className={`flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium ${mutedText} ${hoverBg}`}
                        >
                          {isCompletedOpen ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                          <span>Completed ({completed.length})</span>
                        </button>
                        {isCompletedOpen && (
                          <div className="mt-1 max-h-40 overflow-y-auto space-y-0.5">
                            {completed.map((task) => (
                              <div
                                key={`${task.taskListId}-${task.id}`}
                                className={`group flex items-start gap-2 rounded-xl px-2 py-1 opacity-65 ${hoverBg}`}
                              >
                                <button
                                  type="button"
                                  onClick={() => editMode && onToggleTask(task).catch(() => {})}
                                  className="mt-0.5 shrink-0 text-sky-400"
                                  title="Mark incomplete"
                                >
                                  <CheckCircle2 className="h-4 w-4" />
                                </button>
                                <span className="flex-1 min-w-0 text-xs line-through break-words">
                                  {task.title}
                                </span>
                                {editMode && (
                                  <button
                                    type="button"
                                    onClick={() => onDeleteTask(task).catch(() => {})}
                                    className="opacity-0 group-hover:opacity-100 shrink-0 rounded p-1 text-white/45 hover:text-rose-300"
                                    title="Delete task"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </section>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
};
