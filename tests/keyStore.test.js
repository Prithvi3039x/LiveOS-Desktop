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

    // Stored UI OAuth Client ID must not mix with env client secret
    const prevEnvClientId = process.env.GOOGLE_CALENDAR_CLIENT_ID;
    const prevEnvClientSecret = process.env.GOOGLE_CALENDAR_CLIENT_SECRET;
    process.env.GOOGLE_CALENDAR_CLIENT_ID = "env-client-id.apps.googleusercontent.com";
    process.env.GOOGLE_CALENDAR_CLIENT_SECRET = "env-secret-should-not-leak";
    try {
      keyStore.saveCalendarSecrets({
        oauthClient: { clientId: "ui-client-id.apps.googleusercontent.com", clientSecret: "" },
      });
      const cfg = keyStore.getGoogleCalendarClientConfig();
      assert.strictEqual(cfg.source, "safeStorage");
      assert.strictEqual(cfg.clientId, "ui-client-id.apps.googleusercontent.com");
      assert.strictEqual(cfg.clientSecret, "");
    } finally {
      keyStore.clearCalendarSecrets();
      if (prevEnvClientId === undefined) delete process.env.GOOGLE_CALENDAR_CLIENT_ID;
      else process.env.GOOGLE_CALENDAR_CLIENT_ID = prevEnvClientId;
      if (prevEnvClientSecret === undefined) delete process.env.GOOGLE_CALENDAR_CLIENT_SECRET;
      else process.env.GOOGLE_CALENDAR_CLIENT_SECRET = prevEnvClientSecret;
    }

    // With no valid keyFile or memory key, env key reports bundled_env accurately
    const prevGeminiKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = "env-only-gemini-key";
    try {
      assert.strictEqual(keyStore.getKeyStatus().source, "bundled_env");
    } finally {
      if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGeminiKey;
    }
  } finally {
    keyStore.clearApiKey();
    if (!hadLocalData && fs.existsSync(localDataDir)) {
      fs.rmSync(localDataDir, { recursive: true, force: true });
    } else {
      keyStore.saveSettings(prevSettings);
    }
  }
});
