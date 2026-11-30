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
    use std::sync::atomic::{AtomicIsize, Ordering};
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
    use windows::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFOEXW,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CallWindowProcW, DefWindowProcW, EnumWindows, FindWindowExW, FindWindowW,
        GetWindowLongPtrW, GWLP_WNDPROC, GWL_EXSTYLE, GWL_STYLE, HWND_BOTTOM, HWND_NOTOPMOST,
        MONITORINFOF_PRIMARY, SWP_FRAMECHANGED, SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_SHOWWINDOW,
        SW_HIDE, SetForegroundWindow, SetParent, SetWindowLongPtrW, SetWindowPos, ShowWindow,
        WM_NCCALCSIZE, WM_NCPAINT, WNDPROC, WS_BORDER, WS_CAPTION, WS_DLGFRAME, WS_EX_CLIENTEDGE,
        WS_EX_NOACTIVATE, WS_EX_STATICEDGE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT, WS_EX_WINDOWEDGE,
        WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_POPUP, WS_SYSMENU, WS_THICKFRAME,
    };
    use windows::core::w;

    static ORIG_WNDPROC: AtomicIsize = AtomicIsize::new(0);

    unsafe extern "system" fn borderless_wndproc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if msg == WM_NCCALCSIZE && wparam.0 != 0 {
            return LRESULT(0);
        }
        if msg == WM_NCPAINT {
            return LRESULT(0);
        }
        let orig = ORIG_WNDPROC.load(Ordering::Relaxed);
        if orig != 0 {
            let proc_fn: WNDPROC = unsafe { std::mem::transmute(orig) };
            unsafe { CallWindowProcW(proc_fn, hwnd, msg, wparam, lparam) }
        } else {
            unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
        }
    }

    fn ensure_borderless_subclass(hwnd: HWND) {
        if ORIG_WNDPROC.load(Ordering::Relaxed) == 0 {
            unsafe {
                let prev = SetWindowLongPtrW(hwnd, GWLP_WNDPROC, borderless_wndproc as *const () as isize);
                if prev != 0 {
                    ORIG_WNDPROC.store(prev, Ordering::Relaxed);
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

    /// Locate the desktop layer (`Progman` or `WorkerW` hosting `SHELLDLL_DefView`)
    /// without spawning a blank opaque `WorkerW` over the user's wallpaper.
    pub fn find_worker_w() -> Result<SafeHwnd, String> {
        unsafe {
            let progman = FindWindowW(w!("Progman"), None)
                .map_err(|_| "Progman window not found; Explorer desktop may not be active.".to_string())?;
            if progman.0.is_null() {
                return Err("Progman window handle is null.".to_string());
            }

            // If an earlier 0x052C spawned a blank sibling WorkerW covering the wallpaper, hide it
            if let Some((shelldll_parent, blank_worker)) = find_shelldll_parent_and_blank_worker() {
                if let Some(blank) = blank_worker {
                    let _ = ShowWindow(blank, SW_HIDE);
                }
                return Ok(SafeHwnd(shelldll_parent.0 as isize));
            }

            // Direct child of Progman fallback
            if let Ok(def_view) = FindWindowExW(progman, HWND::default(), w!("SHELLDLL_DefView"), None) {
                if !def_view.0.is_null() {
                    return Ok(SafeHwnd(progman.0 as isize));
                }
            }

            Err("Could not locate desktop SHELLDLL_DefView layer on this Windows build.".to_string())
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

    pub fn apply_window_mode(
        window: SafeHwnd,
        worker_w: Option<SafeHwnd>,
        edit_mode: bool,
        rect: (i32, i32, i32, i32),
    ) -> Result<(), String> {
        let hwnd = window.as_hwnd();
        let (x, y, width, height) = rect;

        unsafe {
            ensure_borderless_subclass(hwnd);
            let mut ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let mut style = GetWindowLongPtrW(hwnd, GWL_STYLE);
            let frame_mask = (WS_CAPTION.0
                | WS_THICKFRAME.0
                | WS_BORDER.0
                | WS_DLGFRAME.0
                | WS_SYSMENU.0
                | WS_MINIMIZEBOX.0
                | WS_MAXIMIZEBOX.0) as isize;
            style = (style & !frame_mask) | (WS_POPUP.0 as isize);

            let edge_mask =
                (WS_EX_WINDOWEDGE.0 | WS_EX_CLIENTEDGE.0 | WS_EX_STATICEDGE.0) as isize;
            ex_style &= !edge_mask;

            if edit_mode {
                // Temporarily unparent so the window sits above desktop icons and accepts input,
                // but use HWND_NOTOPMOST so other apps can still come in front normally.
                let _ = SetParent(hwnd, HWND::default());

                ex_style &= !(WS_EX_TRANSPARENT.0 as isize);
                ex_style &= !(WS_EX_NOACTIVATE.0 as isize);
                ex_style |= WS_EX_TOOLWINDOW.0 as isize;

                SetWindowLongPtrW(hwnd, GWL_STYLE, style);
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style);

                SetWindowPos(
                    hwnd,
                    HWND_NOTOPMOST,
                    x,
                    y,
                    width,
                    height,
                    SWP_FRAMECHANGED | SWP_SHOWWINDOW,
                )
                .map_err(|e| format!("Failed to position window in edit mode: {e}"))?;

                let _ = SetForegroundWindow(hwnd);
            } else {
                ex_style |= (WS_EX_TRANSPARENT.0 | WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0) as isize;

                if let Some(worker) = worker_w {
                    let worker_hwnd = worker.as_hwnd();
                    let _ = SetParent(hwnd, worker_hwnd);

                    SetWindowLongPtrW(hwnd, GWL_STYLE, style);
                    SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style);

                    // Convert screen coordinates to WorkerW client coordinates for multi-monitor accuracy
                    let mut pts = [POINT { x, y }];
                    let _ = windows::Win32::Graphics::Gdi::MapWindowPoints(
                        HWND::default(),
                        worker_hwnd,
                        &mut pts,
                    );
                    let pt = pts[0];

                    // Place DeskCal immediately behind SHELLDLL_DefView (desktop icons)
                    let insert_after = FindWindowExW(
                        worker_hwnd,
                        HWND::default(),
                        w!("SHELLDLL_DefView"),
                        None,
                    )
                    .ok()
                    .filter(|h| !h.0.is_null())
                    .unwrap_or(HWND_BOTTOM);

                    SetWindowPos(
                        hwnd,
                        insert_after,
                        pt.x,
                        pt.y,
                        width,
                        height,
                        SWP_FRAMECHANGED | SWP_NOACTIVATE | SWP_SHOWWINDOW,
                    )
                    .map_err(|e| format!("Failed to attach window to desktop layer: {e}"))?;
                } else {
                    // Safe fallback mode: bottom-most click-through window if WorkerW is unavailable
                    let _ = SetParent(hwnd, HWND::default());
                    SetWindowLongPtrW(hwnd, GWL_STYLE, style);
                    SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style);

                    SetWindowPos(
                        hwnd,
                        HWND_BOTTOM,
                        x,
                        y,
                        width,
                        height,
                        SWP_FRAMECHANGED | SWP_NOACTIVATE | SWP_SHOWWINDOW,
                    )
                    .map_err(|e| format!("Failed to position fallback window: {e}"))?;
                }
            }
        }

        Ok(())
    }

    pub fn detach_on_exit(window: SafeHwnd) {
        unsafe {
            let _ = SetParent(window.as_hwnd(), HWND::default());
        }
    }

    pub fn position_edit_pill(
        pill: SafeHwnd,
        visible: bool,
        monitor_rect: (i32, i32, i32, i32),
    ) -> Result<(), String> {
        let hwnd = pill.as_hwnd();
        let (x, y, width, _height) = monitor_rect;
        let pill_w = 78;
        let pill_h = 34;
        let pill_x = x + width - pill_w - 44;
        let pill_y = y + 40;

        unsafe {
            let mut ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            ex_style &= !(WS_EX_TRANSPARENT.0 as isize);
            ex_style |= (WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0) as isize;
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style);

            let flags = if visible {
                SWP_NOACTIVATE | SWP_SHOWWINDOW
            } else {
                SWP_NOACTIVATE | SWP_HIDEWINDOW
            };

            SetWindowPos(hwnd, HWND_BOTTOM, pill_x, pill_y, pill_w, pill_h, flags)
                .map_err(|e| format!("Failed to position edit pill: {e}"))?;
        }

        Ok(())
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

    pub fn position_edit_pill(
        _pill: SafeHwnd,
        _visible: bool,
        _monitor_rect: (i32, i32, i32, i32),
    ) -> Result<(), String> {
        Ok(())
    }
}

pub use imp::{
    apply_window_mode, detach_on_exit, find_worker_w, hwnd_from_raw, list_monitors,
    position_edit_pill, SafeHwnd,
};
