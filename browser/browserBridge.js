const crypto = require("crypto");
const WebSocket = require("ws");

const BRIDGE_HOST = "127.0.0.1";
const BRIDGE_PORT = 32145;
const COMMAND_TIMEOUT_MS = 2500;
const VALID_CATEGORIES = new Set([
  "development",
  "education",
  "research",
  "entertainment",
  "productivity",
  "communication",
  "other",
]);

function isTrustedBridgeOrigin(origin) {
  if (!origin) return true;
  return /^(chrome-extension|moz-extension|extension):\/\//i.test(String(origin).trim());
}

let currentBrowserContext = null;
let wss = null;
let onUpdateCallback = null;
let activeContextSocket = null;
const pendingCommands = new Map();

function normalizeDomain(raw = "") {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, "")
    .replace(/^www\./, "");
}

function resolvePendingForSocket(targetSocket, errorMessage) {
  for (const [requestId, entry] of pendingCommands.entries()) {
    if (!targetSocket || entry.socket === targetSocket) {
      clearTimeout(entry.timer);
      pendingCommands.delete(requestId);
      entry.resolve({ ok: false, error: errorMessage });
    }
  }
}

function getTargetSocket() {
  if (activeContextSocket && activeContextSocket.readyState === WebSocket.OPEN) {
    return activeContextSocket;
  }
  if (!wss) return null;
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      return client;
    }
  }
  return null;
}

function sanitizeNanoClassification(raw) {
  if (!raw || typeof raw !== "object") return null;
  const category = String(raw.category || "").toLowerCase();
  const confidence = Number(raw.confidence ?? 0);
  if (!VALID_CATEGORIES.has(category) || Number.isNaN(confidence)) return null;
  return {
    category,
    confidence: Math.max(0, Math.min(1, confidence)),
    rationale: String(raw.rationale || "On-device Gemini Nano").slice(0, 180),
  };
}

function startBrowserBridge(onUpdate = null) {
  onUpdateCallback = typeof onUpdate === "function" ? onUpdate : null;
  if (wss) return wss;

  wss = new WebSocket.Server({
    host: BRIDGE_HOST,
    port: BRIDGE_PORT,
    verifyClient: ({ origin }) => isTrustedBridgeOrigin(origin),
  });

  wss.on("listening", () => {
    console.log(`Browser Bridge listening on ws://${BRIDGE_HOST}:${BRIDGE_PORT}`);
  });

  wss.on("error", (err) => {
    console.error("Browser Bridge error:", err.message);
  });

  wss.on("connection", (ws) => {
    console.log("Browser extension connected.");

    ws.on("error", (err) => {
      console.warn("Browser extension socket error:", err.message);
    });

    ws.on("message", (message) => {
      try {
        const parsed = JSON.parse(message.toString());
        if (!parsed || typeof parsed !== "object") return;

        if (parsed.type === "command-result") {
          const requestId = String(parsed.requestId || "");
          const pending = pendingCommands.get(requestId);
          if (pending) {
            clearTimeout(pending.timer);
            pendingCommands.delete(requestId);
            pending.resolve({
              ok: Boolean(parsed.ok),
              action: String(parsed.action || "close-tab"),
              tabId: Number.isInteger(parsed.tabId) ? parsed.tabId : null,
              error: parsed.error ? String(parsed.error) : null,
            });
          }
          return;
        }

        const tabId = Number.isInteger(parsed.tabId) && parsed.tabId >= 0 ? parsed.tabId : null;
        const windowId =
          Number.isInteger(parsed.windowId) && parsed.windowId >= 0 ? parsed.windowId : null;
        const rawTs = Number(parsed.timestamp);
        const safeTimestamp = Number.isFinite(rawTs) && rawTs > 0 ? rawTs : Date.now();

        activeContextSocket = ws;
        currentBrowserContext = {
          browser: String(parsed.browser || "Chrome").slice(0, 60),
          tabId,
          windowId,
          domain: String(parsed.domain || "").slice(0, 180),
          title: String(parsed.title || "").slice(0, 300),
          incognito: Boolean(parsed.incognito),
          timestamp: safeTimestamp,
          nanoClassification: sanitizeNanoClassification(parsed.nanoClassification),
        };

        if (onUpdateCallback) {
          onUpdateCallback(currentBrowserContext);
        }
      } catch (err) {
        console.error("Invalid browser data:", err.message);
      }
    });

    ws.on("close", () => {
      resolvePendingForSocket(ws, "Browser extension disconnected.");
      if (activeContextSocket === ws) {
        activeContextSocket = null;
        currentBrowserContext = null;
      }
      if (wss && wss.clients.size === 0) {
        currentBrowserContext = null;
      }
      console.log("Browser disconnected.");
    });
  });

  return wss;
}

function sendBrowserCommand(command, { timeoutMs = COMMAND_TIMEOUT_MS } = {}) {
  const targetSocket = getTargetSocket();
  if (!targetSocket) {
    return Promise.resolve({ ok: false, error: "Browser extension is not connected." });
  }

  const requestId = crypto.randomUUID();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingCommands.delete(requestId);
      resolve({ ok: false, error: "Browser extension command timed out." });
    }, timeoutMs);

    pendingCommands.set(requestId, {
      resolve,
      timer,
      socket: targetSocket,
    });

    try {
      targetSocket.send(JSON.stringify({ ...command, requestId }));
    } catch (err) {
      clearTimeout(timer);
      pendingCommands.delete(requestId);
      resolve({ ok: false, error: err?.message || "Failed to send browser command." });
    }
  });
}

function closeBrowserTab({
  tabId = null,
  expectedDomain = "",
  timeoutMs = COMMAND_TIMEOUT_MS,
} = {}) {
  const cleanExpected = normalizeDomain(expectedDomain);
  let targetTabId = Number.isInteger(tabId) && tabId >= 0 ? tabId : null;

  if (targetTabId === null && currentBrowserContext?.tabId !== null && currentBrowserContext) {
    const currentDomain = normalizeDomain(currentBrowserContext.domain);
    if (!cleanExpected || currentDomain === cleanExpected) {
      targetTabId = currentBrowserContext.tabId;
    }
  }

  if (targetTabId === null) {
    return Promise.resolve({ ok: false, error: "No controllable browser tab is active." });
  }

  return sendBrowserCommand(
    {
      type: "close-tab",
      tabId: targetTabId,
      expectedDomain: cleanExpected,
    },
    { timeoutMs }
  );
}

function getBrowserContext() {
  return currentBrowserContext;
}

function getBridgeStatus() {
  const clientCount = wss ? wss.clients.size : 0;
  return {
    listening: Boolean(wss),
    connected: clientCount > 0,
    clientCount,
    browser: currentBrowserContext?.browser || null,
  };
}

function closeBrowserBridge() {
  resolvePendingForSocket(null, "Browser bridge closed.");
  if (!wss) {
    activeContextSocket = null;
    currentBrowserContext = null;
    onUpdateCallback = null;
    return;
  }
  try {
    for (const client of wss.clients) {
      try {
        client.terminate();
      } catch {
        // Ignore terminate error
      }
    }
    wss.close();
  } catch (err) {
    console.error("Failed to close Browser Bridge:", err.message);
  }
  wss = null;
  activeContextSocket = null;
  currentBrowserContext = null;
  onUpdateCallback = null;
}

module.exports = {
  startBrowserBridge,
  getBrowserContext,
  getBridgeStatus,
  sendBrowserCommand,
  closeBrowserTab,
  closeBrowserBridge,
};
