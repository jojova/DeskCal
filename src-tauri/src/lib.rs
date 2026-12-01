mod auth;
mod calendar;
mod db;
mod win32;

use auth::{AuthManager, AuthStatus};
use calendar::{EventInput, SyncSummary};
use db::{CachedEvent, CalendarInfo, Database};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{
    AppHandle, Emitter, Manager, Runtime,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_opener::OpenerExt;
use win32::{
    MonitorInfo, SafeHwnd, WallpaperStatus, apply_window_mode, detach_on_exit, find_worker_w,
    hwnd_from_raw, list_monitors, position_unlock_pill,
};

struct AppState {
    window_hwnd: Option<SafeHwnd>,
    pill_hwnd: Option<SafeHwnd>,
    worker_w: Option<SafeHwnd>,
    edit_mode: bool,
    fallback_mode: bool,
    active_monitor: usize,
    respect_taskbar: bool,
    margin_left: i32,
    margin_right: i32,
    margin_top: i32,
    margin_bottom: i32,
    status_message: Option<String>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            window_hwnd: None,
            pill_hwnd: None,
            worker_w: None,
            edit_mode: true,
            fallback_mode: false,
            active_monitor: 0,
            respect_taskbar: true,
            margin_left: 210,
            margin_right: 28,
            margin_top: 24,
            margin_bottom: 24,
            status_message: None,
        }
    }
}

fn target_monitor_rect(
    monitors: &[MonitorInfo],
    index: usize,
    respect_taskbar: bool,
) -> (i32, i32, i32, i32) {
    let mon = monitors
        .get(index)
        .or_else(|| monitors.iter().find(|m| m.is_primary))
        .or_else(|| monitors.first());

    match mon {
        Some(m) if respect_taskbar => (m.work_x, m.work_y, m.work_width, m.work_height),
        Some(m) => (m.x, m.y, m.width, m.height),
        None => (0, 0, 1920, 1080),
    }
}

fn build_status(state: &AppState) -> WallpaperStatus {
    WallpaperStatus {
        attached: state.worker_w.is_some(),
        edit_mode: state.edit_mode,
        fallback_mode: state.fallback_mode,
        active_monitor: state.active_monitor,
        message: state.status_message.clone(),
    }
}

fn apply_state_and_emit<R: Runtime>(
    app: &AppHandle<R>,
    state: &mut AppState,
) -> Result<WallpaperStatus, String> {
    let hwnd = state
        .window_hwnd
        .ok_or_else(|| "Main window handle is not initialized.".to_string())?;
    let monitors = list_monitors();
    if state.active_monitor >= monitors.len() && !monitors.is_empty() {
        state.active_monitor = monitors.iter().position(|m| m.is_primary).unwrap_or(0);
    }
    let (mx, my, mw, mh) = target_monitor_rect(&monitors, state.active_monitor, state.respect_taskbar);
    let rect = (
        mx + state.margin_left,
        my + state.margin_top,
        (mw - state.margin_left - state.margin_right).max(360),
        (mh - state.margin_top - state.margin_bottom).max(260),
    );
    apply_window_mode(hwnd, state.worker_w, state.edit_mode, rect)?;

    if let Some(pill_win) = app.get_webview_window("unlock-pill") {
        if state.edit_mode {
            let _ = pill_win.hide();
        } else {
            let _ = pill_win.show();
        }
    }
    if let Some(pill) = state.pill_hwnd {
        let _ = position_unlock_pill(pill, state.worker_w, !state.edit_mode, rect);
    }

    let status = build_status(state);
    let _ = app.emit("wallpaper-status", &status);
    Ok(status)
}

#[tauri::command]
fn get_wallpaper_status(state: tauri::State<'_, Mutex<AppState>>) -> Result<WallpaperStatus, String> {
    let guard = state
        .lock()
        .map_err(|_| "Failed to lock app state".to_string())?;
    Ok(build_status(&guard))
}

#[tauri::command]
fn get_monitors() -> Vec<MonitorInfo> {
    list_monitors()
}

#[tauri::command]
fn set_edit_mode(
    app: AppHandle,
    state: tauri::State<'_, Mutex<AppState>>,
    edit_mode: bool,
) -> Result<WallpaperStatus, String> {
    let mut guard = state
        .lock()
        .map_err(|_| "Failed to lock app state".to_string())?;
    guard.edit_mode = edit_mode;
    apply_state_and_emit(&app, &mut guard)
}

