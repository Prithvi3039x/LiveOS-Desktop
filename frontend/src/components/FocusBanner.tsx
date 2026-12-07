import { useEffect, useState } from "react";
import type { FocusGuardState } from "../types/liveOS";
import { FocusTimerIcon } from "./FigmaPrimitives";
import { buttonDanger, buttonSecondary } from "./ui";

type Props = {
  trackingEnabled?: boolean;
};

export default function FocusBanner({ trackingEnabled = true }: Props) {
  const [focusState, setFocusState] = useState<FocusGuardState | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    window.liveOS.getFocusState().then((state) => {
      if (active) setFocusState(state);
    });
    const unsubscribe = window.liveOS.onFocusGuardUpdate((state) => {
      setFocusState((prev) => {
        if (prev?.targetKey !== state?.targetKey || prev?.zone !== state?.zone) {
          setActionError(null);
        }
        return state;
      });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  if (!focusState?.activeTask) return null;

  async function handleStopFocus() {
    const next = await window.liveOS.stopFocus();
    setFocusState(next);
  }

  async function handleSnooze(durationMinutes: number) {
    if (!focusState?.targetKey) return;
    const next = await window.liveOS.snoozeFocusTarget?.(
      focusState.targetKey,
      durationMinutes
    );
    if (next) setFocusState(next);
  }

  async function handleClearSnooze(targetKey: string) {
    const next = await window.liveOS.clearFocusSnooze?.(targetKey);
    if (next) setFocusState(next);
  }

  async function handleCloseDistractionTab() {
    if (actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const res = await window.liveOS.closeDistractionTab?.();
      if (res?.state) setFocusState(res.state);
      if (!res?.ok) {
        setActionError(res?.error || "Could not close distracting tab.");
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not close distracting tab."
      );
    } finally {
      setActionBusy(false);
    }
  }

  async function handleReturnToWork() {
    if (actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await window.liveOS.returnToWork?.();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not switch back to work."
      );
    } finally {
      setActionBusy(false);
    }
  }

  async function handleAlwaysAllowTarget() {
    if (!focusState?.targetKey || actionBusy) return;
    const rawPattern =
      focusState.targetDomain ||
      focusState.targetKey.replace(/^(domain|app):/, "").replace(/#.*$/, "");
    if (!rawPattern) return;

    setActionBusy(true);
    setActionError(null);
    try {
      const res = await window.liveOS.addFocusRule?.({
        pattern: rawPattern,
        ruleType: "allow",
        label: focusState.targetLabel || rawPattern,
      });
      if (res?.state) setFocusState(res.state);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not add Always Allow rule."
      );
    } finally {
      setActionBusy(false);
    }
  }

  const zone = focusState.zone;
  const isSocial = zone === "tier2_social" || (!zone && focusState.isDrifting);
  const isCommWarning = zone === "tier1_warning";
  const isSnoozed = zone === "snoozed";
  const activeSnoozes = focusState.activeSnoozes || [];

  const containerStyle = isSocial
    ? "border-[#F85149]/65 bg-[#49191B]/55 text-[#E6EDF3]"
    : isCommWarning
      ? "border-[#D29922]/60 bg-[#4A3B1A]/45 text-[#E6EDF3]"
      : "border-[#294569] bg-[#111E2E] text-[#E6EDF3]";

  const badgeStyle = isSocial
    ? "border-[#F85149]/50 bg-[#562527] text-[#F85149]"
    : isCommWarning
      ? "border-[#D29922]/50 bg-[#4A3B1A] text-[#D29922]"
      : "border-[#3FB950]/40 bg-[#1C4529]/75 text-[#3FB950]";

  const badgeText = isSocial
    ? "Distraction feed"
    : isCommWarning
      ? "Communication check"
      : isSnoozed
        ? "Snoozed site"
        : "Focus session active";

  return (
    <div
      role="status"
      aria-live="polite"
      className={`mb-6 rounded-xl border px-4 py-3.5 flex flex-wrap items-center justify-between gap-4 shadow-[0_1px_2px_rgba(0,0,0,0.24)] ${containerStyle}`}
    >
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] ${badgeStyle}`}
          >
            <FocusTimerIcon className="w-3 h-3" />
            <span>{badgeText}</span>
          </span>
          <span className="text-sm font-semibold text-[#E6EDF3] truncate">
            {focusState.activeTask.title}
            {focusState.activePlanBlock?.stepTitle
              ? ` · ${focusState.activePlanBlock.stepTitle}`
              : ""}
          </span>
          <span className="inline-flex items-center rounded-full border border-[#3FB950]/35 bg-[#1C4529]/55 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#3FB950]">
            {focusState.savesToday ?? 0} avoided today
          </span>
        </div>

        <p className="text-xs text-[#8B949E] truncate">
          {!trackingEnabled
            ? "Desktop window tracking is paused in Privacy permissions — enable it to detect off-task switches automatically."
            : isSocial
              ? `${focusState.targetLabel || "Social feed"} flagged (${focusState.driftSeconds}s drift) — close distraction to resume goal`
              : isCommWarning
                ? `${focusState.targetLabel || "Messaging app"} paused deep-work credit — ignore briefly or return to work`
                : isSnoozed
                  ? `${focusState.zoneReason || "Temporarily allowed"} · Productive tracking resumes when you switch back`
                  : `3-Zone guard active · Work & search tabs allowed silently (${focusState.thresholdSeconds}s drift threshold)`}
        </p>

        {actionError && (
          <p className="text-xs text-[#F85149] truncate">{actionError}</p>
        )}

        {activeSnoozes.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {activeSnoozes.map((entry) => (
              <span
                key={entry.targetKey}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#30363D] bg-[#0D1117] px-2 py-0.5 text-[11px] text-[#8B949E]"
              >
                <span>Snoozed: {entry.label}</span>
                <button
                  type="button"
                  onClick={() => handleClearSnooze(entry.targetKey)}
                  aria-label={`Remove snooze for ${entry.label}`}
                  className="text-[#6E7681] hover:text-[#E6EDF3] cursor-pointer"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {isSocial && focusState.canCloseTab && (
          <button
            type="button"
            disabled={actionBusy}
            onClick={handleCloseDistractionTab}
            className={`${buttonDanger} text-xs py-1 disabled:opacity-60`}
          >
            {actionBusy ? "Closing..." : "Close Tab"}
          </button>
        )}
        {isSocial && !focusState.canCloseTab && (
          <button
            type="button"
            disabled={actionBusy}
            onClick={handleReturnToWork}
            className={`${buttonDanger} text-xs py-1 disabled:opacity-60`}
          >
            {focusState.targetType === "desktop"
              ? "Minimize & Return"
              : "Back to Work"}
          </button>
        )}
        {isCommWarning && focusState.targetKey && (
          <>
            <button
              type="button"
              onClick={() => handleSnooze(5)}
              className={`${buttonSecondary} text-xs py-1`}
            >
              Ignore 5m
            </button>
            <button
              type="button"
              onClick={() => handleSnooze(0)}
              className={`${buttonSecondary} text-xs py-1`}
            >
              Allow Session
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={handleAlwaysAllowTarget}
              className={`${buttonSecondary} text-xs py-1 disabled:opacity-60`}
            >
              Always Allow
            </button>
          </>
        )}
        <button
          type="button"
          onClick={handleStopFocus}
          className={buttonSecondary}
        >
          End Focus
        </button>
      </div>
    </div>
  );
}
