const WebSocket = require("ws");

const BRIDGE_HOST = "127.0.0.1";
const BRIDGE_PORT = 32145;

let currentBrowserContext = null;
let wss = null;
let onUpdateCallback = null;

function sanitizeNanoClassification(raw) {
  if (!raw || typeof raw !== "object") return null;
  const category = String(raw.category || "").toLowerCase();
  const confidence = Number(raw.confidence ?? 0);
  if (!category || Number.isNaN(confidence)) return null;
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
  });

  wss.on("listening", () => {
    console.log(`Browser Bridge listening on ws://${BRIDGE_HOST}:${BRIDGE_PORT}`);
  });

  wss.on("error", (err) => {
    console.error("Browser Bridge error:", err.message);
  });

  wss.on("connection", (ws) => {
    console.log("Browser extension connected.");

    ws.on("message", (message) => {
      try {
        const parsed = JSON.parse(message.toString());
        if (!parsed || typeof parsed !== "object") return;

        currentBrowserContext = {
          browser: String(parsed.browser || "Chrome"),
          domain: String(parsed.domain || ""),
          title: String(parsed.title || ""),
          incognito: Boolean(parsed.incognito),
          timestamp: Number(parsed.timestamp || Date.now()),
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
      if (wss && wss.clients.size === 0) {
        currentBrowserContext = null;
      }
      console.log("Browser disconnected.");
    });
  });

  return wss;
}

function getBrowserContext() {
  return currentBrowserContext;
}

function closeBrowserBridge() {
  if (!wss) return;
  try {
    wss.close();
  } catch (err) {
    console.error("Failed to close Browser Bridge:", err.message);
  }
  wss = null;
  currentBrowserContext = null;
  onUpdateCallback = null;
}

module.exports = {
  startBrowserBridge,
  getBrowserContext,
  closeBrowserBridge,
};
