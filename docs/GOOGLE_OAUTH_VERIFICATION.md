# Google OAuth Production Verification & Public Distribution Checklist

LiveOS Desktop uses Google OAuth 2.0 **PKCE** over a loopback redirect (`http://127.0.0.1`) with strictly read-only scopes:

- `https://www.googleapis.com/auth/calendar.readonly`
- `https://www.googleapis.com/auth/userinfo.email`

No events are ever created, edited, or deleted. Tokens stay encrypted on-device via Electron `safeStorage`.

## Why Users See "Google hasn't verified this app"

While the Google Cloud OAuth Consent Screen stays in **Testing** mode:

- Only accounts manually listed under **Test users** can sign in.
- Users see Google's unverified-app interstitial banner.

> Note: Submitting for OAuth verification happens inside your Google Cloud Console and requires a public homepage, privacy policy URL, and demo video — it cannot be completed automatically from code.

## Verification Checklist (Google Cloud Console)

1. **Public Homepage & Privacy Policy**
   - Host a public HTTPS homepage describing LiveOS Desktop.
   - Host a Privacy Policy page summarizing local-first SQLite storage, read-only `calendar.readonly` usage, `safeStorage` token encryption, and zero third-party resale/ads.
   - Register both URLs and verify domain ownership in Google Search Console.
2. **OAuth Consent Screen (`Google Auth Platform → Branding / Audience`)**
   - Set **User type** to **External**.
   - Upload app icon (`build/icon.png`), fill support email and developer contact email.
   - Add authorized domain(s) matching the hosted privacy policy.
3. **Scope Justification (`calendar.readonly`)**
   - Explain clearly that LiveOS reads busy slots for the next 7 days solely to prevent scheduling Guided Plan blocks over fixed meetings/classes on the user's own computer.
   - Record a short unlisted YouTube video demonstrating:
     1. Clicking **Connect Google Calendar** in LiveOS Constraints.
     2. The exact OAuth consent screen showing `calendar.readonly`.
     3. Synced read-only meetings appearing in the local Constraints list.
     4. Clicking **Disconnect** to revoke tokens cleanly.
4. **Publish & Wait for Review**
   - Switch status from **Testing** → **In Production** and submit for verification.
5. **Client Secret / Public Users Note**
   - Packaged `.exe` builds exclude `.env` (`"!.env"`, `"!**/.env"`, `"!**/.env.*"`).
   - Public users can always choose between:
     - **Google Calendar OAuth** (once verified, or using their own Desktop OAuth Client ID),
     - **Private HTTPS iCal (`.ics`) URL**, or
     - **Offline `.ics` file import** (works even in Strict Local Mode with zero Google account).
   - Similarly, for **Gemini cloud calls**, users can either run free offline **Strict Local Mode** + Chrome **Gemini Nano** or save their own **Google AI Studio API Key** encrypted via `safeStorage` (no developer API key is bundled in public releases).
