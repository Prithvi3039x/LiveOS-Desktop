const fs = require("fs");
const path = require("path");

let safeStorage = null;
let appRef = null;

try {
  const electron = require("electron");
  safeStorage = electron.safeStorage || null;
  appRef = electron.app || null;
} catch {
  // Running outside Electron (e.g. CLI test)
}

let inMemoryKey = null;
let inMemoryCalendarSecrets = null;
let cachedSettings = null;
let envLoaded = false;

function loadEnvIfPresent() {
  if (envLoaded) return;
  envLoaded = true;
  if (typeof process.loadEnvFile !== "function") return;

  const candidates = [
    path.join(__dirname, "..", ".env"),
    process.resourcesPath ? path.join(process.resourcesPath, ".env") : null,
  ].filter(Boolean);

  for (const envPath of candidates) {
    if (fs.existsSync(envPath)) {
      try {
        process.loadEnvFile(envPath);
        break;
      } catch (err) {
        console.warn("Could not load .env file:", err.message);
      }
    }
  }
}

function getDataDir() {
  if (appRef && typeof appRef.getPath === "function") {
    return appRef.getPath("userData");
  }
  return path.join(__dirname, "..", ".local-data");
}

function getKeyFilePath() {
  return path.join(getDataDir(), "gemini_key.enc");
}

function getSettingsFilePath() {
  return path.join(getDataDir(), "liveos_settings.json");
}

function getCalendarSecretsFilePath() {
  return path.join(getDataDir(), "calendar_secrets.enc");
}

function ensureDataDir() {
  const dir = getDataDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

const DEFAULT_PERMISSIONS = {
  activityTracking: true,
  browserBridge: true,
  focusNotifications: true,
  floatingWidget: true,
  cloudClassification: true,
  cloudTaskMatching: true,
  cloudWeeklySummary: true,
  cloudPlanning: true,
  cloudCalendarSync: true,
};

const DEFAULT_CALENDAR_SYNC = {
  provider: "none", // "none" | "google_oauth" | "ics_url" | "ics_file"
  autoSyncEnabled: true,
  syncIntervalMinutes: 15,
  selectedCalendarIds: ["primary"],
  lastSyncAt: null,
  lastSyncStatus: "idle", // "idle" | "syncing" | "success" | "error"
  lastSyncError: null,
  lastSyncedCount: 0,
  accountEmail: null,
};

function loadSettings() {
  if (cachedSettings) return cachedSettings;
  const defaults = {
    aiMode: "hybrid", // "hybrid" | "local_only"
    fastModel: "gemini-3.5-flash-lite",
    reasoningModel: "gemini-4-hydrogen",
    onboardingCompleted: false,
    permissions: { ...DEFAULT_PERMISSIONS },
    calendarSync: { ...DEFAULT_CALENDAR_SYNC },
  };
  try {
    const file = getSettingsFilePath();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      cachedSettings = {
        ...defaults,
        ...parsed,
        permissions: {
          ...DEFAULT_PERMISSIONS,
          ...(parsed.permissions || {}),
        },
        calendarSync: {
          ...DEFAULT_CALENDAR_SYNC,
          ...(parsed.calendarSync || {}),
        },
      };
      return cachedSettings;
    }
  } catch (err) {
    console.warn("Could not read settings file:", err.message);
  }
  cachedSettings = defaults;
  return cachedSettings;
}

function saveSettings(partial = {}) {
  ensureDataDir();
  const prev = loadSettings();
  const next = {
    ...prev,
    ...partial,
    permissions: {
      ...DEFAULT_PERMISSIONS,
      ...(prev.permissions || {}),
      ...(partial.permissions || {}),
    },
    calendarSync: {
      ...DEFAULT_CALENDAR_SYNC,
      ...(prev.calendarSync || {}),
      ...(partial.calendarSync || {}),
    },
  };
  cachedSettings = next;
  fs.writeFileSync(getSettingsFilePath(), JSON.stringify(next, null, 2), "utf8");
  return next;
}

function isEncryptionAvailable() {
  try {
    return Boolean(safeStorage && safeStorage.isEncryptionAvailable());
  } catch {
    return false;
  }
}

function setApiKey(rawKey) {
  const trimmed = String(rawKey || "").trim();
  if (!trimmed) {
    throw new Error("API key cannot be empty.");
  }

  if (isEncryptionAvailable()) {
    ensureDataDir();
    const encrypted = safeStorage.encryptString(trimmed);
    fs.writeFileSync(getKeyFilePath(), encrypted);
    inMemoryKey = null;
    return { persisted: true, method: "safeStorage" };
  }

  // Never write plaintext keys to disk if OS keychain is unavailable.
  inMemoryKey = trimmed;
  return { persisted: false, method: "memory" };
}

