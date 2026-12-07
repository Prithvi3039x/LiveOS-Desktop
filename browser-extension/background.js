const WS_URL = "ws://127.0.0.1:32145";
const KEEPALIVE_ALARM = "liveos-ws-keepalive";
const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30000;
const TAB_DEBOUNCE_MS = 400;

const VALID_CATEGORIES = new Set([
  "development",
  "education",
  "research",
  "entertainment",
  "productivity",
  "communication",
  "other",
]);

// Skip Nano on domains already handled deterministically by Electron rules
const SKIP_NANO_DOMAINS =
  /^(github\.com|gitlab\.com|stackoverflow\.com|localhost|127\.0\.0\.1|netflix\.com|twitch\.tv|slack\.com|discord\.com)$/i;

let socket = null;
let reconnectTimer = null;
let reconnectAttempt = 0;
let debounceTimer = null;

function detectBrowserName() {
  const ua = navigator.userAgent || "";
  if (ua.includes("Edg/")) return "Microsoft Edge";
  if (ua.includes("Brave")) return "Brave";
  return "Chrome";
}

function cleanDomain(hostname) {
  return String(hostname || "")
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, "")
    .replace(/^www\./, "");
}

function domainMatchesExpected(actualDomain, expectedDomain) {
  const actual = cleanDomain(actualDomain);
  const expected = cleanDomain(expectedDomain);
  if (!expected) return true;
  if (!actual) return false;
  return actual === expected || actual.endsWith(`.${expected}`) || expected.endsWith(`.${actual}`);
}

function cleanTitle(title) {
  return (title || "")
    .replace(/\s*-\s*Google Chrome$/i, "")
    .replace(/\s*-\s*Brave$/i, "")
    .replace(/\s*-\s*Microsoft Edge$/i, "")
    .trim();
}

function connectSocket() {
  if (
    socket &&
    (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }

  try {
    socket = new WebSocket(WS_URL);
  } catch (err) {
    console.error("LiveOS WebSocket init failed:", err);
    scheduleReconnect();
    return;
  }

  socket.onopen = async () => {
    reconnectAttempt = 0;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    console.log("Connected to LiveOS Bridge");
    try {
      await chrome.storage.session.remove("lastPayloadKey");
    } catch {
      // Ignore storage reset error
    }
    await syncCurrentActiveTab();
  };

  socket.onmessage = async (event) => {
    try {
      const cmd = JSON.parse(event.data);
      if (!cmd || typeof cmd !== "object") return;
      if (cmd.type === "close-tab") {
        await handleCloseTabCommand(cmd);
      }
    } catch (err) {
      console.warn("Failed to process LiveOS bridge command:", err?.message || err);
    }
  };

  socket.onclose = () => {
    socket = null;
    scheduleReconnect();
  };

  socket.onerror = (err) => {
    console.warn("LiveOS WebSocket error:", err?.message || "connection error");
  };
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  const delay = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, reconnectAttempt));
  reconnectAttempt = Math.min(reconnectAttempt + 1, 6);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectSocket();
  }, delay);
}

async function classifyLocallyWithGeminiNano(payload) {
  if (!payload || payload.incognito || !payload.domain) return null;
  if (SKIP_NANO_DOMAINS.test(payload.domain)) return null;
  if (!globalThis.LanguageModel) return null;

  let session = null;
  try {
    const availability = await globalThis.LanguageModel.availability({
      expectedInputs: [{ type: "text", languages: ["en"] }],
      expectedOutputs: [{ type: "text", languages: ["en"] }],
    });

    if (availability !== "available") {
      return null;
    }

    session = await globalThis.LanguageModel.create({
      expectedInputs: [{ type: "text", languages: ["en"] }],
      expectedOutputs: [{ type: "text", languages: ["en"] }],
      initialPrompts: [
        {
          role: "system",
          content:
            "Classify the browser tab into exactly one category: development, education, research, entertainment, productivity, communication, or other. " +
            'Reply ONLY with compact JSON: {"category":"...","confidence":0.85,"rationale":"short reason"}.',
        },
      ],
    });

    const raw = await session.prompt(`Domain: ${payload.domain}\nTitle: ${payload.title}`);
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start === -1 || end === -1) return null;

    const parsed = JSON.parse(raw.slice(start, end + 1));
    const category = String(parsed.category || "").toLowerCase();
    const confidence = Number(parsed.confidence ?? 0);

    if (!VALID_CATEGORIES.has(category) || Number.isNaN(confidence)) {
      return null;
    }

    return {
      category,
      confidence: Math.max(0, Math.min(1, confidence)),
      rationale: String(parsed.rationale || "Classified on-device by Gemini Nano").slice(0, 160),
    };
  } catch (err) {
    console.warn("Gemini Nano classification skipped:", err?.message || err);
    return null;
  } finally {
    try {
      session?.destroy();
    } catch {
      // Ignore cleanup errors
    }
  }
}

