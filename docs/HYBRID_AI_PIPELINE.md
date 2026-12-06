# Hybrid Google AI Pipeline

LiveOS uses a tiered inference waterfall so routine desktop tracking runs at zero latency and zero API cost on-device, while complex multi-variable planning uses redacted Google Gemini calls when permitted.

## Activity Classification Tiers (`ai/categoryService.js`)

| Tier         | Mechanism                                              | Cost / Network                  | Trigger Condition                                                                           |
| :----------- | :----------------------------------------------------- | :------------------------------ | :------------------------------------------------------------------------------------------ |
| **Tier 0**   | Privacy Blocklist (`ai/redactor.js`)                   | `0 ms`, Local                   | Password managers, banking domains, incognito, secrets                                      |
| **Tier 1**   | Deterministic Rules (`ai/rulesEngine.js`)              | `0 ms`, Local                   | Known IDEs, office/design apps, code/research/streaming domains                             |
| **Tier 2**   | SHA-256 Signature Cache (`activity_signatures`)        | `~1 ms`, Local SQLite           | Matching normalized app + domain + title pattern within `24h` TTL or manual user correction |
| **Tier 3**   | Chrome Built-in AI (`Gemini Nano` via `LanguageModel`) | On-device Browser               | Ambiguous domains (e.g., `youtube.com`, `reddit.com`) when confidence `>= 0.75`             |
| **Tier 4**   | Google Gemini Cloud (`gemini-3.5-flash-lite`)          | Redacted HTTPS (`store: false`) | Uncached ambiguous titles when `aiMode === "hybrid"` and `cloudClassification` is enabled   |
| **Fallback** | Title Keyword Heuristics (`ai/rulesEngine.js`)         | `0 ms`, Local                   | Strict Local Mode, disabled permission, or cloud unavailability                             |

## Structured Cloud Reasoning (`ai/geminiGateway.js`)

Cloud reasoning tasks use `@google/genai` `interactions.create` with `store: false`, strict JSON Schemas validated via Zod, and transient-error model failover across:

1. `gemini-3.5-flash-lite`
2. `gemini-3.8-flash`
3. `gemini-4-hydrogen`

Supported cloud workflows (each paired with a deterministic local fallback in `ai/localPlanner.js`):

- **Task-Match Proposals:** `propose_task_match` function calling (`>= 0.75` confidence) requiring user confirmation (`Yes, link` / `Dismiss`).
- **Guided Coach:** Goal scope clarification, constraint- and energy-aware time blocking, remaining-day adaptive replanning, and 5-minute unblock micro-steps.
- **Goal Breakdown & Reviews:** Multi-step decomposition (`4–7` steps) and Weekly Energy Reality Check.
