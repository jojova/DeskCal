import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Calendar, LogIn, LogOut, Plus, RefreshCw, Upload, X } from "lucide-react";
import {
  AuthStatus,
  CalendarInfo,
  DeskCalSettings,
  MonitorInfo,
  WallpaperStatus,
} from "../types/calendar";
import { AccountAvatar } from "./AccountAvatar";

interface SettingsDrawerProps {
  settings: DeskCalSettings;
  monitors: MonitorInfo[];
  status: WallpaperStatus;
  authStatus: AuthStatus;
  calendars: CalendarInfo[];
  lastSyncAt: string | null;
  syncing: boolean;
  onUpdate: (patch: Partial<DeskCalSettings>) => void;
  onResetLayout?: () => void;
  onSelectMonitor: (index: number) => void;
  onReattach: () => void;
  onSaveOAuth: (clientId: string, clientSecret?: string) => Promise<void>;
  onGoogleSignIn: () => Promise<void>;
  onCancelGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onSignOutAccount: (accountId: string) => Promise<void>;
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
  onUpdate,
  onResetLayout,
  onSelectMonitor,
  onReattach,
  onSaveOAuth,
  onGoogleSignIn,
  onCancelGoogleSignIn,
  onGoogleSignOut,
  onSignOutAccount,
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

