# LiveOS Desktop Architecture

LiveOS separates sensitive OS telemetry, credential management, and SQLite storage inside the Node/Electron **Main Process** while confining all UI rendering inside a **sandboxed Chrome renderer**.

## Process Boundaries

1. **Main Process (`main.js`):**
   - Polls foreground window metadata every `3s` via `get-windows` and monitors OS idle state (`300s` threshold via `electron.powerMonitor`).
   - Runs `browser/browserBridge.js` (`ws://127.0.0.1:32145`) to enrich browser apps (`Chrome`, `Edge`, `Brave`) with active tab domain, cleaned title, incognito flag, and optional Chrome **Gemini Nano** classification.
   - Manages two browser windows (`createWindow` for the main workspace and `createWidgetWindow` for the transparent always-on-top `#widget` orb), both hardened with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`, plus a Windows System Tray icon/menu and `app.requestSingleInstanceLock()` background lifecycle.
   - Excludes LiveOS's own windows (`isSelfWindow` checking `process.pid`) so clicking the app or orb never pollutes session logs.

2. **Preload Bridge (`preload.js`):**
   - Exposes the typed `window.liveOS` API over `contextBridge`.
   - Zero Node built-ins or `@google/genai` credentials cross into renderer JavaScript.
   - Critical planner and focus IPC endpoints enforce `assertTrustedIpcSender(event)`.

3. **Renderer Workspace (`frontend/src/`):**
   - Built with React 19, TypeScript 6, Vite 8 (`base: "./"` for Electron `file://` loading), and Tailwind CSS v4.
   - Routes `window.location.hash === "#widget"` to `FloatingWidget.tsx` and the primary window through `OnboardingFlow.tsx` into the 8-tab shell.

## Storage & Data Isolation (`database/`)

- Uses Node's built-in `node:sqlite` (`DatabaseSync`) with `PRAGMA journal_mode = WAL` and `PRAGMA foreign_keys = ON`.
- Stores runtime data inside `app.getPath("userData")` (`%APPDATA%/liveos-desktop/liveos.db` on Windows, configured via `"name": "liveos-desktop"` in `package.json`), keeping development data isolated from tests (`os.tmpdir()`) and side-by-side reference builds.
- Schema covers `15` tables: `sessions`, `tasks`, `task_steps`, `constraints`, `energy_preferences`, `activity_categories`, `activity_signatures`, `work_blocks`, `task_proposals`, `ai_privacy_ledger`, `corrections`, `plans`, `plan_blocks`, `focus_rules`, and `focus_saves`.