function sendIfOpen(data) {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    connectSocket();
    return false;
  }
  socket.send(JSON.stringify(data));
  return true;
}

async function handleCloseTabCommand(cmd) {
  const requestId = cmd.requestId ? String(cmd.requestId) : "";
  const tabId = Number(cmd.tabId);
  const expectedDomain = cleanDomain(cmd.expectedDomain || "");

  if (!Number.isInteger(tabId) || tabId < 0) {
    sendIfOpen({
      type: "command-result",
      requestId,
      action: "close-tab",
      ok: false,
      error: "Invalid tabId.",
    });
    return;
  }

  try {
    const tab = await chrome.tabs.get(tabId);
    if (expectedDomain && expectedDomain !== "incognito" && tab?.url) {
      let currentHost = "";
      try {
        currentHost = cleanDomain(new URL(tab.url).hostname);
      } catch {
        currentHost = "";
      }
      if (!domainMatchesExpected(currentHost, expectedDomain)) {
        sendIfOpen({
          type: "command-result",
          requestId,
          action: "close-tab",
          ok: false,
          tabId,
          error: "Active tab changed before closing.",
        });
        return;
      }
    }

    await chrome.tabs.remove(tabId);
    try {
      await chrome.storage.session.remove("lastPayloadKey");
    } catch {
      // Ignore storage clear failure
    }

    sendIfOpen({
      type: "command-result",
      requestId,
      action: "close-tab",
      ok: true,
      tabId,
      domain: expectedDomain,
    });

    setTimeout(() => {
      syncCurrentActiveTab();
    }, 150);
  } catch (err) {
    sendIfOpen({
      type: "command-result",
      requestId,
      action: "close-tab",
      ok: false,
      tabId,
      error: err?.message || "Tab could not be closed.",
    });
  }
}

async function emitTabPayload(tab) {
  if (!tab || !tab.url) return;

  try {
    const parsedUrl = new URL(tab.url);
    const isInternal = ["chrome:", "edge:", "about:", "chrome-extension:"].includes(
      parsedUrl.protocol
    );

    const domain = isInternal
      ? parsedUrl.protocol.replace(":", "")
      : cleanDomain(parsedUrl.hostname);

    const tabId = Number.isInteger(tab.id) && tab.id >= 0 ? tab.id : null;
    const windowId = Number.isInteger(tab.windowId) && tab.windowId >= 0 ? tab.windowId : null;

    const payload = tab.incognito
      ? {
          type: "tab-context",
          browser: detectBrowserName(),
          tabId,
          windowId,
          domain: "incognito",
          title: "Private browsing",
          incognito: true,
          timestamp: Date.now(),
        }
      : {
          type: "tab-context",
          browser: detectBrowserName(),
          tabId,
          windowId,
          domain,
          title: cleanTitle(tab.title || domain),
          incognito: false,
          timestamp: Date.now(),
        };

    const dedupeKey = `${payload.browser}|${payload.tabId ?? ""}|${payload.domain}|${payload.title}|${payload.incognito}`;
    const stored = await chrome.storage.session.get("lastPayloadKey");
    if (stored.lastPayloadKey === dedupeKey) {
      return;
    }

    await chrome.storage.session.set({ lastPayloadKey: dedupeKey });

    if (!sendIfOpen(payload)) return;

    // Enrich asynchronously with on-device Chrome Gemini Nano if available
    if (!isInternal && !payload.incognito) {
      const nanoClassification = await classifyLocallyWithGeminiNano(payload);
      if (nanoClassification) {
        const latest = await chrome.storage.session.get("lastPayloadKey");
        if (latest.lastPayloadKey === dedupeKey) {
          sendIfOpen({
            ...payload,
            nanoClassification,
          });
        }
      }
    }
  } catch (err) {
    console.error("Failed to process tab context:", err);
  }
}

function queueTab(tab) {
  if (!tab || !tab.url) return;
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    emitTabPayload(tab);
  }, TAB_DEBOUNCE_MS);
}

async function syncCurrentActiveTab() {
  try {
    const [activeTab] = await chrome.tabs.query({
      active: true,
      lastFocusedWindow: true,
    });
    if (activeTab) {
      queueTab(activeTab);
    }
  } catch (err) {
    console.error("Failed to query active tab:", err);
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.5 });
  connectSocket();
});

chrome.runtime.onStartup.addListener(async () => {
  await chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.5 });
  connectSocket();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === KEEPALIVE_ALARM) {
    connectSocket();
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    queueTab(tab);
  } catch (err) {
    console.error("tabs.onActivated error:", err);
  }
});

chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (!tab?.active) return;
  if (changeInfo.title || changeInfo.url || changeInfo.status === "complete") {
    queueTab(tab);
  }
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  await syncCurrentActiveTab();
});

connectSocket();
