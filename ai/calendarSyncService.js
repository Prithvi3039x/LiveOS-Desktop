const crypto = require("crypto");
const http = require("http");
const net = require("net");
const { shell } = require("electron");

const keyStore = require("./keyStore");
const planningRepository = require("../database/planningRepository");
const privacyLedgerRepository = require("../database/privacyLedgerRepository");
const { parseIcsEvents, sliceTimedEventIntoLocalDays } = require("./icsParser");

const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";
const GOOGLE_USERINFO_ENDPOINT = "https://www.googleapis.com/oauth2/v2/userinfo";
const GOOGLE_CALENDAR_API_BASE = "https://www.googleapis.com/calendar/v3";
const GOOGLE_CALENDAR_SCOPE = [
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/userinfo.email",
].join(" ");

const MAX_ICS_BYTES = 5 * 1024 * 1024;
const HTTP_TIMEOUT_MS = 12_000;
const OAUTH_TIMEOUT_MS = 180_000;
const DEFAULT_SYNC_WINDOW_DAYS = 7;

let cachedCalendars = [];
let activeOAuthCancel = null;
let activeSyncPromise = null;

function runWithSyncLock(task) {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }
  const run = Promise.resolve()
    .then(task)
    .finally(() => {
      if (activeSyncPromise === run) {
        activeSyncPromise = null;
      }
    });
  activeSyncPromise = run;
  return run;
}

function isPrivateOrLocalHostname(hostname = "") {
  const host = String(hostname || "")
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "::1" ||
    host === "0.0.0.0"
  ) {
    return true;
  }

  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const parts = host.split(".").map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  } else if (ipVersion === 6) {
    if (
      host === "::1" ||
      host.startsWith("fe80:") ||
      host.startsWith("fc") ||
      host.startsWith("fd")
    ) {
      return true;
    }
    if (host.startsWith("::ffff:")) {
      const embeddedIpv4 = host.slice(7);
      if (net.isIP(embeddedIpv4) === 4) {
        return isPrivateOrLocalHostname(embeddedIpv4);
      }
      return true;
    }
  }

  return false;
}

