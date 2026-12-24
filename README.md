# WinOnX 64

A lightweight, cross-platform **64-bit Wine bottle manager and Windows application launcher** for **macOS** and **Linux**, built as a modern open-source replica of WinOnX 64.

Run Windows `.exe` and `.msi` applications without buying a Windows license or running a heavy full-OS virtual machine.

## Features

- **Bottle (Virtual Windows Prefix) Management**: Create isolated 64-bit (`win64`) or 32-bit (`win32`) Wine bottles from presets (Productivity, .NET & Business, Legacy Windows 7, DirectX/Fullscreen), clone bottles, initialize/repair prefixes (`wineboot --init`), and simulate reboots (`wineboot -r`).
- **App Installer & Launcher**: Drag-and-drop or browse any `.exe`, `.msi`, or `.bat` file to run inside a bottle, pin apps with custom launch arguments/working directories, and **auto-scan** `drive_c/Program Files` to discover newly installed Windows programs.
- **Sandboxed Folder & Drive Mapping**: Inspired by WinOnX 64's sandbox security model — hide the host root `Z:\` drive by default and explicitly mount host directories to Windows drive letters (`D:\`–`Y:\`) via `dosdevices/` symlinks.
- **.NET (Wine Mono) & Runtime Integration**: Toggle Wine Mono, ESync, DPI/Retina scaling (`96`–`192` DPI), Virtual Windows Desktop resolutions, DLL overrides (`WINEDLLOVERRIDES`), and install Winetricks runtimes (`mono`, `gecko`, `corefonts`, `vcrun2019`, `dotnet48`, `dxvk`).
- **Built-in Windows Utilities & Live Process Monitor**: Launch `winecfg`, `explorer`, `cmd`, `notepad`, `regedit`, `control`, `taskmgr`, and `uninstaller` with one click; inspect running PIDs, terminate processes (`wineserver -k`), and stream real-time Wine console output.
- **Dual Mode**: Runs as a native **Electron desktop app** (`npm start`) or via the built-in **local web bridge** (`npm run web`).

## Quick Start

### 1. Install Dependencies

```bash
cd winonx64
npm install
# If npm blocks Electron's binary download script on npm 12+:
npm install-scripts approve electron && npm rebuild electron
```

### 2. Install Wine 64-bit (for executing Windows binaries)

**macOS (Homebrew):**
```bash
# On Apple Silicon (M1–M4), install Rosetta 2 first:
softwareupdate --install-rosetta

brew install --cask --no-quarantine wine-stable
brew install winetricks
```

**Ubuntu / Debian Linux:**
```bash
sudo dpkg --add-architecture i386
sudo apt update && sudo apt install -y wine64 wine32 winetricks
```

### 3. Run WinOnX 64

**Desktop App (Electron):**
```bash
npm start
```

**Local Web Mode (browser UI at `http://127.0.0.1:4176`):**
```bash
npm run web
```

### 4. Run Tests

```bash
npm test
```

### 5. Build Distributable Packages

```bash
npm run dist:mac    # macOS .dmg (Apple Silicon + Intel)
npm run dist:linux  # Linux .AppImage + .deb
```

## Project Architecture

```text
winonx64/
├── src/
│   ├── core/
│   │   ├── wineEngine.js      # Wine 64-bit detection, prefix init, drive symlinks, process runner, app scanner
│   │   ├── bottleStore.js     # Persistent bottle/app metadata store (~/.winonx64)
│   │   └── winonxService.js   # Unified controller shared by Electron IPC & HTTP bridge
│   ├── main/
│   │   ├── main.js            # Electron window, native dialogs, IPC handlers
│   │   └── preload.js         # Context-isolated preload bridge
│   ├── server/
│   │   ├── bridgeServer.js    # Local HTTP RPC + SSE event stream server
│   │   └── startWeb.js        # Standalone web bridge entry point
│   └── renderer/
│       ├── index.html         # Desktop app markup & modals
│       ├── styles.css         # macOS-inspired light/dark design system
│       ├── api.js             # Dual Electron IPC / HTTP+SSE transport
│       └── app.js             # Interactive UI controller
└── tests/
    └── winonx.test.js         # Node test runner unit & integration suite
```
