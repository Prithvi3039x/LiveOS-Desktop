# Privacy, PII Redaction, and Auditability

LiveOS is engineered so sensitive personal context stays strictly inside local SQLite (`database/database.js`), and any optional cloud request can be inspected byte-for-byte.

## 1. Hard Privacy Blocklist (`ai/redactor.js`)

Before classification or logging occurs, `isSensitiveActivity()` drops sensitive activity from AI analysis and masks window details locally when matching:

- Private browsing (`incognito` / `inprivate` / `private browsing`)
- Password managers (`1password`, `bitwarden`, `keepass`, `lastpass`, `dashlane`, `authenticator`)
- Banking / payment portals and token/vault titles

## 2. Client-Side PII Stripping (`redactActivity` & `cleanText`)

Before any payload is sent to Google Gemini:

- Windows (`C:\Users\...`) and POSIX (`/Users/...`, `/home/...`) paths are replaced with `[PATH]`.
- Email addresses are replaced with `[EMAIL]`.
- Full URLs are stripped down to hostname only (`github.com`), removing paths and query parameters.
- API keys / tokens (`AIza...`, `sk-...`, `ghp_...`) are masked as `[SECRET]`.
- Window titles are trimmed and truncated (`<= 140` chars).

## 3. Verifiable AI Privacy Ledger (`ai_privacy_ledger`)

Every `runInteraction()` execution wraps its try/finally block with `recordLedger()`, recording:

- Exact `model` used and `reason` (e.g., _Ambiguous activity classification_)
- Exact serialized JSON `payload_sent`
- Explicit list of `withheld_fields` kept off the network
- Execution `status` and round-trip `latency_ms`

Users can export the audit log as JSON or clear it from **Gemini & Privacy**.

## 4. Credential Protection & Granular Consent (`ai/keyStore.js`)

- Gemini API keys, Google OAuth Calendar tokens (`calendar.readonly`), and private `.ics` feed URLs are encrypted via Electron `safeStorage` in the OS keychain (`gemini_key.enc`, `calendar_secrets.enc`). Outside Electron or when encryption is unavailable, credentials stay strictly in memory rather than plaintext disk storage.
- Users can toggle **Strict Local Mode** (`local_only`) globally or disable individual device/cloud scopes (`activityTracking`, `browserBridge`, `focusNotifications`, `floatingWidget`, `cloudClassification`, `cloudTaskMatching`, `cloudWeeklySummary`, `cloudPlanning`, `cloudCalendarSync`). Remote HTTPS `.ics` calendar URLs also enforce SSRF blocks against non-HTTPS schemes and loopback/private/link-local addresses.