function validateRemoteIcsUrl(rawUrl = "") {
  let candidate = String(rawUrl || "").trim();
  if (!candidate) {
    throw new Error("Enter a valid https:// calendar iCal (.ics) URL.");
  }
  if (/^webcal:\/\//i.test(candidate)) {
    candidate = candidate.replace(/^webcal:\/\//i, "https://");
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("Invalid calendar URL format.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Remote calendar feeds must use HTTPS for security.");
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error("Local or private network URLs are blocked for calendar feeds.");
  }

  return parsed.toString();
}

function getSyncWindow(daysAhead = DEFAULT_SYNC_WINDOW_DAYS, baseDate = new Date()) {
  const windowStart = new Date(baseDate.getTime());
  windowStart.setHours(0, 0, 0, 0);

  const windowEnd = new Date(windowStart.getTime());
  windowEnd.setDate(windowEnd.getDate() + Math.max(1, daysAhead) - 1);
  windowEnd.setHours(23, 59, 59, 999);

  return { windowStart, windowEnd };
}

function maskClientId(clientId = "") {
  const clean = String(clientId || "").trim();
  if (!clean) return null;
  if (clean.length <= 16) return `${clean.slice(0, 4)}…`;
  return `${clean.slice(0, 8)}…${clean.slice(-14)}`;
}

function isRemoteSyncAllowed() {
  const settings = keyStore.loadSettings();
  if (settings.aiMode === "local_only") {
    return {
      allowed: false,
      reason: "Strict Local Mode is active — switch to Hybrid Mode or import a local .ics file.",
    };
  }
  if (settings.permissions?.cloudCalendarSync === false) {
    return {
      allowed: false,
      reason: "Read-only calendar sync permission is paused in Privacy settings.",
    };
  }
  return { allowed: true, reason: null };
}

function getCalendarStatus() {
  const settings = keyStore.loadSettings();
  const sync = settings.calendarSync || {};
  const secrets = keyStore.loadCalendarSecrets();
  const clientCfg = keyStore.getGoogleCalendarClientConfig();

  return {
    provider: sync.provider || "none",
    autoSyncEnabled: sync.autoSyncEnabled !== false,
    syncIntervalMinutes: Number(sync.syncIntervalMinutes || 15),
    selectedCalendarIds: Array.isArray(sync.selectedCalendarIds)
      ? sync.selectedCalendarIds
      : ["primary"],
    lastSyncAt: sync.lastSyncAt || null,
    lastSyncStatus: sync.lastSyncStatus || "idle",
    lastSyncError: sync.lastSyncError || null,
    lastSyncedCount: Number(sync.lastSyncedCount || 0),
    accountEmail: sync.accountEmail || secrets?.oauthTokens?.accountEmail || null,
    hasOAuthTokens: Boolean(
      secrets?.oauthTokens?.refreshToken || secrets?.oauthTokens?.accessToken
    ),
    hasIcsUrl: Boolean(secrets?.icsFeedUrl),
    oauthConfigured: Boolean(clientCfg.clientId),
    oauthClientIdMasked: maskClientId(clientCfg.clientId),
    oauthClientSource: clientCfg.source,
    calendars: cachedCalendars,
    remoteSyncAllowed: isRemoteSyncAllowed().allowed,
  };
}

function updateCalendarSyncSettings(partial = {}) {
  const prev = keyStore.loadSettings().calendarSync || {};
  keyStore.saveSettings({
    calendarSync: {
      ...prev,
      ...partial,
    },
  });
}

function logCalendarPrivacyEvent({ provider, reason, payloadSent, status, latencyMs }) {
  try {
    privacyLedgerRepository.logPrivacyEvent({
      timestamp: new Date().toISOString(),
      provider,
      model: "read-only-sync",
      reason,
      payloadSent: JSON.stringify(payloadSent),
      withheldFields: JSON.stringify([
        "OAuth tokens & client credentials",
        "secret iCal feed URL",
        "activity logs & goal details",
      ]),
      status,
      latencyMs,
    });
  } catch (err) {
    console.warn("Calendar privacy ledger log skipped:", err.message);
  }
}

async function fetchWithTimeout(
  url,
  options = {},
  { fetchFn = globalThis.fetch, timeoutMs = HTTP_TIMEOUT_MS } = {}
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function readTextLimited(response, maxBytes = MAX_ICS_BYTES) {
  const contentLength = Number(response.headers?.get?.("content-length") || 0);
  if (contentLength > maxBytes) {
    throw new Error("Calendar feed exceeds 5 MB size limit.");
  }
  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    throw new Error("Calendar feed exceeds 5 MB size limit.");
  }
  return text;
}

function saveGoogleOAuthClient({ clientId, clientSecret = "" } = {}) {
  const cleanId = String(clientId || "").trim();
  if (!cleanId || cleanId.length < 12) {
    throw new Error("Enter a valid Google Cloud OAuth Desktop Client ID.");
  }
  const cleanSecret = String(clientSecret || "").trim();
  const prevClientId = keyStore.getGoogleCalendarClientConfig().clientId;
  const changedClient = Boolean(prevClientId && prevClientId !== cleanId);

  const secretUpdates = {
    oauthClient: {
      clientId: cleanId,
      clientSecret: cleanSecret,
    },
  };
  if (changedClient) {
    // Tokens issued for an older OAuth client cannot be safely reused with a new client ID.
    secretUpdates.oauthTokens = null;
    cachedCalendars = [];
    const settings = keyStore.loadSettings();
    if (settings.calendarSync?.provider === "google_oauth") {
      updateCalendarSyncSettings({
        provider: "none",
        lastSyncAt: null,
        lastSyncStatus: "idle",
        lastSyncError: null,
        lastSyncedCount: 0,
        accountEmail: null,
        selectedCalendarIds: ["primary"],
      });
    }
  }

  keyStore.saveCalendarSecrets(secretUpdates);
  return getCalendarStatus();
}

function clearGoogleOAuthClient() {
  cachedCalendars = [];
  keyStore.saveCalendarSecrets({ oauthClient: null, oauthTokens: null });
  const settings = keyStore.loadSettings();
  if (settings.calendarSync?.provider === "google_oauth") {
    updateCalendarSyncSettings({
      provider: "none",
      lastSyncAt: null,
      lastSyncStatus: "idle",
      lastSyncError: null,
      lastSyncedCount: 0,
      accountEmail: null,
      selectedCalendarIds: ["primary"],
    });
  }
  return getCalendarStatus();
}

function renderOAuthCallbackHtml({ ok, title, message }) {
  const accent = ok ? "#3FB950" : "#F85149";
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>LiveOS Calendar Sync</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0D1117; color: #E6EDF3; display: flex; min-height: 100vh; align-items: center; justify-content: center; }
    .card { max-width: 420px; border: 1px solid #30363D; background: #161B22; border-radius: 14px; padding: 28px; text-align: center; }
    .dot { width: 12px; height: 12px; border-radius: 999px; background: ${accent}; display: inline-block; margin-bottom: 12px; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    p { font-size: 13px; color: #8B949E; margin: 0; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <span class="dot"></span>
    <h1>${title}</h1>
    <p>${message}</p>
  </div>
</body>
</html>`;
}

async function exchangeOAuthCode({
  code,
  codeVerifier,
  redirectUri,
  clientId,
  clientSecret = "",
  fetchFn = globalThis.fetch,
}) {
  const body = new URLSearchParams({
    client_id: clientId,
    code,
    code_verifier: codeVerifier,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  if (clientSecret) {
    body.set("client_secret", clientSecret);
  }

  const res = await fetchWithTimeout(
    GOOGLE_TOKEN_ENDPOINT,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    },
    { fetchFn }
  );

  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || "OAuth token exchange failed.");
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || null,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
    scope: data.scope || GOOGLE_CALENDAR_SCOPE,
  };
}

async function refreshGoogleAccessToken({ fetchFn = globalThis.fetch } = {}) {
  const secrets = keyStore.loadCalendarSecrets();
  const tokens = secrets?.oauthTokens;
  if (!tokens) {
    throw new Error("Google Calendar is not connected.");
  }

  if (tokens.accessToken && tokens.expiresAt && tokens.expiresAt - 60_000 > Date.now()) {
    return tokens.accessToken;
  }

  if (!tokens.refreshToken) {
    throw new Error("Google Calendar session expired — please reconnect.");
  }

  const clientCfg = keyStore.getGoogleCalendarClientConfig();
  if (!clientCfg.clientId) {
    throw new Error("Google OAuth Client ID is missing.");
  }

  const body = new URLSearchParams({
    client_id: clientCfg.clientId,
    refresh_token: tokens.refreshToken,
    grant_type: "refresh_token",
  });
  if (clientCfg.clientSecret) {
    body.set("client_secret", clientCfg.clientSecret);
  }

  const res = await fetchWithTimeout(
    GOOGLE_TOKEN_ENDPOINT,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    },
    { fetchFn }
  );

  const data = await res.json();
  if (!res.ok || !data.access_token) {
    if (data.error === "invalid_grant") {
      keyStore.saveCalendarSecrets({ oauthTokens: null });
      updateCalendarSyncSettings({
        provider: "none",
        lastSyncStatus: "error",
        lastSyncError: "Google Calendar access was revoked or expired. Please reconnect.",
      });
    }
    throw new Error(data.error_description || data.error || "Failed to refresh Google token.");
  }

  const updatedTokens = {
    ...tokens,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || tokens.refreshToken,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
  };
  keyStore.saveCalendarSecrets({ oauthTokens: updatedTokens });
  return updatedTokens.accessToken;
}

async function fetchGoogleUserEmail(accessToken, { fetchFn = globalThis.fetch } = {}) {
  try {
    const res = await fetchWithTimeout(
      GOOGLE_USERINFO_ENDPOINT,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
      { fetchFn }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return data?.email ? String(data.email) : null;
  } catch {
    return null;
  }
}

async function fetchGoogleCalendarList(accessToken, { fetchFn = globalThis.fetch } = {}) {
  const res = await fetchWithTimeout(
    `${GOOGLE_CALENDAR_API_BASE}/users/me/calendarList?minAccessRole=reader&maxResults=50`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    { fetchFn }
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || "Failed to list Google Calendars.");
  }

  const items = Array.isArray(data.items) ? data.items : [];
  cachedCalendars = items.map((c) => ({
    id: String(c.id),
    summary: String(c.summaryOverride || c.summary || c.id),
    primary: Boolean(c.primary),
    backgroundColor: c.backgroundColor || null,
  }));
  return cachedCalendars;
}

function mapGoogleEventToSegments(ev, calendarId, { windowStart, windowEnd }) {
  if (!ev || ev.status === "cancelled") return [];
  if (ev.transparency === "transparent") return [];

  if (Array.isArray(ev.attendees)) {
    const selfAttendee = ev.attendees.find((a) => a && a.self);
    if (selfAttendee && selfAttendee.responseStatus === "declined") {
      return [];
    }
  }

  const summary = String(ev.summary || "Busy").trim() || "Busy";
  const location = String(ev.location || "").trim();

  if (ev.start?.date && ev.end?.date) {
    const [sy, sm, sd] = ev.start.date.split("-").map(Number);
    const [ey, em, ed] = ev.end.date.split("-").map(Number);
    const startDateObj = new Date(sy, sm - 1, sd, 0, 0, 0, 0);
    const endDateObj = new Date(ey, em - 1, ed, 0, 0, 0, 0);
    return sliceTimedEventIntoLocalDays({
      startDateObj,
      endDateObj,
      isAllDay: true,
      summary,
      location,
      externalId: ev.id ? String(ev.id) : null,
      calendarId,
      windowStart,
      windowEnd,
    });
  }

  if (ev.start?.dateTime && ev.end?.dateTime) {
    const startDateObj = new Date(ev.start.dateTime);
    const endDateObj = new Date(ev.end.dateTime);
    return sliceTimedEventIntoLocalDays({
      startDateObj,
      endDateObj,
      isAllDay: false,
      summary,
      location,
      externalId: ev.id ? String(ev.id) : null,
      calendarId,
      windowStart,
      windowEnd,
    });
  }

  return [];
}

async function syncGoogleOAuth({ fetchFn = globalThis.fetch } = {}) {
  return runWithSyncLock(async () => {
    const perm = isRemoteSyncAllowed();
    if (!perm.allowed) {
      return {
        ok: false,
        error: perm.reason,
        status: getCalendarStatus(),
        constraints: planningRepository.getConstraints(),
      };
    }

    const startedAt = Date.now();
    updateCalendarSyncSettings({ lastSyncStatus: "syncing", lastSyncError: null });

    try {
      const accessToken = await refreshGoogleAccessToken({ fetchFn });
      const settings = keyStore.loadSettings();
      const syncCfg = settings.calendarSync || {};
      const selectedIds =
        Array.isArray(syncCfg.selectedCalendarIds) && syncCfg.selectedCalendarIds.length > 0
          ? syncCfg.selectedCalendarIds
          : ["primary"];

      await fetchGoogleCalendarList(accessToken, { fetchFn });

      const { windowStart, windowEnd } = getSyncWindow(DEFAULT_SYNC_WINDOW_DAYS);
      const timeMin = encodeURIComponent(windowStart.toISOString());
      const timeMax = encodeURIComponent(windowEnd.toISOString());

      const collected = [];
      for (const calId of selectedIds.slice(0, 8)) {
        let pageToken = "";
        for (let page = 0; page < 5; page += 1) {
          const pageParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "";
          const url =
            `${GOOGLE_CALENDAR_API_BASE}/calendars/${encodeURIComponent(calId)}/events` +
            `?singleEvents=true&orderBy=startTime&maxResults=250&timeMin=${timeMin}&timeMax=${timeMax}${pageParam}`;

          const res = await fetchWithTimeout(
            url,
            {
              headers: { Authorization: `Bearer ${accessToken}` },
            },
            { fetchFn }
          );
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data?.error?.message || `Failed to read calendar "${calId}".`);
          }

          const items = Array.isArray(data.items) ? data.items : [];
          for (const ev of items) {
            collected.push(...mapGoogleEventToSegments(ev, calId, { windowStart, windowEnd }));
          }

          if (!data.nextPageToken) break;
          pageToken = data.nextPageToken;
        }
      }

      const constraints = planningRepository.replaceSyncedConstraints({
        source: "gcal_oauth",
        events: collected,
      });

      updateCalendarSyncSettings({
        provider: "google_oauth",
        lastSyncAt: new Date().toISOString(),
        lastSyncStatus: "success",
        lastSyncError: null,
        lastSyncedCount: collected.length,
      });

      logCalendarPrivacyEvent({
        provider: "Google Calendar API",
        reason: "Read-only 7-day calendar constraint sync",
        payloadSent: {
          calendarsCount: selectedIds.length,
          windowDays: DEFAULT_SYNC_WINDOW_DAYS,
        },
        status: "success",
        latencyMs: Date.now() - startedAt,
      });

      return {
        ok: true,
        syncedCount: collected.length,
        status: getCalendarStatus(),
        constraints,
      };
    } catch (err) {
      updateCalendarSyncSettings({
        lastSyncStatus: "error",
        lastSyncError: err.message,
      });
      logCalendarPrivacyEvent({
        provider: "Google Calendar API",
        reason: "Read-only 7-day calendar constraint sync",
        payloadSent: { windowDays: DEFAULT_SYNC_WINDOW_DAYS },
        status: `error: ${String(err.message || "unknown").slice(0, 80)}`,
        latencyMs: Date.now() - startedAt,
      });
      return {
        ok: false,
        error: err.message,
        status: getCalendarStatus(),
        constraints: planningRepository.getConstraints(),
      };
    }
  });
}

async function connectGoogleOAuth({
  openExternalFn = (url) => shell.openExternal(url),
  fetchFn = globalThis.fetch,
  timeoutMs = OAUTH_TIMEOUT_MS,
} = {}) {
  const perm = isRemoteSyncAllowed();
  if (!perm.allowed) {
    return {
      ok: false,
      error: perm.reason,
      status: getCalendarStatus(),
      constraints: planningRepository.getConstraints(),
    };
  }

  const clientCfg = keyStore.getGoogleCalendarClientConfig();
  if (!clientCfg.clientId) {
    return {
      ok: false,
      error:
        "No Google OAuth Client ID is configured. Add your OAuth Desktop Client ID below or use a Private Google Calendar iCal (.ics) URL.",
      status: getCalendarStatus(),
      constraints: planningRepository.getConstraints(),
    };
  }

  if (activeOAuthCancel) {
    activeOAuthCancel();
    activeOAuthCancel = null;
  }

  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  const state = crypto.randomBytes(24).toString("hex");

  let authResult;
  try {
    authResult = await new Promise((resolve, reject) => {
      let settled = false;
      let redirectUri = "";

      const server = http.createServer((req, res) => {
        try {
          const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
          if (reqUrl.pathname !== "/oauth2callback") {
            res.writeHead(404);
            res.end("Not found");
            return;
          }

          const returnedState = reqUrl.searchParams.get("state") || "";
          const stateBufA = Buffer.from(returnedState, "utf8");
          const stateBufB = Buffer.from(state, "utf8");
          if (
            stateBufA.length !== stateBufB.length ||
            !crypto.timingSafeEqual(stateBufA, stateBufB)
          ) {
            res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
            res.end(
              renderOAuthCallbackHtml({
                ok: false,
                title: "Invalid OAuth state",
                message: "Security check failed. Return to LiveOS and try connecting again.",
              })
            );
            finish(new Error("OAuth state mismatch."));
            return;
          }

          const errParam = reqUrl.searchParams.get("error");
          if (errParam) {
            res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
            res.end(
              renderOAuthCallbackHtml({
                ok: false,
                title: "Google Calendar not connected",
                message: "Authorization was cancelled. You can close this tab.",
              })
            );
            finish(new Error(`Google OAuth cancelled (${errParam}).`));
            return;
          }

          const code = reqUrl.searchParams.get("code");
          if (!code) {
            res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
            res.end(
              renderOAuthCallbackHtml({
                ok: false,
                title: "Missing authorization code",
                message: "No authorization code was returned. Please try again from LiveOS.",
              })
            );
            finish(new Error("Missing authorization code."));
            return;
          }

          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(
            renderOAuthCallbackHtml({
              ok: true,
              title: "Google Calendar connected",
              message: "Read-only sync is active in LiveOS. You can close this browser tab.",
            })
          );
          finish(null, code);
        } catch (err) {
          finish(err);
        }
      });

      const timer = setTimeout(() => {
        finish(new Error("Google OAuth sign-in timed out. Please try again."));
      }, timeoutMs);

      function finish(err, code = null) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        activeOAuthCancel = null;
        const addr = server.address();
        const resolvedRedirect =
          redirectUri || (addr ? `http://127.0.0.1:${addr.port}/oauth2callback` : "");
        try {
          server.close();
        } catch {
          // Ignore server close error
        }
        if (err) reject(err);
        else resolve({ code, redirectUri: resolvedRedirect });
      }

      activeOAuthCancel = () => finish(new Error("Previous OAuth sign-in replaced."));

      server.on("error", (err) => finish(err));
      server.listen(0, "127.0.0.1", async () => {
        try {
          const addr = server.address();
          redirectUri = `http://127.0.0.1:${addr.port}/oauth2callback`;
          const authUrl = new URL(GOOGLE_AUTH_ENDPOINT);
          authUrl.searchParams.set("client_id", clientCfg.clientId);
          authUrl.searchParams.set("redirect_uri", redirectUri);
          authUrl.searchParams.set("response_type", "code");
          authUrl.searchParams.set("scope", GOOGLE_CALENDAR_SCOPE);
          authUrl.searchParams.set("code_challenge", codeChallenge);
          authUrl.searchParams.set("code_challenge_method", "S256");
          authUrl.searchParams.set("access_type", "offline");
          authUrl.searchParams.set("prompt", "consent");
          authUrl.searchParams.set("state", state);

          await openExternalFn(authUrl.toString());
        } catch (err) {
          finish(err);
        }
      });
    });
  } catch (err) {
    updateCalendarSyncSettings({
      lastSyncStatus: "error",
      lastSyncError: err.message,
    });
    return {
      ok: false,
      error: err.message,
      status: getCalendarStatus(),
      constraints: planningRepository.getConstraints(),
    };
  }

  try {
    const tokens = await exchangeOAuthCode({
      code: authResult.code,
      codeVerifier,
      redirectUri: authResult.redirectUri,
      clientId: clientCfg.clientId,
      clientSecret: clientCfg.clientSecret,
      fetchFn,
    });

    const email = await fetchGoogleUserEmail(tokens.accessToken, { fetchFn });
    keyStore.saveCalendarSecrets({
      oauthTokens: {
        ...tokens,
        accountEmail: email,
      },
    });
    updateCalendarSyncSettings({
      provider: "google_oauth",
      accountEmail: email,
      selectedCalendarIds: ["primary"],
      lastSyncError: null,
    });

    return await syncGoogleOAuth({ fetchFn });
  } catch (err) {
    updateCalendarSyncSettings({
      lastSyncStatus: "error",
      lastSyncError: err.message,
    });
    return {
      ok: false,
      error: err.message,
      status: getCalendarStatus(),
      constraints: planningRepository.getConstraints(),
    };
  }
}

