# LiveOS Desktop

**Privacy-first desktop focus coach & goal planner** — turns goals into realistic schedules using local Chrome Gemini Nano, Focus Guard, and auditable Google Gemini reasoning.

## Architecture Overview

LiveOS combines local activity capture, client-side PII redaction, SQLite storage (`node:sqlite`), on-device classification (rules, 24-hour signature cache, and Chrome Built-in AI `Gemini Nano`), and redacted Google GenAI planning & coaching:

- `database/` — SQLite schema migrations, session analytics, planning, work blocks, proposals, privacy ledger, and persisted guided plans.
- `ai/` — PII redactor, encrypted OS keychain storage (`safeStorage`), rules engine, signature cache, Focus Guard, session grouper, and Google GenAI / offline fallback planners.
- `browser/` & `browser-extension/` — Local loopback WebSocket bridge (`ws://127.0.0.1:32145`) and Chrome/Edge/Brave MV3 extension with on-device Gemini Nano classification.
- `frontend/` — Electron renderer built with React, TypeScript, Tailwind CSS, onboarding permissions, interactive timeline, Guided Goal-to-Action wizard, and floating AssistiveTouch-style orb.

## License

MIT — see [LICENSE](./LICENSE).
