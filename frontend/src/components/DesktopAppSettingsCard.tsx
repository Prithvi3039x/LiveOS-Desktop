import { useEffect, useState } from "react";
import type { StartupSettingStatus } from "../types/liveOS";

export default function DesktopAppSettingsCard() {
  const [startup, setStartup] = useState<StartupSettingStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    window.liveOS
      .getStartupSetting?.()
      .then((res) => {
        if (active && res) setStartup(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function handleToggleStartup() {
    if (!startup || busy) return;
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (!window.liveOS.setStartupSetting) return;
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

  return (
    <div className="rounded-xl border border-[#30363D] bg-[#0D1117]/80 p-4 space-y-3">
      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wide text-[#8B949E]">
          Desktop App
        </h4>
        <p className="text-[11px] text-[#6E7681] mt-0.5">
          System integration and local maintenance options.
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
