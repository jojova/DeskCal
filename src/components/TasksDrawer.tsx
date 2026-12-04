import React, { useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, Circle, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { AccountInfo, TaskInput, TaskItem, TaskListInfo } from "../types/calendar";
import { toIsoDate } from "../utils/calendar";
import { AccountAvatar } from "./AccountAvatar";

interface TasksDrawerProps {
  tasks: TaskItem[];
  taskLists: TaskListInfo[];
  accounts?: AccountInfo[];
  signedIn: boolean;
  syncError: string | null;
  syncing: boolean;
  onCreateTask: (input: TaskInput) => Promise<void>;
  onToggleTask: (task: TaskItem) => Promise<void>;
  onDeleteTask: (task: TaskItem) => Promise<void>;
  onSyncTasks: () => Promise<void>;
  onClose: () => void;
}

export const TasksDrawer: React.FC<TasksDrawerProps> = ({
  tasks,
  taskLists,
  accounts = [],
  signedIn,
  syncError,
  syncing,
  onCreateTask,
  onToggleTask,
  onDeleteTask,
  onSyncTasks,
  onClose,
}) => {
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [selectedListId, setSelectedListId] = useState(
    () => taskLists[0]?.id ?? "local"
  );
  const [showCompleted, setShowCompleted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [listMenuOpen, setListMenuOpen] = useState(false);
  const listMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!listMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (listMenuRef.current && !listMenuRef.current.contains(e.target as Node)) {
        setListMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [listMenuOpen]);

  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const listById = new Map(taskLists.map((l) => [l.id, l]));
  const showAccountAvatars = accounts.length > 1;

  const todayIso = toIsoDate(new Date());
  const pending = tasks.filter((t) => !t.completed);
  const completed = tasks.filter((t) => t.completed);

  const effectiveListId =
    signedIn && taskLists.some((l) => l.id === selectedListId)
      ? selectedListId
      : taskLists[0]?.id ?? "local";

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      await onCreateTask({
        taskListId: effectiveListId,
        title: title.trim(),
        dueDate: dueDate || undefined,
      });
      setTitle("");
      setDueDate("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="absolute inset-0 z-50 flex justify-end rounded-2xl overflow-hidden bg-black/40 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-[340px] flex-col border-l border-white/15 bg-slate-900/95 p-4 text-white shadow-2xl"
      >
        <div className="flex items-center justify-between mb-3.5">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold tracking-wide">Tasks</h2>
            <span className="rounded-full bg-sky-400/20 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
              {pending.length}
            </span>
          </div>
          <div className="flex items-center gap-1">
            {signedIn && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => onSyncTasks().catch(() => {})}
                className="rounded-lg p-1 text-white/60 hover:bg-white/10 hover:text-white disabled:opacity-40"
                title="Sync Google Tasks"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-white/60 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {syncError && (
          <div className="mb-3 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-[11px] text-amber-200 leading-snug">
            {syncError}
          </div>
        )}

        {/* Quick Add Task */}
        <form
          onSubmit={handleAdd}
          className="mb-3 rounded-xl border border-white/10 bg-white/[0.04] p-2.5 space-y-2"
        >
          <div className="flex gap-1.5">
            <input
              type="text"
              placeholder="Add a task..."
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="flex-1 min-w-0 rounded-lg border border-white/15 bg-slate-950/60 px-2.5 py-1.5 text-xs text-white placeholder-white/40 outline-none focus:border-sky-400"
            />
            <button
              type="submit"
              disabled={!title.trim() || busy}
              className="inline-flex items-center justify-center rounded-lg bg-sky-400 px-2.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-300 disabled:opacity-40"
              title="Add task"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-2 text-[11px]">
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="rounded-md border border-white/15 bg-slate-950/60 px-2 py-1 text-[11px] text-white/80 outline-none focus:border-sky-400"
            />
            {taskLists.length > 1 && (
              <div ref={listMenuRef} className="relative flex-1 min-w-0">
                {(() => {
                  const selectedList =
                    taskLists.find((l) => l.id === effectiveListId) ?? taskLists[0];
                  const selectedAcc = selectedList
                    ? accountById.get(selectedList.accountId)
                    : undefined;
                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => setListMenuOpen((v) => !v)}
                        className="flex w-full items-center justify-between gap-1.5 rounded-md border border-white/15 bg-slate-800 px-2 py-1 text-[11px] text-white/90 hover:bg-slate-700/80 outline-none focus:border-sky-400"
                        title={selectedAcc?.email}
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          {showAccountAvatars && <AccountAvatar account={selectedAcc} size="xs" />}
                          <span className="truncate">{selectedList?.title ?? "Local"}</span>
                        </span>
                        <ChevronDown className="h-3 w-3 shrink-0 text-white/50" />
                      </button>

                      {listMenuOpen && (
                        <div className="absolute right-0 top-full z-20 mt-1 w-full min-w-[180px] rounded-xl border border-white/15 bg-slate-900/95 p-1 shadow-2xl backdrop-blur-md">
                          {taskLists.map((l) => {
                            const acc = accountById.get(l.accountId);
                            const isSelected = l.id === effectiveListId;
                            return (
                              <button
                                key={l.id}
                                type="button"
                                onClick={() => {
                                  setSelectedListId(l.id);
                                  setListMenuOpen(false);
                                }}
                                title={acc?.email}
                                className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] transition-colors ${
                                  isSelected
                                    ? "bg-sky-400/20 text-sky-200"
                                    : "text-white/85 hover:bg-white/10"
                                }`}
                              >
                                {showAccountAvatars && <AccountAvatar account={acc} size="sm" />}
                                <span className="flex-1 truncate font-medium">{l.title}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}
          </div>
        </form>

        {/* Task List */}
        <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5">
          {pending.length === 0 ? (
            <p className="py-6 text-center text-xs text-white/45">
              No pending tasks.
            </p>
          ) : (
            pending.map((task) => {
              const isOverdue = Boolean(task.dueDate && task.dueDate < todayIso);
              const isDueToday = task.dueDate === todayIso;
              const taskList = listById.get(task.taskListId);
              const taskAcc = taskList ? accountById.get(taskList.accountId) : undefined;
              return (
                <div
                  key={`${task.taskListId}-${task.id}`}
                  className="group flex items-start gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-2 hover:bg-white/[0.08] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onToggleTask(task).catch(() => {})}
                    className="mt-0.5 shrink-0 text-white/55 hover:text-sky-400"
                    title="Mark complete"
                  >
                    <Circle className="h-4 w-4" />
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-medium text-white/95 leading-snug break-words">
                      {task.title}
                    </div>
                    {task.dueDate && (
                      <div
                        className={`mt-0.5 text-[10px] font-medium ${
                          isOverdue
                            ? "text-rose-400"
                            : isDueToday
                            ? "text-sky-400"
                            : "text-white/50"
                        }`}
                      >
                        {isDueToday ? "Due today" : task.dueDate}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1 pt-0.5">
                    {showAccountAvatars && taskAcc && (
                      <AccountAvatar account={taskAcc} size="xs" />
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteTask(task).catch(() => {})}
                      className="opacity-0 group-hover:opacity-100 rounded p-1 text-white/45 hover:bg-rose-500/20 hover:text-rose-300 transition-opacity"
                      title="Delete task"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}

          {completed.length > 0 && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setShowCompleted((v) => !v)}
                className="flex w-full items-center justify-between rounded-lg px-2 py-1 text-[11px] font-semibold text-white/50 hover:bg-white/5 hover:text-white/80"
              >
                <span>Completed ({completed.length})</span>
                <span>{showCompleted ? "Hide" : "Show"}</span>
              </button>
              {showCompleted && (
                <div className="mt-1 space-y-1">
                  {completed.map((task) => {
                    const taskList = listById.get(task.taskListId);
                    const taskAcc = taskList ? accountById.get(taskList.accountId) : undefined;
                    return (
                      <div
                        key={`${task.taskListId}-${task.id}`}
                        className="group flex items-start gap-2 rounded-xl px-2.5 py-1.5 opacity-60 hover:bg-white/5"
                      >
                        <button
                          type="button"
                          onClick={() => onToggleTask(task).catch(() => {})}
                          className="mt-0.5 shrink-0 text-sky-400"
                          title="Mark incomplete"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                        </button>
                        <span className="flex-1 min-w-0 text-xs line-through text-white/70 break-words">
                          {task.title}
                        </span>
                        <div className="flex shrink-0 items-center gap-1 pt-0.5">
                          {showAccountAvatars && taskAcc && (
                            <AccountAvatar account={taskAcc} size="xs" />
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteTask(task).catch(() => {})}
                            className="opacity-0 group-hover:opacity-100 rounded p-1 text-white/45 hover:text-rose-300"
                            title="Delete task"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
