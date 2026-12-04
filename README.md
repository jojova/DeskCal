# DeskCal

A lightweight, interactive Windows desktop wallpaper calendar built with **Tauri v2 (Rust)**, **React 19**, **TypeScript**, and **Tailwind CSS v4**.

DeskCal attaches behind your Windows desktop icons using the Win32 `WorkerW` desktop layer so your files and shortcuts remain clickable, while letting you toggle into interactive Edit Mode anytime with a hotkey, system tray click, or the floating **Unlock** pill.

---

## Features

- **Live Desktop Wallpaper Layer:** Attaches to the Win32 `WorkerW` / `Progman` layer behind desktop icons, stays visible on `Win + D` / **Show Desktop**, and automatically re-attaches if `explorer.exe` restarts (`TaskbarCreated`).
- **Click-Through & Edit Modes:**
  - **Locked Mode:** Transparent, click-through overlay with a matching floating **Unlock** pill.
  - **Edit Mode (`Ctrl + Alt + C` or Tray Click):** Full interactive control to create, edit, or delete events, switch views, drag/resize, and configure settings.
- **Google Calendar–Style Views (`Day` / `Week` / `Month`):**
  - **Day & Week Time Grid:** Vertical 24-hour timeline with proportional glass event cards, side-by-side overlap layout, live current-time indicator, completed-event dimming, and smooth `Reset` back to now.
  - **Month View:** Full calendar month grid with `+N more` overflow popovers.
- **3-Level Date Jump Picker:** Click the header date title to jump directly to any day, week row, month, or decade (with wheel/touchpad scroll support).
- **Direct Move, Resize & Zoom:**
  - Drag empty header space to move anywhere on your monitor; drag any edge or corner to resize smoothly.
  - Zoom the timebar via the floating bottom-right controls, touchpad two-finger pinch, `Ctrl + Scroll`, or `Ctrl + +/-/0`.
- **Two-Way Google Calendar Sync & Offline SQLite:** PKCE OAuth 2.0 loopback sign-in, Windows Credential Manager token storage, `rusqlite` WAL local cache, automatic startup + 5-minute background sync, and full event CRUD.
- **Minimal Settings:** `0%–100%` backdrop opacity, Dark/Light theme, Monday/Sunday week start, multi-monitor selector, smooth **Reset Window Position**, and **Launch at Windows Startup** toggle.

---

## Prerequisites (Windows 10 / 11)

1. **Node.js** (v20+ recommended) and **pnpm**:
   ```powershell
   npm install -g pnpm
   ```
2. **Rust (`rustup` / `cargo`)**:
   ```powershell
   winget install -e --id Rustlang.Rustup
   ```
3. **Visual Studio 2022 Build Tools** (Desktop development with C++ — required by Rust/Tauri on Windows):
   Run in an **Administrator PowerShell** window:
   ```powershell
   winget install -e --id Microsoft.VisualStudio.2022.BuildTools --accept-package-agreements --accept-source-agreements --override "--wait --quiet --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
   ```
4. **Microsoft Edge WebView2 Runtime** (pre-installed on Windows 11 and most Windows 10 systems).

---

## Setup & Running Locally

> **Note:** Run `pnpm tauri dev` and `pnpm tauri build` from **PowerShell** (or VS Code's PowerShell terminal), as Git Bash's `/usr/bin/link.exe` shadows MSVC's `link.exe`.

1. **Install dependencies:**
   ```powershell
   pnpm install
   ```

2. **Start in development mode:**
   ```powershell
   pnpm tauri dev
   ```

3. **Build Windows installers (`.msi` / `.exe`):**
   ```powershell
   pnpm tauri build
   ```

4. **Frontend-only check (TypeScript + Vite):**
   ```powershell
   pnpm build
   ```

---

## Shortcuts & Controls

| Action | Shortcut / Control |
| --- | --- |
| Toggle Lock / Unlock | `Ctrl + Alt + C`, **Lock** / **Unlock** pill, or `Esc` |
| Previous / Next Day, Week, or Month | `←` / `→` |
| Scroll Time Grid (Day / Week) | `↑` / `↓` or Mouse Wheel / Touchpad |
| Switch View (`Day` / `Week` / `Month`) | `D` / `W` / `M` or `Ctrl + ↑` / `↓` |
| Reset to Current Date, Time & Zoom | `T` or **Reset** |
| Zoom Timebar Hours | Touchpad Pinch, `Ctrl + Scroll`, `Ctrl + +` / `-` / `0` |
| Move / Resize Calendar | Drag Header / Drag Any Edge or Corner |

---

## Architecture

```mermaid
flowchart LR
  UI["React 19 + TypeScript + Tailwind v4<br/>(Day / Week / Month Views & Unlock Pill)"] <-->|Tauri v2 IPC| Core["Rust Backend (lib.rs)"]
  Core --> Win32["Win32 Layer (win32/mod.rs)<br/>WorkerW / HWND_BOTTOM / TaskbarCreated / Startup"]
  Core --> DB["SQLite (rusqlite WAL)<br/>Local Cache & Offline Events"]
  Core --> Auth["PKCE OAuth 2.0 + Windows Credential Manager"]
  Core --> GCal["Google Calendar REST v3<br/>Two-Way Sync & Event CRUD"]
```

---

## Roadmap

- [x] **Phase 1:** Tauri v2 scaffold, Win32 `WorkerW` attachment & mode switching, system tray, and calendar UI.
- [x] **Phase 2:** Google Calendar OAuth 2.0 loopback login, Windows Credential Manager token storage, and SQLite two-way sync + CRUD.
- [x] **Phase 3:** Launch at Windows Startup toggle, Explorer-restart (`TaskbarCreated`) auto-reattachment, Google Calendar–style `Day`/`Week`/`Month` views, direct drag/resize, MIT `LICENSE`, and GitHub Actions release pipeline.

### Near Future Scope

- **Google Tasks Integration:** Sync and display tasks alongside calendar events via the Google Tasks REST API.
- **Notes Support:** Lightweight desktop notes (local SQLite-backed or Drive-synced, since Google Keep lacks a public consumer API).
- **Voice-Assisted Actions (CRUD):** Natural-language voice commands to create, update, or delete events with a mandatory human-in-the-loop confirmation step before committing changes.

---

## License

MIT — see [LICENSE](LICENSE).