#[tauri::command]
fn toggle_edit_mode(
    app: AppHandle,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<WallpaperStatus, String> {
    let mut guard = state
        .lock()
        .map_err(|_| "Failed to lock app state".to_string())?;
    guard.edit_mode = !guard.edit_mode;
    apply_state_and_emit(&app, &mut guard)
}

#[tauri::command]
fn set_target_monitor(
    app: AppHandle,
    state: tauri::State<'_, Mutex<AppState>>,
    monitor_index: usize,
    respect_taskbar: Option<bool>,
) -> Result<WallpaperStatus, String> {
    let mut guard = state
        .lock()
        .map_err(|_| "Failed to lock app state".to_string())?;
    guard.active_monitor = monitor_index;
    if let Some(respect) = respect_taskbar {
        guard.respect_taskbar = respect;
    }
    apply_state_and_emit(&app, &mut guard)
}

#[tauri::command]
fn set_window_margins(
    app: AppHandle,
    state: tauri::State<'_, Mutex<AppState>>,
    left: i32,
    right: i32,
    top: i32,
    bottom: i32,
) -> Result<WallpaperStatus, String> {
    let mut guard = state
        .lock()
        .map_err(|_| "Failed to lock app state".to_string())?;
    guard.margin_left = left;
    guard.margin_right = right;
    guard.margin_top = top;
    guard.margin_bottom = bottom;
    apply_state_and_emit(&app, &mut guard)
}

#[tauri::command]
fn reattach_wallpaper(
    app: AppHandle,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<WallpaperStatus, String> {
    let mut guard = state
        .lock()
        .map_err(|_| "Failed to lock app state".to_string())?;
    match find_worker_w() {
        Ok(worker) => {
            guard.worker_w = Some(worker);
            guard.fallback_mode = false;
            guard.status_message = None;
        }
        Err(err) => {
            guard.worker_w = None;
            guard.fallback_mode = true;
            guard.status_message = Some(err);
        }
    }
    apply_state_and_emit(&app, &mut guard)
}

// --- Phase 2: Auth, SQLite Cache & Google Calendar Sync Commands ---

#[tauri::command]
fn get_auth_status(
    auth: tauri::State<'_, AuthManager>,
    db: tauri::State<'_, Database>,
) -> Result<AuthStatus, String> {
    auth.get_status(&db)
}

#[tauri::command]
fn save_oauth_credentials(
    auth: tauri::State<'_, AuthManager>,
    db: tauri::State<'_, Database>,
    client_id: String,
    client_secret: Option<String>,
) -> Result<AuthStatus, String> {
    auth.save_oauth_credentials(&db, &client_id, client_secret.as_deref())?;
    auth.get_status(&db)
}

#[tauri::command]
async fn start_google_signin(
    app: AppHandle,
    auth: tauri::State<'_, AuthManager>,
    db: tauri::State<'_, Database>,
) -> Result<SyncSummary, String> {
    let opener_handle = app.clone();
    auth.sign_in_loopback(&db, move |url| {
        opener_handle
            .opener()
            .open_url(url, None::<&str>)
            .map_err(|e| format!("Failed to open browser for Google sign-in: {e}"))
    })
    .await?;

    let summary = calendar::sync_all_calendars(&auth, &db).await?;
    let _ = app.emit("events-updated", ());
    Ok(summary)
}

#[tauri::command]
fn cancel_google_signin(auth: tauri::State<'_, AuthManager>) {
    auth.cancel_sign_in();
}

#[tauri::command]
fn sign_out_google(
    app: AppHandle,
    auth: tauri::State<'_, AuthManager>,
    db: tauri::State<'_, Database>,
) -> Result<(), String> {
    auth.sign_out(&db)?;
    let _ = app.emit("events-updated", ());
    Ok(())
}

#[tauri::command]
fn list_calendars(db: tauri::State<'_, Database>) -> Result<Vec<CalendarInfo>, String> {
    db.list_calendars()
}

#[tauri::command]
fn set_calendar_selected(
    app: AppHandle,
    db: tauri::State<'_, Database>,
    calendar_id: String,
    selected: bool,
) -> Result<(), String> {
    db.set_calendar_selected(&calendar_id, selected)?;
    let _ = app.emit("events-updated", ());
    Ok(())
}

#[tauri::command]
fn list_events(db: tauri::State<'_, Database>) -> Result<Vec<CachedEvent>, String> {
    db.list_events()
}

#[tauri::command]
fn get_last_sync(db: tauri::State<'_, Database>) -> Result<Option<String>, String> {
    db.get_config("last_sync_at")
}

#[tauri::command]
async fn sync_now(
    app: AppHandle,
    auth: tauri::State<'_, AuthManager>,
    db: tauri::State<'_, Database>,
) -> Result<SyncSummary, String> {
    let summary = calendar::sync_all_calendars(&auth, &db).await?;
    let _ = app.emit("events-updated", ());
    Ok(summary)
}

#[tauri::command]
async fn create_calendar_event(
    app: AppHandle,
    auth: tauri::State<'_, AuthManager>,
    db: tauri::State<'_, Database>,
    input: EventInput,
) -> Result<CachedEvent, String> {
    let ev = calendar::create_event(&auth, &db, input).await?;
    let _ = app.emit("events-updated", ());
    Ok(ev)
}

#[tauri::command]
async fn update_calendar_event(
    app: AppHandle,
    auth: tauri::State<'_, AuthManager>,
    db: tauri::State<'_, Database>,
    event_id: String,
    input: EventInput,
) -> Result<CachedEvent, String> {
    let ev = calendar::update_event(&auth, &db, &event_id, input).await?;
    let _ = app.emit("events-updated", ());
    Ok(ev)
}

#[tauri::command]
async fn delete_calendar_event(
    app: AppHandle,
    auth: tauri::State<'_, AuthManager>,
    db: tauri::State<'_, Database>,
    calendar_id: String,
    event_id: String,
) -> Result<(), String> {
    calendar::delete_event(&auth, &db, &calendar_id, &event_id).await?;
    let _ = app.emit("events-updated", ());
    Ok(())
}

fn setup_tray<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let toggle_item =
        MenuItem::with_id(app, "toggle_edit", "Toggle Edit Mode (Ctrl+Alt+C)", true, None::<&str>)?;
    let sync_item = MenuItem::with_id(app, "sync_now", "Sync Google Calendar", true, None::<&str>)?;
    let reattach_item =
        MenuItem::with_id(app, "reattach", "Re-attach to Desktop", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit DeskCal", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&toggle_item, &sync_item, &reattach_item, &quit_item])?;

    let mut builder = TrayIconBuilder::new()
        .menu(&menu)
        .tooltip("DeskCal — Ctrl+Alt+C to toggle Edit Mode")
        .on_menu_event(|app, event| match event.id.as_ref() {
            "toggle_edit" => {
                if let Some(state) = app.try_state::<Mutex<AppState>>() {
                    if let Ok(mut guard) = state.lock() {
                        guard.edit_mode = !guard.edit_mode;
                        let _ = apply_state_and_emit(app, &mut guard);
                    }
                }
            }
            "sync_now" => {
                let app_handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    let auth = app_handle.state::<AuthManager>();
                    let db = app_handle.state::<Database>();
                    if let Ok(status) = auth.get_status(&db) {
                        if status.signed_in && calendar::sync_all_calendars(&auth, &db).await.is_ok()
                        {
                            let _ = app_handle.emit("events-updated", ());
                        }
                    }
                });
            }
            "reattach" => {
                if let Some(state) = app.try_state::<Mutex<AppState>>() {
                    if let Ok(mut guard) = state.lock() {
                        match find_worker_w() {
                            Ok(worker) => {
                                guard.worker_w = Some(worker);
                                guard.fallback_mode = false;
                                guard.status_message = None;
                            }
                            Err(err) => {
                                guard.worker_w = None;
                                guard.fallback_mode = true;
                                guard.status_message = Some(err);
                            }
                        }
                        let _ = apply_state_and_emit(app, &mut guard);
                    }
                }
            }
            "quit" => {
                if let Some(state) = app.try_state::<Mutex<AppState>>() {
                    if let Ok(guard) = state.lock() {
                        if let Some(hwnd) = guard.window_hwnd {
                            detach_on_exit(hwnd);
                        }
                    }
                }
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(state) = app.try_state::<Mutex<AppState>>() {
                    if let Ok(mut guard) = state.lock() {
                        guard.edit_mode = !guard.edit_mode;
                        let _ = apply_state_and_emit(app, &mut guard);
                    }
                }
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let toggle_shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyC);

    tauri::Builder::default()
        .manage(Mutex::new(AppState::default()))
        .manage(AuthManager::new())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if shortcut == &toggle_shortcut && event.state() == ShortcutState::Pressed {
                        if let Some(state) = app.try_state::<Mutex<AppState>>() {
                            if let Ok(mut guard) = state.lock() {
                                guard.edit_mode = !guard.edit_mode;
                                let _ = apply_state_and_emit(app, &mut guard);
                            }
                        }
                    }
                })
                .build(),
        )
        .setup(move |app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Failed to resolve app data dir: {e}"))?;
            let db = Database::open(&data_dir)?;
            app.manage(db);

            setup_tray(app.handle())?;

            if let Err(err) = app.global_shortcut().register(toggle_shortcut) {
                eprintln!("Warning: could not register Ctrl+Alt+C global shortcut: {err}");
            }

            #[cfg(target_os = "windows")]
            let pill_raw_hwnd = app
                .get_webview_window("unlock-pill")
                .and_then(|w| w.hwnd().ok())
                .map(|h| hwnd_from_raw(h.0 as isize));
            #[cfg(not(target_os = "windows"))]
            let pill_raw_hwnd: Option<SafeHwnd> = None;

            if let Some(window) = app.get_webview_window("main") {
                #[cfg(target_os = "windows")]
                let raw_hwnd = window
                    .hwnd()
                    .map(|h| h.0 as isize)
                    .map_err(|e| format!("Failed to obtain HWND: {e}"))?;
                #[cfg(not(target_os = "windows"))]
                let raw_hwnd = 0isize;

                let monitors = list_monitors();
                let primary_idx = monitors.iter().position(|m| m.is_primary).unwrap_or(0);

                if let Some(state) = app.try_state::<Mutex<AppState>>() {
                    if let Ok(mut guard) = state.lock() {
                        guard.window_hwnd = Some(hwnd_from_raw(raw_hwnd));
                        guard.pill_hwnd = pill_raw_hwnd;
                        guard.active_monitor = primary_idx;
                        match find_worker_w() {
                            Ok(worker) => {
                                guard.worker_w = Some(worker);
                                guard.fallback_mode = false;
                                guard.status_message = None;
                            }
                            Err(err) => {
                                guard.worker_w = None;
                                guard.fallback_mode = true;
                                guard.status_message = Some(err);
                            }
                        }
                        let _ = window.show();
                        let _ = apply_state_and_emit(app.handle(), &mut guard);
                    }
                }
            }

            // Re-run desktop attachment once WebView2 & window creation finish settling
            let settle_app = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_millis(450)).await;
                if let Some(state) = settle_app.try_state::<Mutex<AppState>>() {
                    if let Ok(mut guard) = state.lock() {
                        match find_worker_w() {
                            Ok(worker) => {
                                guard.worker_w = Some(worker);
                                guard.fallback_mode = false;
                                guard.status_message = None;
                            }
                            Err(err) => {
                                guard.worker_w = None;
                                guard.fallback_mode = true;
                                guard.status_message = Some(err);
                            }
                        }
                        let _ = apply_state_and_emit(&settle_app, &mut guard);
                    }
                }
            });

            // Periodic 5-minute background sync when signed in
            let bg_app = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(Duration::from_secs(300));
                interval.tick().await; // skip immediate first tick; let initial UI load first
                loop {
                    interval.tick().await;
                    let auth = bg_app.state::<AuthManager>();
                    let db = bg_app.state::<Database>();
                    if let Ok(status) = auth.get_status(&db) {
                        if status.signed_in && calendar::sync_all_calendars(&auth, &db).await.is_ok()
                        {
                            let _ = bg_app.emit("events-updated", ());
                        }
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_wallpaper_status,
            get_monitors,
            set_edit_mode,
            toggle_edit_mode,
            set_target_monitor,
            set_window_margins,
            reattach_wallpaper,
            get_auth_status,
            save_oauth_credentials,
            start_google_signin,
            cancel_google_signin,
            sign_out_google,
            list_calendars,
            set_calendar_selected,
            list_events,
            get_last_sync,
            sync_now,
            create_calendar_event,
            update_calendar_event,
            delete_calendar_event,
        ])
        .build(tauri::generate_context!())
        .expect("error while building DeskCal")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                if let Some(state) = app_handle.try_state::<Mutex<AppState>>() {
                    if let Ok(guard) = state.lock() {
                        if let Some(hwnd) = guard.window_hwnd {
                            detach_on_exit(hwnd);
                        }
                    }
                }
            }
        });
}
