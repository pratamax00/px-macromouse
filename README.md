# PX MacroMouse — MOFii M109 Macro Suite

Aplikasi desktop **Electron + Native Windows Hook Engine** untuk mouse wireless **MOFii M109 (6-Button, `VID_3151&PID_3020`)** yang tidak memiliki software macro resmi.

## Fitur Utama
- **Interactive 6-Button Remap**: Remap Left, Right, Middle, Side Forward (`X2`), Side Back (`X1`), Scroll Up, dan Scroll Down ke tombol keyboard/shortcut (`Ctrl+C`, `Alt+Tab`, media keys, dll.) atau tombol mouse lain.
- **Macro Studio + Live Recorder**: Rekam urutan klik mouse & ketikan keyboard secara live lengkap dengan delay (ms), atau susun langkah manual (`Key Tap`, `Mouse Click`, `Delay`, `Type Text`) dengan mode `Once`, `While Held`, atau `Toggle`.
- **Rapid Fire / Auto-Clicker**: Pengaturan interval klik (15–300 ms / hingga ~66 CPS) dengan mode `Hold` atau `Toggle`.
- **Per-App Profile Auto-Switch**: Otomatis berganti profil sesuai aplikasi/game `.exe` yang sedang aktif di layar.
- **System Tray & Panic Hotkey**: Berjalan ringan di background (System Tray), mendukung *Start with Windows*, dan tombol darurat **`Ctrl + Alt + P`** untuk pause/resume engine seketika.

> **Catatan:** Tombol **DPI** pada MOFii M109 diproses langsung di hardware mouse dan tidak mengirim sinyal ke Windows, sehingga tidak dapat di-remap lewat software.

## Arsitektur
- `native/MouseEngine.cs` — Low-level Windows input hook (`WH_MOUSE_LL`, `WH_KEYBOARD_LL`), `SendInput`, foreground app watcher, dan detector USB `VID_3151&PID_3020` (di-compile dengan `csc.exe` bawaan Windows .NET 4.x).
- `electron/` — Main process, System Tray, config persistence (`%APPDATA%/px-macromouse/config.json`), dan IPC bridge.
- `renderer/` — UI modern dark-mode dengan ilustrasi interaktif MOFii M109.

## Build Otomatis via GitHub Actions
Setiap push ke branch `main` otomatis menjalankan workflow `.github/workflows/build-windows.yml` di runner `windows-latest` dan menghasilkan:
- `PX-MacroMouse-<version>-nsis-x64.exe` (Installer)
- `PX-MacroMouse-<version>-portable-x64.exe` (Portable)

Download hasil build di tab **Actions** → workflow terbaru → **Artifacts (`PX-MacroMouse-Windows-x64`)**, atau di tab **Releases** saat push tag `v*`.
