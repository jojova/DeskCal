use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    pub index: usize,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub work_x: i32,
    pub work_y: i32,
    pub work_width: i32,
    pub work_height: i32,
    pub is_primary: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperStatus {
    pub attached: bool,
    pub edit_mode: bool,
    pub fallback_mode: bool,
    pub active_monitor: usize,
    pub message: Option<String>,
}

#[cfg(target_os = "windows")]
mod imp {
    use super::MonitorInfo;
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU32, Ordering};
    use windows::Win32::Foundation::{BOOL, ERROR_FILE_NOT_FOUND, HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFOEXW,
    };
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE, REG_OPTION_NON_VOLATILE, REG_SZ,
        RegCloseKey, RegCreateKeyExW, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW,
        RegSetValueExW,
    };
    use windows::Win32::UI::Accessibility::{HWINEVENTHOOK, SetWinEventHook, UnhookWinEvent};
    use windows::Win32::UI::HiDpi::GetDpiForWindow;
    use windows::Win32::UI::WindowsAndMessaging::{
        CallWindowProcW, DefWindowProcW, EnumWindows, EVENT_SYSTEM_FOREGROUND, FindWindowExW,
        FindWindowW, GetClassNameW, GetForegroundWindow, GetWindow, GetWindowLongPtrW, GetWindowRect,
        GW_HWNDPREV, GWLP_HWNDPARENT, GWLP_WNDPROC, GWL_EXSTYLE, HWND_BOTTOM, HWND_TOP,
        IsWindowVisible, MONITORINFOF_PRIMARY, PostMessageW,
        RegisterWindowMessageW, SC_MINIMIZE,
        SIZE_MINIMIZED, SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
        SWP_SHOWWINDOW, SW_HIDE, SW_SHOWNOACTIVATE, SetForegroundWindow, SetWindowLongPtrW, SetWindowPos, ShowWindow,
        WINDOWPOS, WINEVENT_OUTOFCONTEXT, WM_APP, WM_SHOWWINDOW, WM_SIZE, WM_SYSCOMMAND,
        WM_WINDOWPOSCHANGING, WNDPROC, WS_EX_APPWINDOW, WS_EX_LAYERED, WS_EX_NOACTIVATE,
        WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
    };
    use windows::core::w;

    const WM_APP_RESTORE_DESKTOP: u32 = WM_APP + 1;
    static ORIG_MAIN_WNDPROC: AtomicIsize = AtomicIsize::new(0);
    static MAIN_HWND_RAW: AtomicIsize = AtomicIsize::new(0);
    static PILL_HWND_RAW: AtomicIsize = AtomicIsize::new(0);
    static FOREGROUND_HOOK: AtomicIsize = AtomicIsize::new(0);
    static TASKBAR_CREATED_MSG: AtomicU32 = AtomicU32::new(0);
    static ATTACHED_TO_DESKTOP: AtomicBool = AtomicBool::new(false);

    unsafe extern "system" fn foreground_win_event_proc(
        _hook: HWINEVENTHOOK,
        event: u32,
        hwnd: HWND,
        _id_object: i32,
        _id_child: i32,
        _id_event_thread: u32,
        _dwms_event_time: u32,
    ) {
        if event != EVENT_SYSTEM_FOREGROUND
            || hwnd.0.is_null()
            || !ATTACHED_TO_DESKTOP.load(Ordering::Relaxed)
        {
            return;
        }

        let mut class_buf = [0u16; 64];
        let len = unsafe { GetClassNameW(hwnd, &mut class_buf) };
        if len <= 0 {
            return;
        }
        let class_name = String::from_utf16_lossy(&class_buf[..len as usize]);
        if class_name == "Progman" || class_name == "WorkerW" {
            let main_raw = MAIN_HWND_RAW.load(Ordering::Relaxed);
            if main_raw != 0 {
                let main_hwnd = HWND(main_raw as *mut std::ffi::c_void);
                let _ = unsafe {
                    PostMessageW(main_hwnd, WM_APP_RESTORE_DESKTOP, WPARAM(0), LPARAM(0))
                };
            }
        }
    }

    unsafe extern "system" fn desktop_wndproc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if msg == WM_SYSCOMMAND && (wparam.0 & 0xFFF0) == SC_MINIMIZE as usize {
            return LRESULT(0);
        }
        if msg == WM_SIZE
            && wparam.0 == SIZE_MINIMIZED as usize
            && ATTACHED_TO_DESKTOP.load(Ordering::Relaxed)
        {
            let _ = unsafe { PostMessageW(hwnd, WM_APP_RESTORE_DESKTOP, WPARAM(0), LPARAM(0)) };
        }
        if msg == WM_SHOWWINDOW
            && wparam.0 == 0
            && ATTACHED_TO_DESKTOP.load(Ordering::Relaxed)
        {
            let _ = unsafe { PostMessageW(hwnd, WM_APP_RESTORE_DESKTOP, WPARAM(0), LPARAM(0)) };
        }
        let taskbar_created = TASKBAR_CREATED_MSG.load(Ordering::Relaxed);
        if taskbar_created != 0
            && msg == taskbar_created
            && ATTACHED_TO_DESKTOP.load(Ordering::Relaxed)
        {
            let _ = unsafe { PostMessageW(hwnd, WM_APP_RESTORE_DESKTOP, WPARAM(0), LPARAM(0)) };
        }
        if msg == WM_APP_RESTORE_DESKTOP && ATTACHED_TO_DESKTOP.load(Ordering::Relaxed) {
            unsafe {
                if let Ok(worker) = find_worker_w() {
                    attach_owner_to_desktop(hwnd, Some(worker));
                    let pill_raw = PILL_HWND_RAW.load(Ordering::Relaxed);
                    if pill_raw != 0 {
                        attach_owner_to_desktop(
                            HWND(pill_raw as *mut std::ffi::c_void),
                            Some(worker),
                        );
                    }
                }
                let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                let _ = SetWindowPos(
                    hwnd,
                    HWND_BOTTOM,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
                );
            }
            return LRESULT(0);
        }
        if msg == WM_WINDOWPOSCHANGING && ATTACHED_TO_DESKTOP.load(Ordering::Relaxed) && lparam.0 != 0
        {
            let pos = unsafe { &mut *(lparam.0 as *mut WINDOWPOS) };
            if (pos.flags.0 & SWP_NOZORDER.0) == 0 {
                pos.hwndInsertAfter = HWND_BOTTOM;
            }
        }
        let orig = ORIG_MAIN_WNDPROC.load(Ordering::Relaxed);
        if orig != 0 {
            let proc_fn: WNDPROC = unsafe { std::mem::transmute(orig) };
            unsafe { CallWindowProcW(proc_fn, hwnd, msg, wparam, lparam) }
        } else {
            unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
        }
    }

    fn ensure_desktop_subclass(hwnd: HWND) {
        MAIN_HWND_RAW.store(hwnd.0 as isize, Ordering::Relaxed);
        if TASKBAR_CREATED_MSG.load(Ordering::Relaxed) == 0 {
            let msg_id = unsafe { RegisterWindowMessageW(w!("TaskbarCreated")) };
            if msg_id != 0 {
                TASKBAR_CREATED_MSG.store(msg_id, Ordering::Relaxed);
            }
        }
        if ORIG_MAIN_WNDPROC.load(Ordering::Relaxed) == 0 {
            unsafe {
                let prev = SetWindowLongPtrW(
                    hwnd,
                    GWLP_WNDPROC,
                    desktop_wndproc as *const () as isize,
                );
                if prev != 0 {
                    ORIG_MAIN_WNDPROC.store(prev, Ordering::Relaxed);
                }
            }
        }
        if FOREGROUND_HOOK.load(Ordering::Relaxed) == 0 {
            unsafe {
                let hook = SetWinEventHook(
                    EVENT_SYSTEM_FOREGROUND,
                    EVENT_SYSTEM_FOREGROUND,
                    None,
                    Some(foreground_win_event_proc),
                    0,
                    0,
                    WINEVENT_OUTOFCONTEXT,
                );
                if !hook.is_invalid() {
                    FOREGROUND_HOOK.store(hook.0 as isize, Ordering::Relaxed);
                }
            }
        }
    }

    #[repr(transparent)]
    #[derive(Clone, Copy)]
    pub struct SafeHwnd(pub isize);

    impl SafeHwnd {
        pub fn as_hwnd(self) -> HWND {
            HWND(self.0 as *mut std::ffi::c_void)
        }
    }

    pub fn hwnd_from_raw(raw: isize) -> SafeHwnd {
        SafeHwnd(raw)
    }

    pub fn list_monitors() -> Vec<MonitorInfo> {
        let mut monitors: Vec<MonitorInfo> = Vec::new();
        unsafe extern "system" fn enum_proc(
            hmonitor: HMONITOR,
            _hdc: HDC,
            _rect: *mut RECT,
            lparam: LPARAM,
        ) -> BOOL {
            let list = unsafe { &mut *(lparam.0 as *mut Vec<MonitorInfo>) };
            let mut info = MONITORINFOEXW::default();
            info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
            if unsafe { GetMonitorInfoW(hmonitor, &mut info as *mut _ as *mut _) }.as_bool() {
                let rc = info.monitorInfo.rcMonitor;
                let work = info.monitorInfo.rcWork;
                let name_len = info
                    .szDevice
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(info.szDevice.len());
                let name = OsString::from_wide(&info.szDevice[..name_len])
                    .to_string_lossy()
                    .into_owned();
                let is_primary = (info.monitorInfo.dwFlags & MONITORINFOF_PRIMARY) != 0;
                list.push(MonitorInfo {
                    index: list.len(),
                    name,
                    x: rc.left,
                    y: rc.top,
                    width: rc.right - rc.left,
                    height: rc.bottom - rc.top,
                    work_x: work.left,
                    work_y: work.top,
                    work_width: work.right - work.left,
                    work_height: work.bottom - work.top,
                    is_primary,
                });
            }
            BOOL(1)
        }

        unsafe {
            let _ = EnumDisplayMonitors(
                HDC::default(),
                None,
                Some(enum_proc),
                LPARAM(&mut monitors as *mut _ as isize),
            );
        }
        monitors
    }

    /// Ensure any blank `WorkerW` spawned by earlier `0x052C` calls is hidden so the real
    /// Windows desktop wallpaper remains visible behind DeskCal.
    pub fn find_worker_w() -> Result<SafeHwnd, String> {
        unsafe {
            let progman = FindWindowW(w!("Progman"), None)
                .map_err(|_| "Progman window not found; Explorer desktop may not be active.".to_string())?;
            if progman.0.is_null() {
                return Err("Progman window handle is null.".to_string());
            }

            if let Some((shelldll_parent, blank_worker)) = find_shelldll_parent_and_blank_worker() {
                if let Some(blank) = blank_worker {
                    let _ = ShowWindow(blank, SW_HIDE);
                }
                return Ok(SafeHwnd(shelldll_parent.0 as isize));
            }

            Ok(SafeHwnd(progman.0 as isize))
        }
    }

    unsafe fn find_shelldll_parent_and_blank_worker() -> Option<(HWND, Option<HWND>)> {
        struct SearchResult {
            parent: HWND,
            blank_worker: Option<HWND>,
        }
        let mut res = SearchResult {
            parent: HWND::default(),
            blank_worker: None,
        };

        unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let target = unsafe { &mut *(lparam.0 as *mut SearchResult) };
            if let Ok(def_view) =
                unsafe { FindWindowExW(hwnd, HWND::default(), w!("SHELLDLL_DefView"), None) }
            {
                if !def_view.0.is_null() {
                    target.parent = hwnd;
                    if let Ok(worker) =
                        unsafe { FindWindowExW(HWND::default(), hwnd, w!("WorkerW"), None) }
                    {
                        if !worker.0.is_null() {
                            target.blank_worker = Some(worker);
                        }
                    }
                    return BOOL(0);
                }
            }
            BOOL(1)
        }

        let _ = unsafe { EnumWindows(Some(enum_proc), LPARAM(&mut res as *mut _ as isize)) };
        if res.parent.0.is_null() {
            None
        } else {
            Some((res.parent, res.blank_worker))
        }
    }

    unsafe fn attach_owner_to_desktop(hwnd: HWND, desktop_owner: Option<SafeHwnd>) {
        let target = if let Some(owner) = desktop_owner {
            owner.0
        } else if let Ok(progman) = unsafe { FindWindowW(w!("Progman"), None) } {
            if progman.0.is_null() {
                return;
            }
            progman.0 as isize
        } else {
            return;
        };

        unsafe {
            if GetWindowLongPtrW(hwnd, GWLP_HWNDPARENT) != target {
                SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, target);
            }
        }
    }

    pub fn apply_window_mode(
        window: SafeHwnd,
        worker_w: Option<SafeHwnd>,
        edit_mode: bool,
        rect: (i32, i32, i32, i32),
    ) -> Result<(), String> {
        let hwnd = window.as_hwnd();
        let (x, y, width, height) = rect;

        unsafe {
            ensure_desktop_subclass(hwnd);
            ATTACHED_TO_DESKTOP.store(worker_w.is_some(), Ordering::Relaxed);
            attach_owner_to_desktop(hwnd, worker_w);

            let old_ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let mut ex_style = old_ex_style & !(WS_EX_APPWINDOW.0 as isize);

            if edit_mode {
                // Interactive mode: keep WS_EX_LAYERED constant to avoid DWM surface flicker;
                // clear WS_EX_TRANSPARENT & WS_EX_NOACTIVATE so WebView2 receives all clicks/scroll
                ex_style |= (WS_EX_LAYERED.0 | WS_EX_TOOLWINDOW.0) as isize;
                ex_style &= !(WS_EX_TRANSPARENT.0 as isize);
                ex_style &= !(WS_EX_NOACTIVATE.0 as isize);
            } else {
                // Locked pass-through mode: WS_EX_LAYERED + WS_EX_TRANSPARENT passes all clicks through
                ex_style |= (WS_EX_LAYERED.0
                    | WS_EX_TRANSPARENT.0
                    | WS_EX_NOACTIVATE.0
                    | WS_EX_TOOLWINDOW.0) as isize;
            }

            if ex_style != old_ex_style {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style);
            }

            let already_visible = IsWindowVisible(hwnd).as_bool();
            let mut flags = SWP_NOACTIVATE | SWP_SHOWWINDOW;
            if already_visible {
                flags |= SWP_NOZORDER;
            }
            let mut same_pos = false;
            let mut same_size = false;
            let mut current_rc = RECT::default();
            if GetWindowRect(hwnd, &mut current_rc).is_ok() {
                if current_rc.left == x && current_rc.top == y {
                    flags |= SWP_NOMOVE;
                    same_pos = true;
                }
                if (current_rc.right - current_rc.left) == width
                    && (current_rc.bottom - current_rc.top) == height
                {
                    flags |= SWP_NOSIZE;
                    same_size = true;
                }
            }

            if !(already_visible && same_pos && same_size) {
                SetWindowPos(hwnd, HWND_BOTTOM, x, y, width, height, flags)
                    .map_err(|e| format!("Failed to position window: {e}"))?;
            }
        }

        Ok(())
    }

    pub fn detach_on_exit(_window: SafeHwnd) {
        ATTACHED_TO_DESKTOP.store(false, Ordering::Relaxed);
        let hook_raw = FOREGROUND_HOOK.swap(0, Ordering::Relaxed);
        if hook_raw != 0 {
            unsafe {
                let _ = UnhookWinEvent(HWINEVENTHOOK(hook_raw as *mut std::ffi::c_void));
            }
        }
    }

    pub fn position_unlock_pill(
        pill: SafeHwnd,
        main_window: SafeHwnd,
        worker_w: Option<SafeHwnd>,
        visible: bool,
        window_rect: (i32, i32, i32, i32),
        lock_inset: (f64, f64),
    ) -> Result<(), String> {
        let hwnd = pill.as_hwnd();
        PILL_HWND_RAW.store(hwnd.0 as isize, Ordering::Relaxed);
        let (x, y, width, _height) = window_rect;
        let (lock_right_css, lock_top_css) = lock_inset;

        unsafe {
            if !visible {
                if GetForegroundWindow() == hwnd {
                    let _ = SetForegroundWindow(main_window.as_hwnd());
                }
                SetWindowPos(
                    hwnd,
                    HWND::default(),
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_HIDEWINDOW,
                )
                .map_err(|e| format!("Failed to hide unlock pill: {e}"))?;
                return Ok(());
            }

            attach_owner_to_desktop(hwnd, worker_w);
            let dpi = GetDpiForWindow(main_window.as_hwnd());
            let scale = if dpi > 0 { dpi as f64 / 96.0 } else { 1.0 };
            let pill_w = (86.0 * scale).round() as i32;
            let pill_h = (32.0 * scale).round() as i32;
            let dpi_pad_x = (lock_right_css * scale).round() as i32;
            let dpi_pad_y = (lock_top_css * scale).round() as i32;
            let pill_x = x + width - pill_w - dpi_pad_x;
            let pill_y = y + dpi_pad_y;
            let old_ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let mut ex_style = old_ex_style;
            ex_style &= !(WS_EX_APPWINDOW.0 as isize);
            ex_style &= !(WS_EX_LAYERED.0 as isize);
            ex_style &= !(WS_EX_TRANSPARENT.0 as isize);
            ex_style |= (WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0) as isize;
            if ex_style != old_ex_style {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style);
            }

            let mut flags = SWP_NOACTIVATE | SWP_SHOWWINDOW;
            let mut pill_rc = RECT::default();
            if GetWindowRect(hwnd, &mut pill_rc).is_ok()
                && (pill_rc.right - pill_rc.left) == pill_w
                && (pill_rc.bottom - pill_rc.top) == pill_h
            {
                flags |= SWP_NOSIZE;
            }

            let insert_after = match GetWindow(main_window.as_hwnd(), GW_HWNDPREV) {
                Ok(prev) if !prev.0.is_null() => prev,
                _ => HWND_TOP,
            };

            SetWindowPos(hwnd, insert_after, pill_x, pill_y, pill_w, pill_h, flags)
                .map_err(|e| format!("Failed to position unlock pill: {e}"))?;
        }

        Ok(())
    }

    const RUN_SUBKEY: windows::core::PCWSTR =
        w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
    const STARTUP_VALUE_NAME: windows::core::PCWSTR = w!("DeskCal");

    pub fn get_launch_at_startup() -> Result<bool, String> {
        unsafe {
            let mut hkey = HKEY::default();
            let err = RegOpenKeyExW(HKEY_CURRENT_USER, RUN_SUBKEY, 0, KEY_READ, &mut hkey);
            if err == ERROR_FILE_NOT_FOUND {
                return Ok(false);
            }
            if err.is_err() {
                return Err(format!("Failed to open startup registry key: {:?}", err));
            }
            let mut byte_len: u32 = 0;
            let qerr = RegQueryValueExW(
                hkey,
                STARTUP_VALUE_NAME,
                None,
                None,
                None,
                Some(&mut byte_len),
            );
            let _ = RegCloseKey(hkey);
            if qerr == ERROR_FILE_NOT_FOUND {
                return Ok(false);
            }
            if qerr.is_err() {
                return Err(format!("Failed to query startup registry value: {:?}", qerr));
            }
            Ok(byte_len > 2)
        }
    }

    pub fn set_launch_at_startup(enabled: bool) -> Result<(), String> {
        unsafe {
            let mut hkey = HKEY::default();
            let err = RegCreateKeyExW(
                HKEY_CURRENT_USER,
                RUN_SUBKEY,
                0,
                None,
                REG_OPTION_NON_VOLATILE,
                KEY_SET_VALUE,
                None,
                &mut hkey,
                None,
            );
            if err.is_err() {
                return Err(format!("Failed to open startup registry key: {:?}", err));
            }

            let result = if enabled {
                let exe = std::env::current_exe()
                    .map_err(|e| format!("Failed to resolve current executable: {e}"))?;
                let quoted = format!("\"{}\"", exe.display());
                let wide: Vec<u16> = quoted.encode_utf16().chain(std::iter::once(0)).collect();
                let bytes = std::slice::from_raw_parts(
                    wide.as_ptr() as *const u8,
                    wide.len() * std::mem::size_of::<u16>(),
                );
                let serr = RegSetValueExW(hkey, STARTUP_VALUE_NAME, 0, REG_SZ, Some(bytes));
                if serr.is_err() {
                    Err(format!("Failed to write startup registry value: {:?}", serr))
                } else {
                    Ok(())
                }
            } else {
                let derr = RegDeleteValueW(hkey, STARTUP_VALUE_NAME);
                if derr.is_err() && derr != ERROR_FILE_NOT_FOUND {
                    Err(format!("Failed to remove startup registry value: {:?}", derr))
                } else {
                    Ok(())
                }
            };

            let _ = RegCloseKey(hkey);
            result
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use super::MonitorInfo;

    #[derive(Clone, Copy)]
    pub struct SafeHwnd(pub isize);

    pub fn hwnd_from_raw(raw: isize) -> SafeHwnd {
        SafeHwnd(raw)
    }

    pub fn list_monitors() -> Vec<MonitorInfo> {
        vec![]
    }

    pub fn find_worker_w() -> Result<SafeHwnd, String> {
        Err("DeskCal wallpaper attachment is only supported on Windows.".to_string())
    }

    pub fn apply_window_mode(
        _window: SafeHwnd,
        _worker_w: Option<SafeHwnd>,
        _edit_mode: bool,
        _rect: (i32, i32, i32, i32),
    ) -> Result<(), String> {
        Ok(())
    }

    pub fn detach_on_exit(_window: SafeHwnd) {}

    pub fn position_unlock_pill(
        _pill: SafeHwnd,
        _main_window: SafeHwnd,
        _worker_w: Option<SafeHwnd>,
        _visible: bool,
        _window_rect: (i32, i32, i32, i32),
        _lock_inset: (f64, f64),
    ) -> Result<(), String> {
        Ok(())
    }

    pub fn get_launch_at_startup() -> Result<bool, String> {
        Ok(false)
    }

    pub fn set_launch_at_startup(_enabled: bool) -> Result<(), String> {
        Ok(())
    }
}

pub use imp::{
    apply_window_mode, detach_on_exit, find_worker_w, get_launch_at_startup, hwnd_from_raw,
    list_monitors, position_unlock_pill, set_launch_at_startup, SafeHwnd,
};
