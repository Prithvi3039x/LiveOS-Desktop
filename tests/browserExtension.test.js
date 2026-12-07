const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("browser extension uses Manifest V3, minimal permissions, loopback bridge, and Gemini Nano", () => {
  const extDir = path.join(__dirname, "..", "browser-extension");
  const manifest = JSON.parse(fs.readFileSync(path.join(extDir, "manifest.json"), "utf8"));
  const backgroundSrc = fs.readFileSync(path.join(extDir, "background.js"), "utf8");

  assert.strictEqual(manifest.manifest_version, 3);
  assert.strictEqual(manifest.background.service_worker, "background.js");
  assert.deepStrictEqual(manifest.permissions, ["tabs", "alarms", "storage"]);

  assert.ok(backgroundSrc.includes("ws://127.0.0.1:32145"));
  assert.ok(backgroundSrc.includes("globalThis.LanguageModel"));
  assert.ok(backgroundSrc.includes("tab.incognito"));
  assert.ok(backgroundSrc.includes("session?.destroy()"));
  assert.ok(backgroundSrc.includes("socket.onmessage"));
  assert.ok(backgroundSrc.includes("chrome.tabs.remove"));
  assert.ok(backgroundSrc.includes("command-result"));
});