  const handleSignOutAccount = async (accountId: string) => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await onSignOutAccount(accountId);
    } catch (err) {
      setAuthError(String(err));
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div
      className="absolute inset-0 z-50 flex justify-end rounded-2xl overflow-hidden bg-black/40 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-[340px] flex-col border-l border-white/15 bg-slate-900/95 p-4 text-white shadow-2xl overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold tracking-wide">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-white/60 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-1 flex-col justify-between gap-4 text-xs">
          <div className="space-y-4">
          {/* Account */}
          <section className="space-y-2.5">
            <h3 className="font-semibold text-white/50 uppercase tracking-wider text-[10px]">
              Account
            </h3>
            <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-1.5 font-semibold text-white/90">
                    <Calendar className="h-3.5 w-3.5 text-sky-400" />
                    Google Calendar
                  </div>
                  {authStatus.signedIn ? (
                    <p className="text-[11px] text-white/50 mt-0.5">
                      {lastSyncAt
                        ? `Synced at ${new Date(lastSyncAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}`
                        : "Connected"}
                    </p>
                  ) : (
                    <p className="text-[11px] text-white/45 mt-0.5">Offline local mode</p>
                  )}
                </div>
                {authStatus.signedIn && authStatus.accounts.length > 1 && (
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={handleSignOut}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20"
                  >
                    <LogOut className="h-3 w-3" />
                    Sign Out All
                  </button>
                )}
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
                  <div className="space-y-1.5">
                    {authStatus.accounts.map((acc) => (
                      <div
                        key={acc.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <AccountAvatar account={acc} size="md" />
                          <span className="truncate text-[11px] font-medium text-white/85">
                            {acc.email}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={authBusy}
                          onClick={() => handleSignOutAccount(acc.id)}
                          className="shrink-0 text-[11px] font-medium text-rose-300/90 hover:text-rose-200 disabled:opacity-50"
                          title={`Sign out ${acc.email}`}
                        >
                          Sign Out
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={handleConnect}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 py-1.5 text-[11px] font-medium text-white/85 hover:bg-white/10 disabled:opacity-50"
                    >
                      <Plus className="h-3 w-3" />
                      {authBusy ? "Waiting for browser..." : "Add Google Account"}
                    </button>
                    {authBusy && (
                      <button
                        type="button"
                        onClick={handleCancelSignIn}
                        className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-white/80 hover:bg-white/10"
                      >
                        Cancel
                      </button>
                    )}
                  </div>

                  {calendars.length > 0 && (
                    <div className="pt-1.5 border-t border-white/10 space-y-2 max-h-48 overflow-y-auto">
                      {authStatus.accounts.length > 1
                        ? authStatus.accounts.map((acc) => {
                            const accCals = calendars.filter((c) => c.accountId === acc.id);
                            if (accCals.length === 0) return null;
                            return (
                              <div key={acc.id} className="space-y-1">
                                <div className="flex items-center gap-1.5 px-1.5">
                                  <AccountAvatar account={acc} size="xs" />
                                  <p className="text-[10px] font-semibold text-white/45 truncate">
                                    {acc.email}
                                  </p>
                                </div>
                                {accCals.map((cal) => (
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
                                    <span className="truncate text-[11px] text-white/85">
                                      {cal.summary}
                                    </span>
                                  </label>
                                ))}
                              </div>
                            );
                          })
                        : calendars.map((cal) => (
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
                              <span className="truncate text-[11px] text-white/85">
                                {cal.summary}
                              </span>
                            </label>
                          ))}
                    </div>
                  )}
                </div>
              )}

              {authError && <p className="text-[11px] text-rose-400 leading-snug">{authError}</p>}
            </div>
          </section>

          {/* Appearance */}
          <section className="space-y-2">
            <h3 className="font-semibold text-white/50 uppercase tracking-wider text-[10px]">
              Appearance
            </h3>
            <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 space-y-3">
              <div className="space-y-1.5">
                <div className="flex justify-between text-white/80">
                  <span>Backdrop Opacity</span>
                  <span className="font-mono text-white/60">
                    {Math.round(settings.panelOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.panelOpacity}
                  onChange={(e) => onUpdate({ panelOpacity: Number(e.target.value) })}
                  className="w-full accent-sky-400"
                />
              </div>

              <div className="flex items-center justify-between">
                <span className="text-white/80">Theme</span>
                <div className="inline-flex rounded-lg border border-white/15 p-0.5 bg-white/5">
                  {(
                    [
                      ["light", "Dark"],
                      ["dark", "Light"],
                    ] as const
                  ).map(([textTheme, label]) => (
                    <button
                      key={textTheme}
                      type="button"
                      onClick={() => onUpdate({ textTheme })}
                      className={`rounded-md px-2.5 py-1 ${
                        settings.textTheme === textTheme
                          ? "bg-sky-400 text-slate-950 font-semibold"
                          : "text-white/70 hover:text-white"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-white/80">Week Starts On</span>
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
          </section>

          {/* System */}
          <section className="space-y-2">
            <h3 className="font-semibold text-white/50 uppercase tracking-wider text-[10px]">
              System
            </h3>
            <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-white/80">Launch at Startup</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={launchAtStartup}
                  disabled={startupBusy}
                  onClick={() => handleToggleStartup(!launchAtStartup)}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                    launchAtStartup ? "bg-sky-400" : "bg-white/20"
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                      launchAtStartup ? "translate-x-[18px]" : "translate-x-[3px]"
                    }`}
                  />
                </button>
              </div>

              {monitors.length > 1 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-white/80 shrink-0">Display</span>
                  <select
                    value={status.activeMonitor}
                    onChange={(e) => onSelectMonitor(Number(e.target.value))}
                    className="w-full max-w-[190px] rounded-lg border border-white/15 bg-slate-800 px-2.5 py-1 text-xs text-white outline-none focus:border-sky-400"
                  >
                    {monitors.map((m, idx) => (
                      <option key={m.index} value={m.index}>
                        Display {idx + 1} ({m.width}×{m.height}){m.isPrimary ? " · Primary" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  if (onResetLayout) {
                    onResetLayout();
                  } else {
                    onUpdate({
                      leftMargin: 210,
                      rightMargin: 28,
                      topMargin: 24,
                      bottomMargin: 24,
                    });
                  }
                }}
                className="inline-flex w-full items-center justify-center rounded-lg border border-white/15 bg-white/5 py-1.5 text-xs font-medium text-white/80 hover:bg-white/10"
              >
                Reset Window Position
              </button>

              {!status.attached && (
                <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-2.5 space-y-2">
                  <p className="text-[11px] text-amber-200 leading-relaxed">
                    {status.message ?? "Desktop wallpaper attachment is in fallback mode."}
                  </p>
                  <button
                    type="button"
                    onClick={onReattach}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-300/30 bg-amber-400/15 py-1.5 text-xs font-medium text-amber-100 hover:bg-amber-400/25"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Re-attach to Desktop
                  </button>
                </div>
              )}
            </div>
          </section>
          </div>

          <p className="pt-1 text-center text-[11px] text-white/35 whitespace-nowrap">
            Drag header to move · Drag edges to resize
          </p>
        </div>
      </div>
    </div>
  );
};
