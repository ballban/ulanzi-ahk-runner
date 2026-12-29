# ulanzi-ahk-runner

![AHK Runner Banner](./docs/banner.jpg)

<p>
  <strong>English</strong> · <a href="./README.zh.md">简体中文</a>
</p>

[![License: MITNC-1.1](https://img.shields.io/badge/License-MITNC--1.1-red.svg)](https://github.com/the-shop/mitnc/blob/v1.1/LICENSE)

A **UlanziDeck (Ulanzi Studio)** plugin released under **MITNC-1.1** (source-available) that provides one-key-per-script start/stop control for **AutoHotkey v2**, keeping each key's icon and label synced with the real process state.

- **Press once**: Spawns the configured `.ahk` script as a child process and switches the key to **Running** (highlighted icon + optional custom text).
- **Press again**: Immediately terminates that child process and switches the key back to **Stopped** (dim icon + optional custom text).
- **Automatic state recovery**: When the script finishes on its own, crashes, or is closed from the system tray / Task Manager, the plugin detects process exit and resets the key to **Stopped**.
- **Zero background setup**: No always-on master AHK script and no `F13`–`F24` hotkey bindings required.

---

## Requirements

- Windows 10 / 11
- [Ulanzi Studio](https://www.ulanzi.cn/software/ulanzi_studio) (`>= 2.1.0`)
- [AutoHotkey v2](https://www.autohotkey.com/) (default path: `C:\Program Files\AutoHotkey\v2\AutoHotkey64.exe`)
- [Node.js](https://nodejs.org/) (v18+ recommended, only needed for development / installing dependencies)

---

## Project Structure

```text
ulanzi-ahk-runner/
├── com.ballban.ahkrunner.ulanziPlugin/     # Ready-to-install Ulanzi Studio plugin bundle
│   ├── manifest.json                       # Plugin manifest
│   ├── en.json / zh_CN.json                # Localization files
│   ├── package.json                        # Plugin dependency (ws)
│   ├── assets/icons/                       # Default two-state SVG icons (customizable)
│   ├── libs/                               # Official UlanziDeckPlugin-SDK frontend libs (Apache-2.0)
│   ├── plugin/
│   │   ├── app.js                          # Node.js main service entry point
│   │   ├── processManager.js               # Process lifecycle (Map<context, Entry>, kill/taskkill)
│   │   ├── argsParser.js                   # CLI argument parser (quotes & spaces supported)
│   │   └── ulanzi-api/                     # Official UlanziDeckPlugin-SDK Node lib (Apache-2.0)
│   └── property-inspector/toggle/          # Right-hand Property Inspector UI
├── scripts/
│   ├── install-dev.ps1                     # Dev install script (copy / symlink)
│   └── test-verify.mjs                     # End-to-end verification against a mock WebSocket host
├── test-scripts/                           # Sample AutoHotkey v2 test scripts
│   ├── long_running.ahk
│   └── auto_exit.ahk
├── LICENSE                                 # MITNC-1.1 License
├── README.md                               # English documentation (main)
└── README.zh.md                            # Simplified Chinese documentation
```

---

## Installation & Debugging

### Option 1: Install Script (Recommended)

Run from the repository root in PowerShell:

```powershell
# Copy into %APPDATA%\Ulanzi\UlanziDeck\Plugins\
.\scripts\install-dev.ps1

# Or symlink / junction for live development (just restart Ulanzi Studio after edits)
.\scripts\install-dev.ps1 -Symlink
```

The script automatically checks and installs the plugin's production dependency (`ws`) inside `com.ballban.ahkrunner.ulanziPlugin`.

### Option 2: Manual Install

1. Install plugin dependencies:
   ```powershell
   cd com.ballban.ahkrunner.ulanziPlugin
   npm install --omit=dev
   ```
2. Copy the entire `com.ballban.ahkrunner.ulanziPlugin` folder to:
   ```text
   %APPDATA%\Ulanzi\UlanziDeck\Plugins\
   ```
3. Restart Ulanzi Studio.

### Debugging Flags (Optional)

Launch Ulanzi Studio with the official debug flags:

```text
"C:\...\Ulanzi Studio.exe" --log --webRemoteDebug --nodeRemoteDebug
```

- Property Inspector (HTML): open `http://localhost:9292`
- Main service (Node.js): open `chrome://inspect` in Chrome

---

## Configuration

Drag **AHK Runner → AHK Script Toggle** onto a key, then configure it in the right-hand Property Inspector:

| Field | Required | Description |
| --- | --- | --- |
| `.ahk Script Path` | Yes | Target AutoHotkey v2 script file. Paste a path or click the browse icon. |
| `Extra Arguments` | No | Optional CLI arguments passed to the script. Single/double quotes are supported, e.g. `--mode fast "my file.txt"`. |
| `Key Override` | No | Per-key AutoHotkey executable override. Leave blank to inherit the global default. |
| `Global Default` | No | Saved in plugin global settings. Defaults to `C:\Program Files\AutoHotkey\v2\AutoHotkey64.exe`. |

> Tip: The plugin sends the `.ahk` script filename (without extension) via `setStateIcon` as the default key text. You can also customize the key title and replace either state icon directly inside Ulanzi Studio. Built-in default icons live at `assets/icons/state-stopped.png` (state `0`) and `assets/icons/state-running.png` (state `1`), alongside their `.svg` sources.

---

## Process Management & Safety

- Spawns each script with `child_process.spawn(ahkPath, [scriptPath, ...args], { windowsHide: true, cwd: path.dirname(scriptPath) })`.
- Tracks running instances in `Map<context, Entry>`, allowing multiple keys to run different scripts (or separate instances) independently.
- Stops a script with `child.kill()` first, then falls back to `taskkill /PID <pid> /T /F` if `kill()` fails or the process is still alive after 500 ms.
- Terminates associated running scripts automatically on key removal (`clear`) and on plugin shutdown (`SIGINT` / `SIGTERM` / `exit` / WebSocket close) to prevent orphan processes.
- Shows `$UD.toast(...)` and `$UD.showAlert(context)` while staying in the stopped state when the script path is empty, missing, or the AutoHotkey executable cannot be found.
- Runs without elevation; child processes inherit Ulanzi Studio's privilege level.

---

## Automated Verification

The repository includes an end-to-end test script that mocks the Ulanzi Studio WebSocket protocol and launches the real `AutoHotkey64.exe` binary to verify:

1. Starting a long-running script transitions the key to `state=1` with a live AHK process.
2. Pressing again terminates the process and returns the key to `state=0`.
3. Starting a short-lived script with quoted arguments passes arguments accurately and auto-resets to `state=0` on exit.
4. Empty script path, missing script file, and invalid AHK override trigger `toast` + `showAlert` and stay stopped.
5. Receiving `clear` terminates any still-running process bound to that key.

Run it with:

```powershell
node scripts/test-verify.mjs
```

---

## Customizing the Namespace (Forking)

If you want to publish under your own namespace, update these locations together:

- Plugin folder name: `com.<author>.ahkrunner.ulanziPlugin`
- `manifest.json`: `Author`, `UUID` (4 dot-separated segments), and `Actions[0].UUID` (5+ segments)
- `plugin/app.js`: `PLUGIN_UUID`
- `property-inspector/toggle/inspector.js`: the Action UUID passed to `$UD.connect(...)`

---

## Credits & License

- Original code in this repository is licensed under the [MIT + No Capture License (MITNC-1.1)](./LICENSE) (`LicenseRef-MITNC-1.1`, a source-available license — not OSI Open Source; from [the-shop/mitnc](https://github.com/the-shop/mitnc)).
- `com.ballban.ahkrunner.ulanziPlugin/libs/` and `com.ballban.ahkrunner.ulanziPlugin/plugin/ulanzi-api/` come from the official [UlanziDeckPlugin-SDK](https://github.com/UlanziTechnology/UlanziDeckPlugin-SDK) and remain under their original **Apache License 2.0** (not covered by MITNC-1.1).
