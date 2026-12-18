import { useEffect, useRef, useState } from "react";
import type { StepCheckInPrompt } from "../types/liveOS";
import { formatDuration } from "../utils/formatTime";
import { ClockLimitIcon } from "./FigmaPrimitives";
import { buttonGhost, buttonPrimary, buttonSecondary, inputClass, subCardClass } from "./ui";

type StepCheckInModalProps = {
  prompt: StepCheckInPrompt | null;
  onResolved: () => void;
};

const EXTEND_PRESETS = [5, 10, 15, 30, 45];

export default function StepCheckInModal({
  prompt,
  onResolved,
}: StepCheckInModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [extendingMode, setExtendingMode] = useState(false);
  const [customMinutesText, setCustomMinutesText] = useState("10");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (prompt) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          // Ignore if already open
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [prompt]);

  async function handleDismiss() {
    if (!prompt || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await window.liveOS.dismissStepCheckIn?.(prompt.blockId);
      setExtendingMode(false);
      setCustomMinutesText("10");
      onResolved();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not dismiss check-in."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleComplete() {
    if (!prompt || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await window.liveOS.completeStepCheckIn?.(prompt.blockId);
      setExtendingMode(false);
      setCustomMinutesText("10");
      onResolved();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not complete step."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleExtend(minutes: number) {
    if (!prompt || busy) return;
    const mins = Math.max(1, Math.min(240, Math.round(minutes)));
    setBusy(true);
    setErrorMsg(null);
    try {
      await window.liveOS.extendStepCheckIn?.(prompt.blockId, mins);
      setExtendingMode(false);
      setCustomMinutesText("10");
      onResolved();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not extend step."
      );
    } finally {
      setBusy(false);
    }
  }

  const parsedCustomMinutes = Math.max(
    1,
    Math.min(240, Math.round(Number(customMinutesText || 10) || 10))
  );

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="step-checkin-title"
      onClose={() => {
        setExtendingMode(false);
        setCustomMinutesText("10");
        setErrorMsg(null);
      }}
      onCancel={(e) => {
        e.preventDefault();
        handleDismiss();
      }}
      className="liveos-dialog w-[min(480px,calc(100vw-2rem))] p-0 overflow-hidden"
    >
      {prompt && (
        <div className="p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#58A6FF]/40 bg-[#111E2E] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[#58A6FF]">
                  <ClockLimitIcon className="w-3 h-3" />
                  <span>Step Check-In</span>
                </span>
                <span className="text-[11px] text-[#8B949E]">
                  {prompt.triggerReason === "end_time_reached"
                    ? `Scheduled end (${prompt.endTime}) reached`
                    : "Planned duration reached"}
                </span>
              </div>
              <h2
                id="step-checkin-title"
                className="text-base font-bold text-[#E6EDF3] pt-1"
              >
                {extendingMode
                  ? "How much extra time do you need?"
                  : "You've taken your defined time for this step — have you completed this?"}
              </h2>
            </div>
          </div>

          <div className={`${subCardClass} p-3.5 space-y-1`}>
            <p className="text-sm font-semibold text-[#E6EDF3] break-words">
              {prompt.stepTitle}
            </p>
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#8B949E]">
              <span className="font-mono">
                {prompt.startTime} – {prompt.endTime}
              </span>
              <span className="text-[#3FB950]">
                {formatDuration(prompt.trackedSeconds)} focused
              </span>
            </div>
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="rounded-lg border border-[#F85149]/45 bg-[#49191B]/55 px-3 py-2 text-xs text-[#F85149]"
            >
              {errorMsg}
            </p>
          )}

          {!extendingMode ? (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  autoFocus
                  disabled={busy}
                  onClick={handleComplete}
                  className={`${buttonPrimary} flex-1 justify-center`}
                >
                  {busy ? "Advancing..." : "Yes, completed & start next"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setExtendingMode(true)}
                  className={`${buttonSecondary} flex-1 justify-center`}
                >
                  No, extend time
                </button>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDismiss}
                  className={buttonGhost}
                >
                  Dismiss for now
                </button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleExtend(parsedCustomMinutes);
              }}
              className="space-y-3"
            >
              <p className="text-xs text-[#8B949E]">
                Extending this step shifts remaining uncompleted steps forward
                with their same time gaps while skipping around fixed
                Constraints.
              </p>

              <div className="flex flex-wrap gap-2">
                {EXTEND_PRESETS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    disabled={busy}
                    onClick={() => setCustomMinutesText(String(mins))}
                    className={
                      parsedCustomMinutes === mins
                        ? `${buttonPrimary} py-1.5 px-3 text-xs`
                        : `${buttonSecondary} py-1.5 px-3 text-xs`
                    }
                  >
                    +{mins}m
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <label
                  htmlFor="extend-custom-minutes"
                  className="text-xs text-[#8B949E] shrink-0"
                >
                  Custom minutes:
                </label>
                <input
                  id="extend-custom-minutes"
                  type="number"
                  min={1}
                  max={240}
                  value={customMinutesText}
                  onChange={(e) => setCustomMinutesText(e.target.value)}
                  className={`${inputClass} w-24 text-xs py-1.5`}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setExtendingMode(false)}
                  className={buttonGhost}
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className={buttonPrimary}
                >
                  {busy
                    ? "Rescheduling..."
                    : `Extend +${parsedCustomMinutes}m & Reschedule`}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </dialog>
  );
}