function clearApiKey() {
  inMemoryKey = null;
  const file = getKeyFilePath();
  if (fs.existsSync(file)) {
    fs.unlinkSync(file);
  }
}

function getApiKey() {
  loadEnvIfPresent();
  if (inMemoryKey) return inMemoryKey;

  const keyFile = getKeyFilePath();
  if (isEncryptionAvailable() && fs.existsSync(keyFile)) {
    try {
      const buffer = fs.readFileSync(keyFile);
      const decrypted = safeStorage.decryptString(buffer);
      if (decrypted && decrypted.trim()) {
        return decrypted.trim();
      }
    } catch (err) {
      console.error("Failed to decrypt stored Gemini API key:", err.message);
    }
  }

  const envKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  return envKey ? String(envKey).trim() : null;
}

function getKeyStatus() {
  loadEnvIfPresent();
  const keyFile = getKeyFilePath();
  const hasStoredKey = isEncryptionAvailable() && fs.existsSync(keyFile) && Boolean(getApiKey());
  const hasMemoryKey = Boolean(inMemoryKey);
  const hasEnvKey = Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
  const settings = loadSettings();

  let source = "none";
  if (hasMemoryKey) source = "session_memory";
  else if (hasStoredKey) source = "safeStorage";
  else if (hasEnvKey) source = "bundled_env";

  return {
    configured: source !== "none",
    source,
    safeStorageAvailable: isEncryptionAvailable(),
    aiMode: settings.aiMode,
    fastModel: settings.fastModel,
    reasoningModel: settings.reasoningModel,
    onboardingCompleted: Boolean(settings.onboardingCompleted),
    permissions: { ...DEFAULT_PERMISSIONS, ...(settings.permissions || {}) },
  };
}

function loadCalendarSecrets() {
  if (inMemoryCalendarSecrets) {
    return { ...inMemoryCalendarSecrets };
  }
  const file = getCalendarSecretsFilePath();
  if (isEncryptionAvailable() && fs.existsSync(file)) {
    try {
      const buffer = fs.readFileSync(file);
      const decrypted = safeStorage.decryptString(buffer);
      const parsed = JSON.parse(decrypted);
      if (parsed && typeof parsed === "object") {
        return parsed;
      }
    } catch (err) {
      console.error("Failed to decrypt stored calendar credentials:", err.message);
    }
  }
  return {};
}

function saveCalendarSecrets(partial = {}) {
  const prev = loadCalendarSecrets();
  const next = { ...prev, ...partial };
  for (const key of Object.keys(next)) {
    if (next[key] === null || next[key] === undefined) {
      delete next[key];
    }
  }

  if (Object.keys(next).length === 0) {
    clearCalendarSecrets();
    return { persisted: true, data: {} };
  }

  if (isEncryptionAvailable()) {
    ensureDataDir();
    const encrypted = safeStorage.encryptString(JSON.stringify(next));
    fs.writeFileSync(getCalendarSecretsFilePath(), encrypted);
    inMemoryCalendarSecrets = null;
    return { persisted: true, data: next };
  }

  inMemoryCalendarSecrets = next;
  return { persisted: false, data: next };
}

function clearCalendarSecrets() {
  inMemoryCalendarSecrets = null;
  const file = getCalendarSecretsFilePath();
  if (fs.existsSync(file)) {
    fs.unlinkSync(file);
  }
}

function getGoogleCalendarClientConfig() {
  loadEnvIfPresent();
  const secrets = loadCalendarSecrets();
  const envClientId = String(process.env.GOOGLE_CALENDAR_CLIENT_ID || "").trim();
  const envClientSecret = String(process.env.GOOGLE_CALENDAR_CLIENT_SECRET || "").trim();
  const storedClientId = String(secrets?.oauthClient?.clientId || "").trim();
  const storedClientSecret = String(secrets?.oauthClient?.clientSecret || "").trim();

  return {
    clientId: storedClientId || envClientId || "",
    clientSecret: storedClientSecret || envClientSecret || "",
    source: storedClientId ? "safeStorage" : envClientId ? "env" : "none",
  };
}

module.exports = {
  getApiKey,
  setApiKey,
  clearApiKey,
  getKeyStatus,
  loadSettings,
  saveSettings,
  loadCalendarSecrets,
  saveCalendarSecrets,
  clearCalendarSecrets,
  getGoogleCalendarClientConfig,
};
