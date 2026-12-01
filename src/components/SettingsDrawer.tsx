import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Calendar, LogIn, LogOut, RefreshCw, Upload, X } from "lucide-react";
import {
  AuthStatus,
  CalendarInfo,
  DeskCalSettings,
  MonitorInfo,
  WallpaperStatus,
} from "../types/calendar";

interface SettingsDrawerProps {
  settings: DeskCalSettings;
  monitors: MonitorInfo[];
  status: WallpaperStatus;
  authStatus: AuthStatus;
  calendars: CalendarInfo[];
  lastSyncAt: string | null;
  syncing: boolean;
  onUpdate: (patch: Partial<DeskCalSettings>) => void;
  onSelectMonitor: (index: number) => void;
  onReattach: () => void;
  onSaveOAuth: (clientId: string, clientSecret?: string) => Promise<void>;
  onGoogleSignIn: () => Promise<void>;
  onCancelGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onToggleCalendar: (calendarId: string, selected: boolean) => Promise<void>;
  onNotify: (message: string, kind?: "info" | "error" | "success") => void;
  onClose: () => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  settings,
  monitors,
  status,
  authStatus,
  calendars,
  lastSyncAt,
  syncing,
  onUpdate,
  onSelectMonitor,
  onReattach,
  onSaveOAuth,
  onGoogleSignIn,
  onCancelGoogleSignIn,
  onGoogleSignOut,
  onSyncNow,
  onToggleCalendar,
  onNotify,
  onClose,
}) => {
  const [clientId, setClientId] = useState(authStatus.clientId ?? "");
  const [clientSecret, setClientSecret] = useState("");
  const [showCustomOAuth, setShowCustomOAuth] = useState(!authStatus.hasClientId);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [launchAtStartup, setLaunchAtStartup] = useState(false);
  const [startupBusy, setStartupBusy] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return;
    }
    invoke<boolean>("get_launch_at_startup")
      .then(setLaunchAtStartup)
      .catch(() => {});
  }, []);

  const handleToggleStartup = async (enabled: boolean) => {
    setStartupBusy(true);
    try {
      await invoke("set_launch_at_startup", { enabled });
      setLaunchAtStartup(enabled);
      onNotify(
        enabled ? "DeskCal will launch at Windows startup." : "Removed DeskCal from Windows startup.",
        "success"
      );
    } catch (err) {
      onNotify(`Failed to update startup setting: ${String(err)}`, "error");
    } finally {
      setStartupBusy(false);
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAuthError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const creds = parsed.installed ?? parsed.web ?? parsed;
      if (!creds.client_id) {
        setAuthError("Could not find 'client_id' in that JSON file.");
        return;
      }
      setClientId(creds.client_id);
      if (creds.client_secret) {
        setClientSecret(creds.client_secret);
      }
      await onSaveOAuth(creds.client_id, creds.client_secret);
    } catch (err) {
      setAuthError(`Invalid JSON file: ${String(err)}`);
    }
  };

  const handleConnect = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      if (clientId.trim()) {
        await onSaveOAuth(clientId.trim(), clientSecret.trim() || undefined);
      }
      await onGoogleSignIn();
    } catch (err) {
      const msg = String(err);
      setAuthError(msg);
      onNotify(msg, msg.toLowerCase().includes("cancelled") ? "info" : "error");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCancelSignIn = async () => {
    await onCancelGoogleSignIn().catch(() => {});
    setAuthBusy(false);
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await onGoogleSignOut();
    } catch (err) {
      setAuthError(String(err));
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-88 flex-col border-l border-white/15 bg-slate-900/95 p-4 text-white shadow-2xl overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-3.5">
          <h2 className="text-sm font-semibold tracking-wide">DeskCal Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-white/60 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3.5 text-xs">
          {/* Google Calendar Integration */}
          <div className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white/90">
                <Calendar className="h-3.5 w-3.5 text-sky-400" />
                Google Calendar
              </span>
              <span
                className={`text-[11px] font-semibold ${
                  authStatus.signedIn ? "text-emerald-400" : "text-white/55"
                }`}
              >
                {authStatus.signedIn ? "Connected" : "Local Mode (Offline)"}
              </span>
            </div>

            {!authStatus.signedIn ? (
              <div className="space-y-2.5">
                {authStatus.hasClientId && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={handleConnect}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-sky-400 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-300 disabled:opacity-50"
                    >
                      <LogIn className="h-3.5 w-3.5" />
                      {authBusy ? "Waiting for browser..." : "Sign in with Google"}
                    </button>
                    {authBusy && (
                      <button
                        type="button"
                        onClick={handleCancelSignIn}
                        className="rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white/80 hover:bg-white/10"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                )}

                <p className="text-[11px] text-white/50 leading-relaxed">
                  Optional: events already save locally offline without signing in.
                </p>

                <button
                  type="button"
                  onClick={() => setShowCustomOAuth((v) => !v)}
                  className="text-[11px] font-medium text-sky-300/80 hover:text-sky-300"
                >
                  {showCustomOAuth ? "Hide Custom OAuth" : "Use Custom OAuth Client ID"}
                </button>

                {showCustomOAuth && (
                  <div className="space-y-2 pt-1">
                    <input
                      type="text"
                      placeholder="Google OAuth Client ID"
                      value={clientId}
                      onChange={(e) => setClientId(e.target.value)}
                      className="w-full rounded-lg border border-white/15 bg-slate-950/60 px-2.5 py-1.5 text-[11px] text-white placeholder-white/40 outline-none focus:border-sky-400"
                    />
                    <input
                      type="password"
                      placeholder="Client Secret (optional / from JSON)"
                      value={clientSecret}
                      onChange={(e) => setClientSecret(e.target.value)}
                      className="w-full rounded-lg border border-white/15 bg-slate-950/60 px-2.5 py-1.5 text-[11px] text-white placeholder-white/40 outline-none focus:border-sky-400"
                    />

                    <div className="flex gap-2">
                      <label className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 py-1.5 text-[11px] font-medium hover:bg-white/10">
                        <Upload className="h-3 w-3" />
                        Import JSON
                        <input
                          type="file"
                          accept=".json,application/json"
                          onChange={handleImportJson}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={authBusy || !clientId.trim()}
                        onClick={handleConnect}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-sky-400 py-1.5 text-[11px] font-semibold text-slate-950 hover:bg-sky-300 disabled:opacity-50"
                      >
                        <LogIn className="h-3 w-3" />
                        {authBusy ? "Waiting..." : "Save & Sign In"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                {lastSyncAt && (
                  <p className="text-[11px] text-white/55">
                    Last synced: {new Date(lastSyncAt).toLocaleTimeString()}
                  </p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={() => onSyncNow().catch((e) => setAuthError(String(e)))}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 py-1.5 text-[11px] font-medium hover:bg-white/10 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`} />
                    {syncing ? "Syncing..." : "Sync Now"}
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={handleSignOut}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20"
                  >
                    <LogOut className="h-3 w-3" />
                    Sign Out
                  </button>
                </div>

                {calendars.length > 0 && (
                  <div className="pt-1 space-y-1.5 max-h-36 overflow-y-auto">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-white/50">
                      Visible Calendars
                    </p>
                    {calendars.map((cal) => (
                      <label
                        key={cal.id}
                        className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-white/5 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={cal.selected}
                          onChange={(e) => onToggleCalendar(cal.id, e.target.checked)}
                          className="accent-sky-400"
                        />
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: cal.backgroundColor }}
                        />
                        <span className="truncate text-[11px] text-white/85">{cal.summary}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}

            {authError && <p className="text-[11px] text-rose-400 leading-snug">{authError}</p>}
          </div>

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
            <label className="flex items-center justify-between pt-1 cursor-pointer">
              <span className="text-white/75">Launch at Windows Startup</span>
              <input
                type="checkbox"
                checked={launchAtStartup}
                disabled={startupBusy}
                onChange={(e) => handleToggleStartup(e.target.checked)}
                className="h-4 w-4 accent-sky-400"
              />
            </label>
          </div>

          {/* Safe Margins (to clear desktop icons) */}
          <div className="space-y-1.5">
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
          <div className="space-y-2">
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