async function syncIcsFeed({ fetchFn = globalThis.fetch } = {}) {
  return runWithSyncLock(async () => {
    const perm = isRemoteSyncAllowed();
    if (!perm.allowed) {
      return {
        ok: false,
        error: perm.reason,
        status: getCalendarStatus(),
        constraints: planningRepository.getConstraints(),
      };
    }

    const secrets = keyStore.loadCalendarSecrets();
    const rawUrl = secrets?.icsFeedUrl;
    if (!rawUrl) {
      return {
        ok: false,
        error: "No remote calendar feed URL is saved.",
        status: getCalendarStatus(),
        constraints: planningRepository.getConstraints(),
      };
    }

    const startedAt = Date.now();
    updateCalendarSyncSettings({ lastSyncStatus: "syncing", lastSyncError: null });

    try {
      const validatedUrl = validateRemoteIcsUrl(rawUrl);
      const res = await fetchWithTimeout(
        validatedUrl,
        { method: "GET", redirect: "manual" },
        { fetchFn }
      );
      if (res.status >= 300 && res.status < 400) {
        throw new Error(
          "Calendar feed redirects are blocked for security — use the direct HTTPS URL."
        );
      }
      if (!res.ok) {
        throw new Error(`Calendar feed returned HTTP ${res.status}.`);
      }

      const bodyText = await readTextLimited(res);
      if (!bodyText.includes("BEGIN:VCALENDAR")) {
        throw new Error("URL did not return a valid iCalendar (.ics) document.");
      }

      const { windowStart, windowEnd } = getSyncWindow(DEFAULT_SYNC_WINDOW_DAYS);
      const events = parseIcsEvents(bodyText, {
        windowStart,
        windowEnd,
        calendarId: new URL(validatedUrl).hostname,
      });

      const constraints = planningRepository.replaceSyncedConstraints({
        source: "gcal_ics",
        events,
      });

      updateCalendarSyncSettings({
        provider: "ics_url",
        lastSyncAt: new Date().toISOString(),
        lastSyncStatus: "success",
        lastSyncError: null,
        lastSyncedCount: events.length,
      });

      logCalendarPrivacyEvent({
        provider: "Remote iCal (.ics) Feed",
        reason: "Read-only 7-day calendar feed fetch",
        payloadSent: {
          host: new URL(validatedUrl).hostname,
          windowDays: DEFAULT_SYNC_WINDOW_DAYS,
        },
        status: "success",
        latencyMs: Date.now() - startedAt,
      });

      return {
        ok: true,
        syncedCount: events.length,
        status: getCalendarStatus(),
        constraints,
      };
    } catch (err) {
      updateCalendarSyncSettings({
        lastSyncStatus: "error",
        lastSyncError: err.message,
      });
      logCalendarPrivacyEvent({
        provider: "Remote iCal (.ics) Feed",
        reason: "Read-only 7-day calendar feed fetch",
        payloadSent: { windowDays: DEFAULT_SYNC_WINDOW_DAYS },
        status: `error: ${String(err.message || "unknown").slice(0, 80)}`,
        latencyMs: Date.now() - startedAt,
      });
      return {
        ok: false,
        error: err.message,
        status: getCalendarStatus(),
        constraints: planningRepository.getConstraints(),
      };
    }
  });
}

