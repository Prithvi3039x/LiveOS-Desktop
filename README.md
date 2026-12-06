# LiveOS Desktop

> **Privacy-first desktop focus coach & goal planner** — turns goals into realistic constraint-aware schedules, classifies work context on-device with Chrome **Gemini Nano** and deterministic rules, protects attention with **Focus Guard**, and proves every cloud call in a verifiable **AI Privacy Ledger**.

LiveOS goes beyond passive time trackers. Instead of leaving users with raw app counts or sending unredacted screen data to the cloud, it connects **goal planning → live execution tracking → reality checks** locally inside Electron + SQLite, calling Google Gemini only with redacted summaries when cloud permissions are enabled.

---

## Key Capabilities

- **4-Tier Hybrid Activity Classification ([ai/categoryService.js](./ai/categoryService.js)):**
  - **Tier 0 (Privacy Filter):** Drops sensitive activity (`incognito`, password managers, banking portals, API secrets) locally before logging or AI processing.
  - **Tier 1 (Deterministic Rules):** `0 ms` local rules for developer IDEs, workspace tools, study platforms, and media apps while intentionally holding back ambiguous domains (e.g., `youtube.com`, `reddit.com`) for deeper context checks.
  - **Tier 2 (SHA-256 Signature Cache):** Caches normalized activity signatures in SQLite (`24h` TTL) and permanently learns when a user clicks **Wrong? Change category**.
  - **Tier 3 (Chrome Built-in AI — Gemini Nano):** Runs Chrome's on-device `LanguageModel` API inside the MV3 browser extension for private browser tab classification at zero cloud cost.
  - **Tier 4 (Redacted Google Gemini + Heuristic Fallback):** Only uncached ambiguous items reach `gemini-3.5-flash-lite` (if allowed in Hybrid mode), after local PII stripping.
- **Guided Goal-to-Action Coach ([frontend/src/components/GuidedPlanWizard.tsx](./frontend/src/components/GuidedPlanWizard.tsx), [ai/planningCoach.js](./ai/planningCoach.js)):**
  - **4-Step Wizard:** _Goal & Context → Clarify & Timed Steps → Reality Check_ (capacity vs fixed Constraints, Energy windows, and 7-day tracked baseline) _→ Time-Blocked Schedule & Commit_.
  - **Live Execution Tools:** _Start Guided Focus_ per block, automatic step completion sync, adaptive _Replan Remaining Day_, and an _"I'm Stuck"_ 5-minute unblock micro-coach.
- **Focus Guard & Floating AssistiveTouch Orb ([ai/focusGuard.js](./ai/focusGuard.js), [frontend/src/components/FloatingWidget.tsx](./frontend/src/components/FloatingWidget.tsx)):**
  - Always-on-top movable `56 × 56 px` status orb showing active app, classification `"Why"`, active Focus Guard drift progress, and a one-click **`Open App →`** shortcut.
- **Human-in-the-Loop Task Attribution ([ai/taskMatcher.js](./ai/taskMatcher.js)):**
  - Groups fragmented window switches into contiguous `work_blocks` (absorbing `<= 5 min` interruptions) and proposes goal links via local matching or Gemini function calling (`propose_task_match`) — never modifying goal effort without confirmation.
- **Verifiable Privacy Ledger & Granular Consent ([ai/redactor.js](./ai/redactor.js), [frontend/src/components/GeminiSection.tsx](./frontend/src/components/GeminiSection.tsx)):**
  - Masks `[PATH]`, `[EMAIL]`, URL paths/query strings, and `[SECRET]` tokens client-side, logs exact redacted JSON sent to Gemini, encrypts optional API keys via Electron `safeStorage`, and supports a one-click **Strict Local Mode** plus **4 Device + 4 Cloud** permission toggles.

---

## Architecture

```mermaid
flowchart LR
  OS["Active Window Polling (3s + PowerMonitor Idle)"] --> Core["Electron Main Process (main.js)"]
  Ext["Chrome / Edge / Brave MV3 Extension + Gemini Nano"] -->|"ws://127.0.0.1:32145"| Core
  Core --> Filter["Privacy Blocklist & PII Redactor (ai/redactor.js)"]
  Filter --> Cache["Rules Engine + SQLite 24h Signature Cache"]
  Cache -->|"Ambiguous & Hybrid ON"| Gemini["Google GenAI SDK (interactions.create, store: false)"]
  Gemini --> Ledger["AI Privacy Ledger (node:sqlite)"]
  Core --> Planner["Focus Guard & Guided Coach (planningCoach / localPlanner)"]
  Core <-->|"contextBridge window.liveOS"| UI["Sandboxed React + Tailwind UI & Floating Orb"]
```

