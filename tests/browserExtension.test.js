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

test("package-extension builds valid Chromium and Firefox MV3 store zip archives", () => {
  const os = require("node:os");
  const { buildStoreManifests, packageExtensions } = require("../scripts/package-extension");
  const base = JSON.parse(
    fs.readFileSync(path.join(__dirname, "..", "browser-extension", "manifest.json"), "utf8")
  );

  const manifests = buildStoreManifests(base);
  assert.strictEqual(manifests.chromium.background.service_worker, "background.js");
  assert.deepStrictEqual(manifests.firefox.background.scripts, ["background.js"]);
  assert.ok(manifests.firefox.browser_specific_settings.gecko.id);

  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-ext-pkg-"));
  try {
    const packaged = packageExtensions({ outDir: tmpOut });
    const edgeZip = fs.readFileSync(packaged.edgeChromePath);
    const ffZip = fs.readFileSync(packaged.firefoxPath);
    // Standard ZIP local file header signature (PK\x03\x04)
    assert.strictEqual(edgeZip.readUInt32LE(0), 0x04034b50);
    assert.strictEqual(ffZip.readUInt32LE(0), 0x04034b50);
    assert.ok(edgeZip.length > 500 && ffZip.length > 500);
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});
