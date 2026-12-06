const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const keyStore = require("../ai/keyStore");

test("keyStore manages permission defaults, memory fallback key, and AI mode settings", () => {
  const localDataDir = path.join(__dirname, "..", ".local-data");
  const hadLocalData = fs.existsSync(localDataDir);
  const prevSettings = keyStore.loadSettings();

  try {
    const defaults = keyStore.loadSettings();
    assert.strictEqual(defaults.permissions.floatingWidget, true);
    assert.strictEqual(defaults.permissions.activityTracking, true);

    const saved = keyStore.saveSettings({
      aiMode: "local_only",
      onboardingCompleted: true,
      permissions: { cloudClassification: false },
    });
    assert.strictEqual(saved.aiMode, "local_only");
    assert.strictEqual(saved.onboardingCompleted, true);
    assert.strictEqual(saved.permissions.cloudClassification, false);
    assert.strictEqual(saved.permissions.floatingWidget, true);

    // Outside Electron, keys stay strictly in session memory rather than plaintext disk files
    const keySaveResult = keyStore.setApiKey("test-session-key-12345");
    assert.strictEqual(keySaveResult.persisted, false);
    assert.strictEqual(keySaveResult.method, "memory");
    assert.strictEqual(keyStore.getApiKey(), "test-session-key-12345");
    assert.strictEqual(keyStore.getKeyStatus().source, "session_memory");

    keyStore.clearApiKey();
    assert.throws(() => keyStore.setApiKey("   "), /API key cannot be empty/);
  } finally {
    keyStore.clearApiKey();
    if (!hadLocalData && fs.existsSync(localDataDir)) {
      fs.rmSync(localDataDir, { recursive: true, force: true });
    } else {
      keyStore.saveSettings(prevSettings);
    }
  }
});