async function saveAndSyncIcsFeed(rawUrl, { fetchFn = globalThis.fetch } = {}) {
  const validated = validateRemoteIcsUrl(rawUrl);
  keyStore.saveCalendarSecrets({ icsFeedUrl: validated });
  updateCalendarSyncSettings({ provider: "ics_url", lastSyncError: null });
  return syncIcsFeed({ fetchFn });
}

function importIcsContent(rawText, { fileName = "calendar.ics" } = {}) {
  const text = String(rawText || "");
  if (!text.includes("BEGIN:VCALENDAR")) {
    throw new Error("Selected file is not a valid iCalendar (.ics) file.");
  }

  const { windowStart, windowEnd } = getSyncWindow(DEFAULT_SYNC_WINDOW_DAYS);
  const events = parseIcsEvents(text, {
    windowStart,
    windowEnd,
    calendarId: fileName,
  });

  const constraints = planningRepository.replaceSyncedConstraints({
    source: "ics_file",
    events,
  });

  const currentProvider = keyStore.loadSettings().calendarSync?.provider;
  updateCalendarSyncSettings({
    provider: currentProvider && currentProvider !== "none" ? currentProvider : "ics_file",
    lastSyncAt: new Date().toISOString(),
    lastSyncStatus: "success",
    lastSyncError: null,
    lastSyncedCount: events.length,
  });

  return {
    ok: true,
    syncedCount: events.length,
    status: getCalendarStatus(),
    constraints,
  };
}