---

## Google AI & Web Platform Stack

| Technology                                    | Role in LiveOS                                                                                                              | Location                                                             |
| :-------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------- |
| **Chrome Built-in AI (`Gemini Nano`)**        | On-device active browser tab classification (`LanguageModel` API)                                                           | [browser-extension/background.js](./browser-extension/background.js) |
| **`@google/genai` Interactions API**          | Structured JSON classification, planning, breakdown & `propose_task_match` function calling (`store: false`, Zod-validated) | [ai/geminiGateway.js](./ai/geminiGateway.js)                         |
| **Multi-Model Fallbacks**                     | Automatic capacity/transient failover across `gemini-3.5-flash-lite`, `gemini-3.8-flash`, and `gemini-4-hydrogen`           | [ai/geminiGateway.js](./ai/geminiGateway.js)                         |
| **Electron + React + SQLite (`node:sqlite`)** | Sandboxed desktop shell, `safeStorage` keychain encryption, local WAL SQLite storage                                        | [main.js](./main.js), [database/database.js](./database/database.js) |

---

## Repository Structure

```text
LiveOS-Desktop/
├── ai/                  # Redactor, keystore, rules, 4-tier classifier, Focus Guard, Guided Coach, Gemini & offline planners
├── browser/             # Local loopback WebSocket server (ws://127.0.0.1:32145)
├── browser-extension/   # Chrome / Edge / Brave Manifest V3 extension with Gemini Nano prompt classifier
├── database/            # node:sqlite connection manager, schema migrations (13 tables), and 7 repositories
├── docs/                # Detailed architecture, Figma flows, privacy, AI pipeline, and IPC specs (5 docs)
├── frontend/            # Sandboxed React 19 + TypeScript 6 + Tailwind v4 + Vite 8 desktop & widget UI
├── scripts/             # Clean Electron launcher helper
├── tests/               # Modular Node test suites covering database, privacy, AI, planner, IPC, and UI contracts
├── .github/workflows/   # Node 24 CI running ESLint, Prettier, automated tests, TypeScript check, and Vite build
├── main.js              # Electron window lifecycle, polling engine, widget bounds clamping, IPC handlers
├── preload.js           # Hardened contextBridge API surface
└── package.json         # Workspace scripts & electron-builder configuration
```

---

## Getting Started

### Prerequisites

- **Node.js `>= 24`** (uses built-in `node:sqlite` and `node:test`)
- **npm** (`>= 10`)

### 1. Install Dependencies

```bash
npm ci
npm --prefix frontend ci
```

### 2. Optional Environment Configuration

You can run completely offline in **Strict Local Mode** with zero API key, configure your key encrypted inside the app via **Gemini & Privacy → Developer Options** (Electron `safeStorage`), or copy the example file for local development:

```bash
cp .env.example .env
# Edit .env and add GEMINI_API_KEY=...
```

### 3. Build & Launch LiveOS

```bash
# Development mode (Vite HMR + Electron window + Floating Orb)
npm run dev

# Production build + Electron launch
npm run start:prod
```

### 4. Load the Chrome / Edge / Brave Extension (Optional Browser Context + Gemini Nano)

1. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the [`browser-extension/`](./browser-extension) folder.

---

## Testing, Linting & CI Verification

Every pull request and push to `main` runs both backend and frontend CI checks via [`.github/workflows/ci.yml`](./.github/workflows/ci.yml):

```bash
npm run lint                       # ESLint across desktop, AI, DB, browser, and tests
npm run format:check               # Prettier style verification
npm test                           # Node unit & integration suite (tests/*.test.js)
npm --prefix frontend run lint     # React + TypeScript ESLint checks
npm --prefix frontend run build    # TypeScript typecheck (tsc -b) + Vite production build
```

---

## Documentation Suite

- [Architecture & Process Isolation](./docs/ARCHITECTURE.md)
- [Hybrid Google AI Pipeline](./docs/HYBRID_AI_PIPELINE.md)
- [Privacy, PII Redaction & Audit Ledger](./docs/PRIVACY_AND_REDACTION.md)
- [Figma Design Alignment & User Flows](./docs/FIGMA_FLOWS_AND_UI.md)
- [IPC Channels & Browser Bridge Protocol](./docs/IPC_AND_BROWSER_BRIDGE.md)

---

## License

MIT — see [LICENSE](./LICENSE).
