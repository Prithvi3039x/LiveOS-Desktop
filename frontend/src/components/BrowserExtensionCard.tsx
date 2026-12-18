import { useEffect, useRef, useState } from "react";
import type { BrowserExtensionStatus } from "../types/liveOS";
import { buttonPrimary, buttonSecondary, subCardClass } from "./ui";

type BrowserExtensionCardProps = {
  compact?: boolean;
};

export default function BrowserExtensionCard({
  compact = false,
}: BrowserExtensionCardProps) {
  const [status, setStatus] = useState<BrowserExtensionStatus | null>(null);
  const [copied, setCopied] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  async function refreshStatus() {
    try {
      const next = await window.liveOS.getExtensionStatus?.();
      if (next) setStatus(next);
    } catch {
      // Ignore status check error
    }
  }

  useEffect(() => {
    let active = true;
    window.liveOS
      .getExtensionStatus?.()
      .then((next) => {
        if (active && next) setStatus(next);
      })
      .catch(() => {});

    const timer = window.setInterval(() => {
      window.liveOS
        .getExtensionStatus?.()
        .then((next) => {
          if (active && next) setStatus(next);
        })
        .catch(() => {});
    }, 5000);

    return () => {
      active = false;
      window.clearInterval(timer);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  async function handleOpenFolder() {
    if (busy) return;
    setBusy(true);
    setOpenError(null);
    try {
      const res = await window.liveOS.openExtensionFolder?.();
      if (res && !res.ok) {
        setOpenError(res.error || "Could not open folder.");
      }
      await refreshStatus();
    } catch (err) {
      setOpenError(
        err instanceof Error ? err.message : "Could not open extension folder."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyPath() {
    if (!status?.path) return;
    try {
      await navigator.clipboard.writeText(status.path);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setOpenError("Could not copy path — click Open Extension Folder.");
    }
  }

  const connected = Boolean(status?.connected);

  return (
    <div className={`${subCardClass} ${compact ? "p-4" : "p-4"} space-y-3`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-xs font-semibold text-[#E6EDF3]">
              Browser Companion Extension (Free · Bundled)
            </h4>
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] ${
                connected
                  ? "border-[#3FB950]/40 bg-[#1C4529]/60 text-[#3FB950]"
                  : "border-[#30363D] bg-[#161B22] text-[#8B949E]"
              }`}
            >
              {connected
                ? `Connected${status?.browser ? ` (${status.browser})` : ""}`
                : "Not Connected Yet"}
            </span>
          </div>
          <p className="text-[11px] text-[#8B949E] leading-relaxed">
            Optional 15-second setup for Chrome, Edge, or Brave: unlocks exact
            website domains, private Incognito masking, on-device Chrome Gemini
            Nano, and 1-click distraction tab closing.
          </p>
        </div>
      </div>

      <ol className="text-[11px] text-[#8B949E] space-y-1 list-decimal list-inside">
        <li>
          Click <strong className="text-[#E6EDF3]">Open Extension Folder</strong>{" "}
          (or copy the folder path below).
        </li>
        <li>
          Open <code className="text-[#E6EDF3]">chrome://extensions</code> (or{" "}
          <code className="text-[#E6EDF3]">edge://extensions</code>) and turn on{" "}
          <strong className="text-[#E6EDF3]">Developer mode</strong>.
        </li>
        <li>
          Click <strong className="text-[#E6EDF3]">Load unpacked</strong> and
          select that <code className="text-[#E6EDF3]">browser-extension</code>{" "}
          folder.
        </li>
      </ol>

      {status?.path && (
        <p className="text-[11px] font-mono text-[#6E7681] bg-[#161B22] border border-[#30363D] rounded-lg px-2.5 py-1.5 break-all">
          {status.path}
        </p>
      )}

      {openError && (
        <p className="text-[11px] text-[#F85149]">{openError}</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy || status?.exists === false}
          onClick={handleOpenFolder}
          className={`${buttonPrimary} py-1.5 px-3 text-xs`}
        >
          {busy ? "Opening..." : "Open Extension Folder"}
        </button>
        {status?.path && (
          <button
            type="button"
            onClick={handleCopyPath}
            className={`${buttonSecondary} py-1.5 px-3 text-xs`}
          >
            {copied ? "Copied Path!" : "Copy Folder Path"}
          </button>
        )}
        <button
          type="button"
          onClick={refreshStatus}
          className={`${buttonSecondary} py-1.5 px-3 text-xs`}
        >
          Check Connection
        </button>
      </div>
    </div>
  );
}
