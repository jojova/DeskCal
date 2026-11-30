import React from "react";
import { RefreshCw, X } from "lucide-react";
import { DeskCalSettings, MonitorInfo, WallpaperStatus } from "../types/calendar";

interface SettingsDrawerProps {
  settings: DeskCalSettings;
  monitors: MonitorInfo[];
  status: WallpaperStatus;
  onUpdate: (patch: Partial<DeskCalSettings>) => void;
  onSelectMonitor: (index: number) => void;
  onReattach: () => void;
  onClose: () => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  settings,
  monitors,
  status,
  onUpdate,
  onSelectMonitor,
  onReattach,
  onClose,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-80 flex-col border-l border-white/15 bg-slate-900/95 p-5 text-white shadow-2xl overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-sm font-semibold tracking-wide">DeskCal Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-white/60 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 text-xs">
          {/* Desktop Attachment Status */}
          <div className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-white/60">Wallpaper Layer</span>
              <span
                className={`font-semibold ${
                  status.attached ? "text-emerald-400" : "text-amber-400"
                }`}
              >
                {status.attached ? "Attached (WorkerW)" : "Fallback Mode"}
              </span>
            </div>
            {status.message && (
              <p className="text-[11px] text-amber-300/90 leading-relaxed">{status.message}</p>
            )}
            <button
              type="button"
              onClick={onReattach}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 py-1.5 text-xs font-medium hover:bg-white/10"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Re-attach to Desktop
            </button>
          </div>

          {/* Safe Margins (to clear desktop icons) */}
          <div className="space-y-2.5">
            <h3 className="font-semibold text-white/80 uppercase tracking-wider text-[10px]">
              Desktop Margins (px)
            </h3>

            {(
              [
                ["leftMargin", "Left (Icon Columns)", 0, 480],
                ["rightMargin", "Right", 0, 240],
                ["topMargin", "Top", 0, 200],
                ["bottomMargin", "Bottom", 0, 200],
              ] as const
            ).map(([key, label, min, max]) => (
              <div key={key} className="space-y-1">
                <div className="flex justify-between text-white/75">
                  <span>{label}</span>
                  <span className="font-mono">{settings[key]}px</span>
                </div>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={4}
                  value={settings[key]}
                  onChange={(e) => onUpdate({ [key]: Number(e.target.value) })}
                  className="w-full accent-sky-400"
                />
              </div>
            ))}
          </div>

          {/* Appearance */}
          <div className="space-y-2.5">
            <h3 className="font-semibold text-white/80 uppercase tracking-wider text-[10px]">
              Appearance
            </h3>

            <div className="space-y-1">
              <div className="flex justify-between text-white/75">
                <span>Backdrop Opacity</span>
                <span className="font-mono">{Math.round(settings.panelOpacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.05}
                max={0.75}
                step={0.05}
                value={settings.panelOpacity}
                onChange={(e) => onUpdate({ panelOpacity: Number(e.target.value) })}
                className="w-full accent-sky-400"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-white/75">Text Contrast</span>
              <div className="inline-flex rounded-lg border border-white/15 p-0.5 bg-white/5">
                {(["light", "dark"] as const).map((theme) => (
                  <button
                    key={theme}
                    type="button"
                    onClick={() => onUpdate({ textTheme: theme })}
                    className={`rounded-md px-2.5 py-1 capitalize ${
                      settings.textTheme === theme
                        ? "bg-sky-400 text-slate-950 font-semibold"
                        : "text-white/70 hover:text-white"
                    }`}
                  >
                    {theme}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-white/75">Week Starts On</span>
              <div className="inline-flex rounded-lg border border-white/15 p-0.5 bg-white/5">
                <button
                  type="button"
                  onClick={() => onUpdate({ firstDayOfWeek: 1 })}
                  className={`rounded-md px-2.5 py-1 ${
                    settings.firstDayOfWeek === 1
                      ? "bg-sky-400 text-slate-950 font-semibold"
                      : "text-white/70 hover:text-white"
                  }`}
                >
                  Mon
                </button>
                <button
                  type="button"
                  onClick={() => onUpdate({ firstDayOfWeek: 0 })}
                  className={`rounded-md px-2.5 py-1 ${
                    settings.firstDayOfWeek === 0
                      ? "bg-sky-400 text-slate-950 font-semibold"
                      : "text-white/70 hover:text-white"
                  }`}
                >
                  Sun
                </button>
              </div>
            </div>
          </div>

          {/* Display / Monitor */}
          {monitors.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-semibold text-white/80 uppercase tracking-wider text-[10px]">
                Target Monitor
              </h3>
              <select
                value={status.activeMonitor}
                onChange={(e) => onSelectMonitor(Number(e.target.value))}
                className="w-full rounded-lg border border-white/15 bg-slate-800 px-3 py-1.5 text-xs text-white outline-none focus:border-sky-400"
              >
                {monitors.map((m) => (
                  <option key={m.index} value={m.index}>
                    {m.name} ({m.width}×{m.height}){m.isPrimary ? " — Primary" : ""}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