async function syncActiveCalendar({ fetchFn = globalThis.fetch } = {}) {
  const settings = keyStore.loadSettings();
  const provider = settings.calendarSync?.provider || "none";
  if (provider === "google_oauth") {
    return syncGoogleOAuth({ fetchFn });
  }
  if (provider === "ics_url") {
    return syncIcsFeed({ fetchFn });
  }
  return {
    ok: false,
    error: "No remote calendar connection is active.",
    status: getCalendarStatus(),
    constraints: planningRepository.getConstraints(),
  };
}

function setSelectedCalendars(calendarIds = []) {
  const clean = Array.isArray(calendarIds)
    ? calendarIds.map((id) => String(id || "").trim()).filter(Boolean)
    : [];
  updateCalendarSyncSettings({
    selectedCalendarIds: clean.length > 0 ? clean : ["primary"],
  });
  return getCalendarStatus();
}

function updateCalendarSyncPreferences({ autoSyncEnabled, syncIntervalMinutes } = {}) {
  const updates = {};
  if (typeof autoSyncEnabled === "boolean") {
    updates.autoSyncEnabled = autoSyncEnabled;
  }
  if (syncIntervalMinutes !== undefined) {
    updates.syncIntervalMinutes = Math.max(5, Math.min(120, Number(syncIntervalMinutes || 15)));
  }
  updateCalendarSyncSettings(updates);
  return getCalendarStatus();
}

