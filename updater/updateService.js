function createUpdateService({
  autoUpdater = null,
  currentVersion = "0.0.0",
  isPackaged = false,
  onStatusChange = () => {},
} = {}) {
  let status = {
    state: isPackaged && autoUpdater ? "idle" : "unsupported",
    currentVersion,
    availableVersion: null,
    downloadPercent: 0,
    error: null,
    packaged: Boolean(isPackaged),
    lastCheckedAt: null,
  };

  function emit(patch = {}) {
    status = { ...status, ...patch };
    try {
      onStatusChange({ ...status });
    } catch {
      // Non-blocking renderer notification failure
    }
    return { ...status };
  }

  function resolveUpdater() {
    if (autoUpdater) return autoUpdater;
    if (!isPackaged) return null;
    try {
      return require("electron-updater").autoUpdater;
    } catch {
      return null;
    }
  }

  let wired = false;
  let updaterRef = null;

  function ensureUpdaterWired() {
    if (wired) return updaterRef;
    updaterRef = resolveUpdater();
    if (!updaterRef) return null;

    updaterRef.autoDownload = false;
    updaterRef.autoInstallOnAppQuit = true;

    updaterRef.on("checking-for-update", () => {
      emit({ state: "checking", error: null });
    });

    updaterRef.on("update-available", (info) => {
      emit({
        state: "available",
        availableVersion: info?.version || null,
        downloadPercent: 0,
        error: null,
        lastCheckedAt: new Date().toISOString(),
      });
    });

    updaterRef.on("update-not-available", () => {
      emit({
        state: "up-to-date",
        availableVersion: null,
        downloadPercent: 0,
        error: null,
        lastCheckedAt: new Date().toISOString(),
      });
    });

    updaterRef.on("download-progress", (progress) => {
      emit({
        state: "downloading",
        downloadPercent: Math.max(0, Math.min(100, Math.round(Number(progress?.percent || 0)))),
      });
    });

    updaterRef.on("update-downloaded", (info) => {
      emit({
        state: "downloaded",
        availableVersion: info?.version || status.availableVersion,
        downloadPercent: 100,
        error: null,
      });
    });

    updaterRef.on("error", (err) => {
      emit({
        state: "error",
        error: String(err?.message || "Update check failed.").slice(0, 220),
      });
    });

    wired = true;
    return updaterRef;
  }

  function getStatus() {
    return { ...status };
  }

  async function checkForUpdates() {
    if (!isPackaged) {
      return emit({
        state: "unsupported",
        error: "Auto-updates run only in packaged LiveOS builds.",
        lastCheckedAt: new Date().toISOString(),
      });
    }
    const updater = ensureUpdaterWired();
    if (!updater) {
      return emit({
        state: "error",
        error: "Updater module is unavailable.",
      });
    }
    emit({ state: "checking", error: null });
    try {
      await updater.checkForUpdates();
      return getStatus();
    } catch (err) {
      return emit({
        state: "error",
        error: String(err?.message || "Update check failed.").slice(0, 220),
        lastCheckedAt: new Date().toISOString(),
      });
    }
  }

  async function downloadUpdate() {
    if (!isPackaged) {
      return emit({ state: "unsupported", error: "Packaged build required." });
    }
    const updater = ensureUpdaterWired();
    if (!updater) {
      return emit({ state: "error", error: "Updater module is unavailable." });
    }
    emit({ state: "downloading", downloadPercent: 0, error: null });
    try {
      await updater.downloadUpdate();
      return getStatus();
    } catch (err) {
      return emit({
        state: "error",
        error: String(err?.message || "Update download failed.").slice(0, 220),
      });
    }
  }

  function installUpdate() {
    const updater = ensureUpdaterWired();
    if (!isPackaged || !updater || status.state !== "downloaded") {
      return false;
    }
    updater.quitAndInstall(false, true);
    return true;
  }

  return {
    getStatus,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
  };
}

module.exports = { createUpdateService };
