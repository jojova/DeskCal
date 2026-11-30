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
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFOEXW,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CallWindowProcW, DefWindowProcW, EnumWindows, FindWindowExW, FindWindowW,
        GetWindowLongPtrW, GWLP_WNDPROC, GWL_EXSTYLE, GWL_STYLE, HWND_BOTTOM,
        MONITORINFOF_PRIMARY, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOZORDER, SWP_SHOWWINDOW,
        SW_HIDE, SetParent, SetWindowLongPtrW, SetWindowPos, ShowWindow, WINDOWPOS,
        WM_NCCALCSIZE, WM_NCPAINT, WM_WINDOWPOSCHANGING, WNDPROC, WS_BORDER, WS_CAPTION,
        WS_DLGFRAME, WS_EX_CLIENTEDGE, WS_EX_NOACTIVATE, WS_EX_STATICEDGE, WS_EX_TOOLWINDOW,
        WS_EX_TRANSPARENT, WS_EX_WINDOWEDGE, WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_POPUP,
        WS_SYSMENU, WS_THICKFRAME,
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
        if msg == WM_WINDOWPOSCHANGING && lparam.0 != 0 {
            // Keep DeskCal pinned to the desktop bottom layer even when clicked or scrolled
            let wp = unsafe { &mut *(lparam.0 as *mut WINDOWPOS) };
            wp.hwndInsertAfter = HWND_BOTTOM;
            wp.flags &= !SWP_NOZORDER;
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

    pub fn apply_window_mode(
        window: SafeHwnd,
        _worker_w: Option<SafeHwnd>,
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

            // Always keep unparented so WebView2 DirectComposition transparency works cleanly
            // without triggering Windows non-client titlebar frames.
            let _ = SetParent(hwnd, HWND::default());

            if edit_mode {
                // Interactive mode: receives clicks, scroll, and keyboard input while staying at HWND_BOTTOM
                ex_style &= !(WS_EX_TRANSPARENT.0 as isize);
                ex_style &= !(WS_EX_NOACTIVATE.0 as isize);
                ex_style |= WS_EX_TOOLWINDOW.0 as isize;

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
                .map_err(|e| format!("Failed to position interactive window: {e}"))?;
            } else {
                // Wallpaper Mode: bottom-most click-through overlay over the real desktop wallpaper
                ex_style |= (WS_EX_TRANSPARENT.0 | WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0) as isize;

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
                .map_err(|e| format!("Failed to position wallpaper window: {e}"))?;
            }
        }

        Ok(())
    }

    pub fn detach_on_exit(window: SafeHwnd) {
        unsafe {
            let _ = SetParent(window.as_hwnd(), HWND::default());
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
}

pub use imp::{
    apply_window_mode, detach_on_exit, find_worker_w, hwnd_from_raw, list_monitors, SafeHwnd,
};
