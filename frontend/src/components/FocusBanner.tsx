import { useEffect, useState } from "react";
import type { FocusGuardState } from "../types/liveOS";
import { FocusTimerIcon } from "./FigmaPrimitives";
import { buttonSecondary } from "./ui";

type Props = {
  trackingEnabled?: boolean;
};

export default function FocusBanner({ trackingEnabled = true }: Props) {
  const [focusState, setFocusState] = useState<FocusGuardState | null>(null);

  useEffect(() => {
    let active = true;
    window.liveOS.getFocusState().then((state) => {
      if (active) setFocusState(state);
    });
    const unsubscribe = window.liveOS.onFocusGuardUpdate((state) => {
      setFocusState(state);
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

  const isDrifting = focusState.isDrifting;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`mb-6 rounded-xl border px-4 py-3.5 flex flex-wrap items-center justify-between gap-4 shadow-[0_1px_2px_rgba(0,0,0,0.24)] ${
        isDrifting
          ? "border-[#D29922]/60 bg-[#4A3B1A]/45 text-[#E6EDF3]"
          : "border-[#294569] bg-[#111E2E] text-[#E6EDF3]"
      }`}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] ${
              isDrifting
                ? "border-[#D29922]/50 bg-[#4A3B1A] text-[#D29922]"
                : "border-[#3FB950]/40 bg-[#1C4529]/75 text-[#3FB950]"
            }`}
          >
            <FocusTimerIcon className="w-3 h-3" />
            <span>
              {isDrifting ? "Drift detected" : "Focus session active"}
            </span>
          </span>
          <span className="text-sm font-semibold text-[#E6EDF3] truncate">
            {focusState.activeTask.title}
            {focusState.activePlanBlock?.stepTitle
              ? ` · ${focusState.activePlanBlock.stepTitle}`
              : ""}
          </span>
        </div>

        <p className="text-xs text-[#8B949E] truncate">
          {!trackingEnabled
            ? "Desktop window tracking is paused in Privacy permissions — enable it to detect off-task switches automatically."
            : isDrifting
              ? `${focusState.driftSeconds}s off-task${focusState.lastReason ? ` · ${focusState.lastReason}` : ""}`
              : `Watching for sustained off-task drift (${focusState.thresholdSeconds}s threshold) · Non-essential nudges paused`}
        </p>
      </div>

      <button
        type="button"
        onClick={handleStopFocus}
        className={buttonSecondary}
      >
        End Focus
      </button>
    </div>
  );
}
