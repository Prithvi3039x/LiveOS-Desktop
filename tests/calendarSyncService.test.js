const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const { initDatabase, closeDatabase } = require("../database/database");
const planningRepo = require("../database/planningRepository");
const privacyLedgerRepo = require("../database/privacyLedgerRepository");
const keyStore = require("../ai/keyStore");
const calendarSyncService = require("../ai/calendarSyncService");

test("calendarSyncService enforces SSRF rules, executes OAuth PKCE, syncs ICS feeds, and revokes cleanly", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-gcal-sync-"));
  const localDataDir = path.join(__dirname, "..", ".local-data");
  const hadLocalData = fs.existsSync(localDataDir);
  const prevSettings = keyStore.loadSettings();

  try {
    initDatabase(path.join(tmpDir, "test.db"));
    keyStore.saveSettings({
      aiMode: "hybrid",
      onboardingCompleted: true,
      permissions: { cloudCalendarSync: true },
    });

    // SSRF & protocol guards
    assert.throws(() => calendarSyncService.validateRemoteIcsUrl("http://example.com/cal.ics"));
    assert.throws(() => calendarSyncService.validateRemoteIcsUrl("file:///etc/passwd"));
    assert.throws(() => calendarSyncService.validateRemoteIcsUrl("https://localhost/cal.ics"));
    assert.throws(() => calendarSyncService.validateRemoteIcsUrl("https://127.0.0.1/cal.ics"));
    assert.throws(() => calendarSyncService.validateRemoteIcsUrl("https://169.254.169.254/latest"));
    assert.throws(() => calendarSyncService.validateRemoteIcsUrl("https://10.0.0.5/cal.ics"));
    assert.throws(() =>
      calendarSyncService.validateRemoteIcsUrl("https://[::ffff:127.0.0.1]/cal.ics")
    );
    assert.strictEqual(
      calendarSyncService.validateRemoteIcsUrl("webcal://calendar.google.com/cal/basic.ics"),
      "https://calendar.google.com/cal/basic.ics"
    );

    // Seed a manual constraint that must never be overwritten by calendar syncs
    const manual = planningRepo.createConstraint({
      label: "Evening Gym",
      startTime: "18:00",
      endTime: "19:00",
      notes: "Manual recurring",
    });

    // Configure OAuth Desktop Client ID in safeStorage/memory fallback
    calendarSyncService.saveGoogleOAuthClient({
      clientId: "test-client-id.apps.googleusercontent.com",
      clientSecret: "desktop-pkce-optional",
    });

    const today = new Date();
    const evStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 11, 0, 0);
    const evEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12, 0, 0);

    const revokedTokens = [];
    const mockFetch = async (url, init = {}) => {
      const urlStr = String(url);
      if (urlStr === "https://oauth2.googleapis.com/token") {
        const bodyParams = new URLSearchParams(init.body || "");
        assert.strictEqual(
          bodyParams.get("client_id"),
          "test-client-id.apps.googleusercontent.com"
        );
        assert.ok(bodyParams.get("code_verifier") || bodyParams.get("refresh_token"));
        return {
          ok: true,
          status: 200,
          json: async () => ({
            access_token: "access-tok-123",
            refresh_token: "refresh-tok-456",
            expires_in: 3600,
          }),
        };
      }
      if (urlStr === "https://www.googleapis.com/oauth2/v2/userinfo") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ email: "prithvi@example.com" }),
        };
      }
      if (urlStr.includes("/users/me/calendarList")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [{ id: "primary", summary: "Prithvi Main", primary: true }],
          }),
        };
      }
      if (urlStr.includes("/calendars/primary/events")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                id: "gcal-1",
                summary: "Architecture Review",
                location: "Meet",
                start: { dateTime: evStart.toISOString() },
                end: { dateTime: evEnd.toISOString() },
              },
              {
                id: "gcal-declined",
                summary: "Optional Coffee",
                attendees: [{ self: true, responseStatus: "declined" }],
                start: { dateTime: evStart.toISOString() },
                end: { dateTime: evEnd.toISOString() },
              },
              {
                id: "gcal-free",
                summary: "Out of office note",
                transparency: "transparent",
                start: { dateTime: evStart.toISOString() },
                end: { dateTime: evEnd.toISOString() },
              },
            ],
          }),
        };
      }
      if (urlStr === "https://oauth2.googleapis.com/revoke") {
        revokedTokens.push(init.body);
        return { ok: true, status: 200, json: async () => ({}) };
      }
      if (urlStr === "https://calendar.google.com/calendar/ical/secret/basic.ics") {
        const y = today.getFullYear();
        const m = String(today.getMonth() + 1).padStart(2, "0");
        const d = String(today.getDate()).padStart(2, "0");
        const icsBody = [
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "BEGIN:VEVENT",
          "UID:ics-ev-1",
          `DTSTART:${y}${m}${d}T150000`,
          `DTEND:${y}${m}${d}T160000`,
          "SUMMARY:ICS Lecture",
          "END:VEVENT",
          "END:VCALENDAR",
        ].join("\r\n");
        return {
          ok: true,
          status: 200,
          headers: { get: () => String(Buffer.byteLength(icsBody)) },
          text: async () => icsBody,
        };
      }
      throw new Error(`Unexpected fetch URL in test: ${urlStr}`);
    };

    const connectResult = await calendarSyncService.connectGoogleOAuth({
      fetchFn: mockFetch,
      openExternalFn: async (authUrlString) => {
        const parsed = new URL(authUrlString);
        assert.ok(parsed.searchParams.get("scope").includes("calendar.readonly"));
        assert.strictEqual(parsed.searchParams.get("code_challenge_method"), "S256");
        const redirectUri = parsed.searchParams.get("redirect_uri");
        const state = parsed.searchParams.get("state");

        await new Promise((resolve, reject) => {
          const cbUrl = `${redirectUri}?code=auth-code-xyz&state=${encodeURIComponent(state)}`;
          http
            .get(cbUrl, (res) => {
              res.resume();
              res.on("end", resolve);
            })
            .on("error", reject);
        });
      },
    });

    assert.strictEqual(connectResult.ok, true);
    assert.strictEqual(connectResult.syncedCount, 1);
    assert.strictEqual(connectResult.status.provider, "google_oauth");
    assert.strictEqual(connectResult.status.accountEmail, "prithvi@example.com");
    assert.strictEqual(connectResult.status.calendars.length, 1);

    const afterOAuth = planningRepo.getConstraints();
    assert.ok(afterOAuth.some((c) => c.id === manual.id && c.source === "manual"));
    assert.ok(
      afterOAuth.some((c) => c.label === "Architecture Review" && c.source === "gcal_oauth")
    );
    assert.strictEqual(
      afterOAuth.some((c) => c.label === "Optional Coffee" || c.label === "Out of office note"),
      false
    );

    // Privacy Ledger must log read-only sync without exposing secrets
    const ledger = privacyLedgerRepo.getPrivacyLedger(10);
    assert.ok(ledger.some((entry) => entry.provider === "Google Calendar API"));

    // Remote ICS feed sync works and respects Strict Local Mode
    const icsRes = await calendarSyncService.saveAndSyncIcsFeed(
      "https://calendar.google.com/calendar/ical/secret/basic.ics",
      { fetchFn: mockFetch }
    );
    assert.strictEqual(icsRes.ok, true);
    assert.ok(icsRes.constraints.some((c) => c.label === "ICS Lecture" && c.source === "gcal_ics"));

    // Strict Local Mode blocks remote sync cleanly without wiping cached events, while offline .ics import succeeds
    keyStore.saveSettings({ aiMode: "local_only" });
    const blockedRemote = await calendarSyncService.syncActiveCalendar({ fetchFn: mockFetch });
    assert.strictEqual(blockedRemote.ok, false);
    assert.ok(blockedRemote.error.includes("Strict Local Mode"));
    assert.ok(planningRepo.getConstraints().some((c) => c.label === "ICS Lecture"));

    const y = today.getFullYear();
    const m = String(today.getMonth() + 1).padStart(2, "0");
    const d = String(today.getDate()).padStart(2, "0");
    const offlineImport = calendarSyncService.importIcsContent(
      [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "BEGIN:VEVENT",
        "UID:offline-1",
        `DTSTART:${y}${m}${d}T163000`,
        `DTEND:${y}${m}${d}T171500`,
        "SUMMARY:Offline Exam Slot",
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n"),
      { fileName: "exams.ics" }
    );
    assert.strictEqual(offlineImport.ok, true);
    assert.ok(
      offlineImport.constraints.some(
        (c) => c.label === "Offline Exam Slot" && c.source === "ics_file"
      )
    );

    // Disconnect revokes OAuth token, clears synced items, and keeps manual constraints intact
    const disconnected = await calendarSyncService.disconnectCalendar({
      clearEvents: true,
      fetchFn: mockFetch,
    });
    assert.strictEqual(disconnected.ok, true);
    assert.strictEqual(revokedTokens.length, 1);
    assert.strictEqual(disconnected.status.provider, "none");
    assert.strictEqual(disconnected.constraints.length, 1);
    assert.strictEqual(disconnected.constraints[0].label, "Evening Gym");
  } finally {
    await calendarSyncService.disconnectCalendar({ clearEvents: false });
    calendarSyncService.clearGoogleOAuthClient();
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (!hadLocalData && fs.existsSync(localDataDir)) {
      fs.rmSync(localDataDir, { recursive: true, force: true });
    } else {
      keyStore.saveSettings(prevSettings);
    }
  }
});