async function disconnectCalendar({ clearEvents = true, fetchFn = globalThis.fetch } = {}) {
  const secrets = keyStore.loadCalendarSecrets();
  const tokenToRevoke = secrets?.oauthTokens?.refreshToken || secrets?.oauthTokens?.accessToken;
  if (tokenToRevoke) {
    try {
      await fetchWithTimeout(
        GOOGLE_REVOKE_ENDPOINT,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token: tokenToRevoke }).toString(),
        },
        { fetchFn, timeoutMs: 5000 }
      );
    } catch {
      // Best-effort revocation; local credentials are always cleared
    }
  }

  keyStore.saveCalendarSecrets({
    oauthTokens: null,
    icsFeedUrl: null,
  });
  cachedCalendars = [];
  updateCalendarSyncSettings({
    provider: "none",
    lastSyncAt: null,
    lastSyncStatus: "idle",
    lastSyncError: null,
    lastSyncedCount: 0,
    accountEmail: null,
    selectedCalendarIds: ["primary"],
  });

  const constraints = clearEvents
    ? planningRepository.clearSyncedConstraints()
    : planningRepository.getConstraints();

  return {
    ok: true,
    status: getCalendarStatus(),
    constraints,
  };
}

module.exports = {
  validateRemoteIcsUrl,
  isPrivateOrLocalHostname,
  getSyncWindow,
  getCalendarStatus,
  saveGoogleOAuthClient,
  clearGoogleOAuthClient,
  connectGoogleOAuth,
  syncGoogleOAuth,
  saveAndSyncIcsFeed,
  syncIcsFeed,
  importIcsContent,
  syncActiveCalendar,
  setSelectedCalendars,
  updateCalendarSyncPreferences,
  disconnectCalendar,
  mapGoogleEventToSegments,
};
