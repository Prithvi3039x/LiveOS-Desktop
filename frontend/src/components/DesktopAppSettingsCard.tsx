import { useEffect, useState } from "react";
import type { DatabaseInfo, StartupSettingStatus } from "../types/liveOS";
import { buttonSecondary } from "./ui";

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function DesktopAppSettingsCard() {
  const [startup, setStartup] = useState<StartupSettingStatus | null>(null);
  const [dbInfo, setDbInfo] = useState<DatabaseInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function refreshDbInfo() {
    try {
      const info = await window.liveOS.getDatabaseInfo?.();
      if (info) setDbInfo(info);
    } catch {
      // Non-blocking
    }
  }

  useEffect(() => {
    let active = true;
    window.liveOS
      .getStartupSetting?.()
      .then((res) => {
        if (active && res) setStartup(res);
      })
      .catch(() => {});
    window.liveOS
      .getDatabaseInfo?.()
      .then((info) => {
        if (active && info) setDbInfo(info);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function handleToggleStartup() {
    if (!startup || busy || !window.liveOS.setStartupSetting) return;
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const next = await window.liveOS.setStartupSetting(!startup.openAtLogin);
      setStartup(next);
      setStatusMessage(
        next.openAtLogin
          ? "LiveOS will launch automatically when you sign in."
          : "Launch on startup disabled."
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to update startup setting."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleExportBackup() {
    if (busy || !window.liveOS.exportDatabaseBackup) return;
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await window.liveOS.exportDatabaseBackup();
      if (res.canceled) return;
      if (!res.ok) {
        setErrorMessage(res.error || "Failed to export SQLite backup.");
        return;
      }
      setStatusMessage(
        `Backup saved (${formatBytes(res.sizeBytes || 0)}, ${res.counts?.tasks ?? 0} goals, ${res.counts?.sessions ?? 0} sessions).`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to export SQLite backup."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRestoreBackup() {
    if (busy || !window.liveOS.restoreDatabaseBackup) return;
    const confirmed = window.confirm(
      "Restore a SQLite backup? Your current database will first be saved as a .pre-restore.bak safety copy."
    );
    if (!confirmed) return;

    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await window.liveOS.restoreDatabaseBackup();
      if (res.canceled) return;
      if (!res.ok) {
        setErrorMessage(res.error || "Failed to restore SQLite backup.");
        return;
      }
      await refreshDbInfo();
      setStatusMessage(
        `Backup restored (${res.counts?.tasks ?? 0} goals, ${res.counts?.sessions ?? 0} sessions). A safety copy was saved.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to restore SQLite backup."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-[#30363D] bg-[#0D1117]/80 p-4 space-y-3">
      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wide text-[#8B949E]">
          Desktop App
        </h4>
        <p className="text-[11px] text-[#6E7681] mt-0.5">
          System integration, local SQLite backup/restore, and maintenance.
        </p>
      </div>

      <label className="flex items-start justify-between gap-3 rounded-lg border border-[#30363D] bg-[#161B22]/60 px-3.5 py-2.5 cursor-pointer">
        <span className="space-y-0.5 min-w-0">
          <span className="flex items-center gap-2 text-xs font-medium text-[#E6EDF3]">
            <span>Launch LiveOS on system startup</span>
            <span className="rounded bg-[#161B22] border border-[#30363D] px-1.5 py-px text-[9px] font-bold uppercase text-[#8B949E]">
              Device
            </span>
          </span>
          <span className="block text-[11px] text-[#8B949E]">
            {startup && !startup.supported
              ? "Auto-start registration is supported on Windows and macOS."
              : startup && !startup.packaged
                ? "Packaged build required to register OS login startup safely (saved as preference in dev mode)."
                : "Automatically open LiveOS when you sign in to your computer."}
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-label="Launch LiveOS on system startup"
          checked={Boolean(startup?.openAtLogin)}
          disabled={!startup || busy || !startup.supported}
          onChange={handleToggleStartup}
          className="liveos-switch mt-0.5"
        />
      </label>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#30363D] bg-[#161B22]/60 px-3.5 py-2.5">
        <div className="space-y-0.5 min-w-0">
          <p className="text-xs font-medium text-[#E6EDF3]">
            Local SQLite Database Backup
          </p>
          <p className="text-[11px] text-[#8B949E]">
            {dbInfo?.exists
              ? `Current DB size: ${formatBytes(dbInfo.sizeBytes)}. Verified via VACUUM INTO + integrity check.`
              : "Export or restore goals, history, plans, constraints, and focus rules."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleExportBackup}
            className={buttonSecondary}
          >
            Export Backup
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleRestoreBackup}
            className={buttonSecondary}
          >
            Restore Backup
          </button>
        </div>
      </div>

      {statusMessage && (
        <p role="status" className="text-[11px] text-[#3FB950]">
          {statusMessage}
        </p>
      )}
      {errorMessage && (
        <p role="alert" className="text-[11px] text-[#F85149]">
          {errorMessage}
        </p>
      )}
    </div>
  );
}