test("calendarSyncService coalesces concurrent syncs and clears OAuth tokens on Client ID change", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-gcal-lock-"));
  const localDataDir = path.join(__dirname, "..", ".local-data");
  const hadLocalData = fs.existsSync(localDataDir);
  const prevSettings = keyStore.loadSettings();

  try {
    initDatabase(path.join(tmpDir, "test.db"));
    keyStore.saveSettings({
      aiMode: "hybrid",
      onboardingCompleted: true,
      permissions: { cloudCalendarSync: true },
      calendarSync: { provider: "google_oauth", accountEmail: "old@example.com" },
    });
    calendarSyncService.saveGoogleOAuthClient({
      clientId: "old-client-123456.apps.googleusercontent.com",
    });
    keyStore.saveCalendarSecrets({
      oauthTokens: {
        accessToken: "stale-access",
        refreshToken: "stale-refresh",
        expiresAt: Date.now() + 3600_000,
        accountEmail: "old@example.com",
      },
    });

    // Changing Client ID clears stale tokens and resets active google_oauth status
    const afterSwap = calendarSyncService.saveGoogleOAuthClient({
      clientId: "new-client-999999.apps.googleusercontent.com",
    });
    assert.strictEqual(afterSwap.provider, "none");
    assert.strictEqual(afterSwap.accountEmail, null);
    assert.strictEqual(keyStore.loadCalendarSecrets()?.oauthTokens || null, null);

    // Concurrent ICS sync calls share one network fetch
    const today = new Date();
    const y = today.getFullYear();
    const m = String(today.getMonth() + 1).padStart(2, "0");
    const d = String(today.getDate()).padStart(2, "0");
    const icsBody = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:lock-1",
      `DTSTART:${y}${m}${d}T090000`,
      `DTEND:${y}${m}${d}T093000`,
      "SUMMARY:Coalesced Sync Event",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    let fetchCount = 0;
    const delayedFetch = async () => {
      fetchCount += 1;
      await new Promise((r) => setTimeout(r, 40));
      return {
        ok: true,
        status: 200,
        headers: { get: () => String(Buffer.byteLength(icsBody)) },
        text: async () => icsBody,
      };
    };
    keyStore.saveCalendarSecrets({
      icsFeedUrl: "https://calendar.google.com/calendar/ical/lock/basic.ics",
    });

    const [r1, r2] = await Promise.all([
      calendarSyncService.syncIcsFeed({ fetchFn: delayedFetch }),
      calendarSyncService.syncIcsFeed({ fetchFn: delayedFetch }),
    ]);
    assert.strictEqual(r1.ok, true);
    assert.strictEqual(r2.ok, true);
    assert.strictEqual(fetchCount, 1);
  } finally {
    await calendarSyncService.disconnectCalendar({ clearEvents: false });
    calendarSyncService.clearGoogleOAuthClient();
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (!hadLocalData && fs.existsSync(localDataDir)) {
      fs.rmSync(localDataDir, { recursive: true, force: true });
    } else {
      keyStore.saveSettings(prevSettings);
    }
  }
});
