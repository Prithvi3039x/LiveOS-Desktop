# Browser Extension Store Publishing Guide (\$0 Free Options)

LiveOS ships the **LiveOS Browser Bridge** Manifest V3 extension bundled directly inside `resources/browser-extension/` so users on Chrome, Brave, and Edge can load it unpacked in 15 seconds with **\$0** developer fees.

When you want store listings without paying Google's \$5 Chrome Web Store fee, build ready-to-upload store `.zip` archives with:

```bash
npm run package:extension
```

This creates:

- `dist/extensions/liveos-edge-chrome-mv3.zip` — Microsoft Edge Add-ons & Chrome/Brave MV3 format.
- `dist/extensions/liveos-firefox-mv3.zip` — Firefox Add-ons (AMO) MV3 format with `background.scripts` and `browser_specific_settings.gecko`.

> Note: Creating developer accounts and uploading packages happens on the store portals below and cannot be automated from code.

## 1. Microsoft Edge Add-ons (\$0 Fee)

1. Register at Microsoft Partner Center (`Edge Add-ons`).
2. Upload `dist/extensions/liveos-edge-chrome-mv3.zip`.
3. Permission justifications:
   - `tabs`: Reads active tab hostname and title solely to send context to the user's local desktop app (`ws://127.0.0.1:32145`).
   - `alarms`: Keeps the MV3 service worker connected cleanly to loopback.
   - `storage`: Stores local bridge metadata/state only.
4. Confirm in Privacy Disclosures that **zero data leaves the user's device** (no external servers, no analytics, no cookies/history).

## 2. Firefox Add-ons / AMO (\$0 Fee)

1. Register at `addons.mozilla.org/developers`.
2. Upload `dist/extensions/liveos-firefox-mv3.zip`.
3. Because `background.js` contains no remote code or obfuscation, upload source directly if requested by reviewers.
4. Note that Chrome's built-in **Gemini Nano** `LanguageModel` API is Chromium-only; on Firefox, tab context still streams locally and classification falls back cleanly to LiveOS rules + cache (+ optional Gemini if Hybrid Mode is enabled).
