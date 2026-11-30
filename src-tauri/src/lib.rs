mod win32;

use std::sync::Mutex;
use tauri::{
    AppHandle, Emitter, Manager, Runtime,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use win32::{
    MonitorInfo, SafeHwnd, WallpaperStatus, apply_window_mode, detach_on_exit, find_worker_w,
    hwnd_from_raw, list_monitors,
};

struct AppState {
    window_hwnd: Option<SafeHwnd>,
    worker_w: Option<SafeHwnd>,
    edit_mode: bool,
    fallback_mode: bool,
    active_monitor: usize,
    respect_taskbar: bool,
    status_message: Option<String>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            window_hwnd: None,
            worker_w: None,
            edit_mode: false,
            fallback_mode: false,
            active_monitor: 0,
            respect_taskbar: true,
            status_message: None,
        }
    }
}

fn target_monitor_rect(monitors: &[MonitorInfo], index: usize, respect_taskbar: bool) -> (i32, i32, i32, i32) {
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

fn apply_state_and_emit<R: Runtime>(app: &AppHandle<R>, state: &mut AppState) -> Result<WallpaperStatus, String> {
    let hwnd = state
        .window_hwnd
        .ok_or_else(|| "Main window handle is not initialized.".to_string())?;
    let monitors = list_monitors();
    if state.active_monitor >= monitors.len() && !monitors.is_empty() {
        state.active_monitor = monitors.iter().position(|m| m.is_primary).unwrap_or(0);
    }
    let rect = target_monitor_rect(&monitors, state.active_monitor, state.respect_taskbar);
    apply_window_mode(hwnd, state.worker_w, state.edit_mode, rect)?;

    let status = build_status(state);
    let _ = app.emit("wallpaper-status", &status);
    Ok(status)
}

#[tauri::command]
fn get_wallpaper_status(state: tauri::State<'_, Mutex<AppState>>) -> Result<WallpaperStatus, String> {
    let guard = state.lock().map_err(|_| "Failed to lock app state".to_string())?;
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
    let mut guard = state.lock().map_err(|_| "Failed to lock app state".to_string())?;
    guard.edit_mode = edit_mode;
    apply_state_and_emit(&app, &mut guard)
}

#[tauri::command]
fn toggle_edit_mode(
    app: AppHandle,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<WallpaperStatus, String> {
    let mut guard = state.lock().map_err(|_| "Failed to lock app state".to_string())?;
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
    let mut guard = state.lock().map_err(|_| "Failed to lock app state".to_string())?;
    guard.active_monitor = monitor_index;
    if let Some(respect) = respect_taskbar {
        guard.respect_taskbar = respect;
    }
    apply_state_and_emit(&app, &mut guard)
}

#[tauri::command]
fn reattach_wallpaper(
    app: AppHandle,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<WallpaperStatus, String> {
    let mut guard = state.lock().map_err(|_| "Failed to lock app state".to_string())?;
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

fn setup_tray<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let toggle_item = MenuItem::with_id(app, "toggle_edit", "Toggle Edit Mode (Ctrl+Alt+C)", true, None::<&str>)?;
    let reattach_item = MenuItem::with_id(app, "reattach", "Re-attach to Desktop", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit DeskCal", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&toggle_item, &reattach_item, &quit_item])?;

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
            setup_tray(app.handle())?;

            // Register global shortcut; don't crash if another app already claimed Ctrl+Alt+C
            if let Err(err) = app.global_shortcut().register(toggle_shortcut) {
                eprintln!("Warning: could not register Ctrl+Alt+C global shortcut: {err}");
            }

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
                        let _ = apply_state_and_emit(app.handle(), &mut guard);
                    }
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_wallpaper_status,
            get_monitors,
            set_edit_mode,
            toggle_edit_mode,
            set_target_monitor,
            reattach_wallpaper,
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
