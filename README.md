# DeskCal

A lightweight, interactive Windows desktop wallpaper calendar built with **Tauri v2 (Rust)**, **React**, **TypeScript**, and **Tailwind CSS**.

DeskCal attaches behind your Windows desktop icons using the Win32 `WorkerW` desktop layer so your files and shortcuts remain clickable, while letting you toggle into Edit Mode anytime with a hotkey or system tray click.

---

## Features (Current)

- **Live Desktop Wallpaper Layer:** Attaches to the Win32 `WorkerW` layer behind desktop icons (with a safe fallback mode if `WorkerW` is unavailable).
- **Click-Through & Edit Modes:**
  - **Wallpaper Mode (Default):** Transparent, click-through overlay behind your desktop icons.
  - **Edit Mode (`Ctrl + Alt + C` or Tray Click):** Elevates focus so you can add, edit, or delete events, adjust settings, and browse months. Press `Esc` or `Ctrl + Alt + C` to lock back to Wallpaper Mode.
- **Monthly View with Upcoming Focus:** Highlights today and upcoming days while dimming past days, and automatically extends into the next month's week near month-end.
- **Configurable Layout:** Adjust left/right/top/bottom margins (defaults to `210px` left margin to keep left-side desktop icon columns clear), backdrop opacity, light/dark text contrast, Monday/Sunday week start, and target monitor.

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

1. **Install dependencies:**
   ```powershell
   pnpm install
   ```

2. **Start in development mode:**
   *(Open a fresh terminal after installing Rust / Build Tools so `cargo` is in `PATH`.)*
   ```powershell
   pnpm tauri dev
   ```

3. **Build a release binary / installer (`.msi` / `.exe`):**
   ```powershell
   pnpm tauri build
   ```

4. **Frontend-only check (TypeScript + Vite):**
   ```powershell
   pnpm build
   ```

---

## Usage

- **Toggle Edit Mode:** Press `Ctrl + Alt + C` or left-click the **DeskCal** icon in the Windows System Tray.
- **Lock back to Wallpaper Mode:** Press `Esc` (or `Ctrl + Alt + C` again) or click **Lock**.
- **System Tray Menu:** Right-click the tray icon to *Toggle Edit Mode*, *Re-attach to Desktop*, or *Quit DeskCal*.

---

## Architecture

```mermaid
flowchart LR
  UI["React 19 + TypeScript + Tailwind v4<br/>(Full-Width 4-Week Grid & Unlock Pill)"] <-->|Tauri v2 IPC| Core["Rust Backend (lib.rs)"]
  Core --> Win32["Win32 Layer (win32/mod.rs)<br/>WorkerW / HWND_BOTTOM / TaskbarCreated / Startup"]
  Core --> DB["SQLite (rusqlite WAL)<br/>Local Cache & Offline Events"]
  Core --> Auth["PKCE OAuth 2.0 + Windows Credential Manager"]
  Core --> GCal["Google Calendar REST v3<br/>Two-Way Sync & Event CRUD"]
```

---

## Roadmap

- [x] **Phase 1:** Tauri v2 scaffold, Win32 `WorkerW` attachment & mode switching, system tray, and minimalist calendar UI.
- [x] **Phase 2:** Google Calendar OAuth 2.0 loopback login, Windows Credential Manager token storage, and SQLite two-way sync + CRUD.
- [x] **Phase 3:** Launch at Windows Startup toggle, Explorer-restart (`TaskbarCreated`) auto-reattachment, MIT `LICENSE`, and GitHub Actions release pipeline.

### Near Future Scope

- **Google Tasks Integration:** Sync and display tasks alongside calendar events via the Google Tasks REST API.
- **Notes Support:** Lightweight desktop notes (local SQLite-backed or Drive-synced, since Google Keep lacks a public consumer API).
- **Voice-Assisted Actions (CRUD):** Natural-language voice commands to create, update, or delete events with a mandatory human-in-the-loop confirmation step before committing changes.
