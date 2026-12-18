import { useEffect, useRef, useState } from "react";
import type {
  ActivityAnalytics,
  CurrentActivity,
  FocusGuardState,
  FocusSaveStats,
  KeyStatus,
  StepCheckInPrompt,
} from "../types/liveOS";
import { formatDuration } from "../utils/formatTime";
import {
  CategoryPill,
  LogoIcon,
  ModelBadge,
  ShieldIcon,
} from "./FigmaPrimitives";
import { buttonDanger, buttonPrimary, buttonSecondary } from "./ui";

export default function FloatingWidget() {
  const [expanded, setExpanded] = useState(
    () => typeof window !== "undefined" && window.innerWidth > 120
  );
  const [currentActivity, setCurrentActivity] =
    useState<CurrentActivity | null>(null);
  const [focusState, setFocusState] = useState<FocusGuardState | null>(null);
  const [analytics, setAnalytics] = useState<ActivityAnalytics | null>(null);
  const [focusStats, setFocusStats] = useState<FocusSaveStats>({
    savesToday: 0,
    savesTotal: 0,
  });
  const [keyStatus, setKeyStatus] = useState<KeyStatus | null>(null);
  const [stepCheckIn, setStepCheckIn] = useState<StepCheckInPrompt | null>(
    null
  );
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const dragRef = useRef({
    active: false,
    moved: false,
    startMouseX: 0,
    startMouseY: 0,
    startWinX: 0,
    startWinY: 0,
  });

  useEffect(() => {
    document.documentElement.classList.add("liveos-widget-mode");
    return () => {
      document.documentElement.classList.remove("liveos-widget-mode");
    };
  }, []);

  useEffect(() => {
    let active = true;

    const loadStats = () => {
      Promise.all([
        window.liveOS.getFocusState(),
        window.liveOS.getActivityAnalytics(1),
        window.liveOS.getKeyStatus(),
        typeof window.liveOS.getFocusStats === "function"
          ? window.liveOS.getFocusStats()
          : Promise.resolve({ savesToday: 0, savesTotal: 0 }),
        window.liveOS.getStepCheckIn?.() ?? Promise.resolve(null),
      ]).then(([focus, data, status, stats, prompt]) => {
        if (!active) return;
        setFocusState(focus);
        setAnalytics(data);
        setKeyStatus(status);
        setFocusStats(stats);
        setStepCheckIn(prompt);
      });
    };

    loadStats();
    const unsubActivity = window.liveOS.onCurrentActivity((data) => {
      setCurrentActivity(data);
    });
    const unsubFocus = window.liveOS.onFocusGuardUpdate((state) => {
      setFocusState((prev) => {
        if (
          prev?.targetKey !== state?.targetKey ||
          prev?.zone !== state?.zone
        ) {
          setActionError(null);
        }
        return state;
      });
      if (
        typeof state.savesToday === "number" ||
        typeof state.savesTotal === "number"
      ) {
        setFocusStats({
          savesToday: state.savesToday ?? 0,
          savesTotal: state.savesTotal ?? 0,
        });
      }
    });
    const unsubStatus = window.liveOS.onKeyStatusUpdate?.((status) => {
      setKeyStatus(status);
    });
    const unsubExpanded = window.liveOS.onWidgetExpandedChanged?.((next) => {
      setExpanded(Boolean(next));
    });
    const unsubCheckIn = window.liveOS.onStepCheckInPrompt?.((prompt) => {
      setStepCheckIn(prompt);
    });
    const syncExpandedFromWindow = () => {
      if (window.innerWidth > 0) {
        setExpanded(window.innerWidth > 120);
      }
    };
    syncExpandedFromWindow();
    window.addEventListener("resize", syncExpandedFromWindow);
    const timer = setInterval(loadStats, 10000);

    return () => {
      active = false;
      unsubActivity();
      unsubFocus();
      unsubStatus?.();
      unsubExpanded?.();
      unsubCheckIn?.();
      window.removeEventListener("resize", syncExpandedFromWindow);
      clearInterval(timer);
    };
  }, []);

  async function toggleExpanded(nextExpanded: boolean) {
    setExpanded(nextExpanded);
    await window.liveOS.setWidgetExpanded?.(nextExpanded);
  }

  function handlePointerDown(e: React.PointerEvent<HTMLElement>) {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button[data-no-drag='true']")) {
      return;
    }
    dragRef.current = {
      active: true,
      moved: false,
      startMouseX: e.screenX,
      startMouseY: e.screenY,
      startWinX: window.screenX,
      startWinY: window.screenY,
    };
    try {
      if (typeof e.pointerId === "number") {
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    } catch {
      // Synthetic or ended pointer events do not have an active pointerId
    }
  }

  function handlePointerMove(e: React.PointerEvent<HTMLElement>) {
    const drag = dragRef.current;
    if (!drag.active) return;
    const dx = e.screenX - drag.startMouseX;
    const dy = e.screenY - drag.startMouseY;
    if (Math.hypot(dx, dy) > 4) {
      drag.moved = true;
    }
    if (!drag.moved) return;
    window.liveOS.moveWidget?.(
      Math.round(drag.startWinX + dx),
      Math.round(drag.startWinY + dy)
    );
  }

  function handlePointerUp(expandOnClick: boolean) {
    const drag = dragRef.current;
    if (!drag.active) return;
    drag.active = false;
    if (!drag.moved && expandOnClick) {
      toggleExpanded(true);
    }
    drag.moved = false;
  }

  async function handleOpenApp() {
    setExpanded(false);
    try {
      await window.liveOS.openMainApp?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not open LiveOS.");
    }
  }

  async function handleSnooze(durationMinutes: number) {
    if (!focusState?.targetKey) return;
    try {
      const next = await window.liveOS.snoozeFocusTarget?.(
        focusState.targetKey,
        durationMinutes
      );
      if (next) {
        setFocusState(next);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not snooze.");
    }
  }

  async function handleStopFocus() {
    setActionError(null);
    try {
      const next = await window.liveOS.stopFocus();
      setFocusState(next);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not stop Focus.");
    }
  }

  async function handleCloseDistractionTab() {
    if (actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const res = await window.liveOS.closeDistractionTab?.();
      if (res?.state) {
        setFocusState(res.state);
      }
      if (!res?.ok) {
        setActionError(res?.error || "Could not close tab.");
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not close tab."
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
      if (window.liveOS.returnToWork) {
        await window.liveOS.returnToWork();
      } else {
        await handleOpenApp();
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not switch back."
      );
    } finally {
      setActionBusy(false);
    }
  }

  const trackingEnabled = keyStatus?.permissions?.activityTracking !== false;
  const isFocusing = Boolean(focusState?.activeTask);
  const zone = focusState?.zone;
  const isSocialDistraction =
    isFocusing && (zone === "tier2_social" || (!zone && Boolean(focusState?.isDrifting)));
  const isCommWarning = isFocusing && zone === "tier1_warning";
  const isSnoozed = isFocusing && zone === "snoozed";

  let accentHex = "#3FB950";
  let statusText = "Tracking on";
  if (!trackingEnabled) {
    accentHex = "#6E7681";
    statusText = "Tracking paused";
  } else if (isSocialDistraction) {
    accentHex = "#F85149";
    statusText = "Return to goal";
  } else if (isCommWarning) {
    accentHex = "#D29922";
    statusText = "Message check";
  } else if (isSnoozed) {
    accentHex = "#3FB950";
    statusText = "Snoozed";
  } else if (isFocusing) {
    accentHex = "#58A6FF";
    statusText = "Focusing";
  } else if (currentActivity?.idle) {
    accentHex = "#6E7681";
    statusText = "Idle / Away";
  }

  const liveAnnouncement = isSocialDistraction
    ? `Distraction alert: ${focusState?.targetLabel || currentActivity?.app || "off-task feed"}. Return to ${focusState?.activeTask?.title || "your goal"}.`
    : isCommWarning
      ? `Communication check on ${focusState?.targetLabel || currentActivity?.app || "messaging"}. Ignore or allow for this session.`
      : "";

  const totals = analytics?.totals;
  const totalTracked = totals?.totalTrackedSeconds ?? 0;
  const productiveRatio =
    totalTracked > 0 && totals
      ? Math.round((totals.productiveSeconds / totalTracked) * 100)
      : 0;
  const savesToday = focusState?.savesToday ?? focusStats.savesToday;

  if (!expanded) {
    return (
      <div className="w-screen h-screen flex items-center justify-center bg-transparent select-none overflow-hidden">
        <div aria-live="polite" className="sr-only">
          {liveAnnouncement}
        </div>
        <button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={() => handlePointerUp(true)}
          onPointerCancel={() => handlePointerUp(false)}
          onClick={(e) => {
            if (e.detail === 0) toggleExpanded(true);
          }}
          title={`LiveOS — ${statusText}${currentActivity?.app ? ` (${currentActivity.app})` : ""} · ${savesToday} avoided today. Click to inspect or drag to move.`}
          aria-label="LiveOS Floating Status Orb"
          style={{
            borderColor: accentHex,
            boxShadow: isSocialDistraction
              ? "0 0 18px rgba(248, 81, 73, 0.55)"
              : isCommWarning
                ? "0 0 14px rgba(210, 153, 34, 0.4)"
                : "0 6px 20px rgba(0, 0, 0, 0.6)",
          }}
          className={`w-14 h-14 rounded-2xl border-2 bg-[#10151C]/95 flex flex-col items-center justify-center gap-1 cursor-grab active:cursor-grabbing hover:brightness-110 transition-colors ${
            isSocialDistraction || stepCheckIn ? "liveos-orb-alert-pulse" : ""
          }`}
        >
          <LogoIcon
            className={`w-6 h-6 ${
              isSocialDistraction
                ? "text-[#F85149]"
                : isCommWarning
                  ? "text-[#D29922]"
                  : "text-[#58A6FF]"
            }`}
          />
          <span
            className="w-2 h-2 rounded-full"
            style={{ backgroundColor: accentHex }}
          />
        </button>
      </div>
    );
  }

  return (
    <div className="w-screen h-screen p-1.5 bg-transparent select-none overflow-hidden">
      <div aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>
      <section
        style={{
          borderColor: isSocialDistraction
            ? "rgba(248, 81, 73, 0.65)"
            : isCommWarning
              ? "rgba(210, 153, 34, 0.55)"
              : "#30363D",
        }}
        className="w-full h-full rounded-xl border bg-[#161B22] text-[#E6EDF3] shadow-2xl p-3 flex flex-col justify-between gap-2"
      >
        {/* Header */}
        <header
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={() => handlePointerUp(false)}
          onPointerCancel={() => handlePointerUp(false)}
          className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#30363D] cursor-grab active:cursor-grabbing shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              style={{ borderColor: accentHex, color: accentHex }}
              className="inline-flex items-center gap-1.5 rounded-full border bg-[#0D1117] px-2.5 py-0.5 text-[11px] font-semibold shrink-0"
            >
              <span>●</span>
              <span>{statusText}</span>
            </span>
            <span className="text-[11px] font-semibold tabular-nums text-[#8B949E] truncate">
              {formatDuration(totalTracked)} today
            </span>
          </div>

          <button
            type="button"
            data-no-drag="true"
            onClick={() => toggleExpanded(false)}
            aria-label="Minimize to floating orb"
            className="rounded-md border border-[#30363D] bg-[#0D1117] px-2 py-0.5 text-xs text-[#8B949E] hover:text-[#E6EDF3] cursor-pointer shrink-0"
          >
            ×
          </button>
        </header>

        {/* Step Time Check-In Prompt */}
        {stepCheckIn && !isSocialDistraction && (
          <div className="rounded-lg border border-[#58A6FF]/55 bg-[#111E2E] px-2.5 py-2 space-y-1.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#58A6FF]">
                STEP TIME REACHED
              </span>
              <span className="text-[11px] font-mono text-[#8B949E]">
                {stepCheckIn.endTime}
              </span>
            </div>
            <p className="text-xs text-[#E6EDF3] truncate">
              Completed{" "}
              <span className="font-semibold">{stepCheckIn.stepTitle}</span>?
            </p>
            <div className="flex items-center gap-1.5 pt-0.5">
              <button
                type="button"
                data-no-drag="true"
                disabled={actionBusy}
                onClick={async () => {
                  setActionBusy(true);
                  setActionError(null);
                  try {
                    await window.liveOS.completeStepCheckIn?.(
                      stepCheckIn.blockId
                    );
                    setStepCheckIn(null);
                  } catch (err) {
                    setActionError(
                      err instanceof Error ? err.message : "Could not complete step."
                    );
                  } finally {
                    setActionBusy(false);
                  }
                }}
                className={`${buttonPrimary} py-1 px-2 text-[11px] flex-1 cursor-pointer disabled:opacity-60`}
              >
                Yes, Next
              </button>
              <button
                type="button"
                data-no-drag="true"
                disabled={actionBusy}
                onClick={async () => {
                  setActionBusy(true);
                  setActionError(null);
                  try {
                    await window.liveOS.extendStepCheckIn?.(
                      stepCheckIn.blockId,
                      10
                    );
                    setStepCheckIn(null);
                  } catch (err) {
                    setActionError(
                      err instanceof Error ? err.message : "Could not extend step."
                    );
                  } finally {
                    setActionBusy(false);
                  }
                }}
                className={`${buttonSecondary} py-1 px-2 text-[11px] cursor-pointer disabled:opacity-60`}
              >
                +10m
              </button>
              <button
                type="button"
                data-no-drag="true"
                disabled={actionBusy}
                onClick={() => window.liveOS.openMainApp?.()}
                className={`${buttonSecondary} py-1 px-2 text-[11px] cursor-pointer disabled:opacity-60`}
              >
                Extend
              </button>
            </div>
          </div>
        )}

        {/* Tier 2 Red Social / Distraction Prompt */}
        {isSocialDistraction && focusState?.activeTask && (
          <div className="rounded-lg border border-[#F85149]/55 bg-[#49191B]/75 px-2.5 py-2 space-y-1.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#F85149]">
                RETURN TO YOUR GOAL
              </span>
              <span className="text-[11px] font-semibold tabular-nums text-[#F85149]">
                {focusState.driftSeconds}s drift
              </span>
            </div>
            <p className="text-xs text-[#E6EDF3] truncate">
              {focusState.canCloseTab
                ? `Close ${focusState.targetLabel || currentActivity?.app} and resume `
                : focusState.targetType === "desktop"
                  ? `Minimize ${focusState.targetLabel || currentActivity?.app} and resume `
                  : `Leave ${focusState.targetLabel || currentActivity?.app} and resume `}
              <span className="font-semibold">{focusState.activeTask.title}</span>.
            </p>
            <div className="flex items-center gap-2 pt-0.5">
              {focusState.canCloseTab ? (
                <>
                  <button
                    type="button"
                    data-no-drag="true"
                    disabled={actionBusy}
                    onClick={handleCloseDistractionTab}
                    className={`${buttonDanger} py-1 px-2.5 text-[11px] flex-1 cursor-pointer disabled:opacity-60`}
                  >
                    {actionBusy ? "Closing..." : "Close Tab"}
                  </button>
                  <button
                    type="button"
                    data-no-drag="true"
                    disabled={actionBusy}
                    onClick={handleReturnToWork}
                    className={`${buttonSecondary} py-1 px-2.5 text-[11px] cursor-pointer disabled:opacity-60`}
                  >
                    Back to Work
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    data-no-drag="true"
                    disabled={actionBusy}
                    onClick={handleReturnToWork}
                    className={`${buttonDanger} py-1 px-2.5 text-[11px] flex-1 cursor-pointer disabled:opacity-60`}
                  >
                    {focusState.targetType === "desktop"
                      ? "Minimize & Return"
                      : "Back to Work"}
                  </button>
                  <button
                    type="button"
                    data-no-drag="true"
                    onClick={handleStopFocus}
                    className={`${buttonSecondary} py-1 px-2.5 text-[11px] cursor-pointer`}
                  >
                    End Focus
                  </button>
                </>
              )}
            </div>
            {actionError && (
              <p className="text-[11px] text-[#F85149] truncate">
                {actionError}
              </p>
            )}
          </div>
        )}

        {/* Tier 1 Amber Communication Check Prompt */}
        {isCommWarning && focusState?.activeTask && (
          <div className="rounded-lg border border-[#D29922]/55 bg-[#4A3B1A]/65 px-2.5 py-2 space-y-1.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#D29922]">
                COMMUNICATION CHECK
              </span>
              <span className="text-[11px] text-[#E6EDF3] truncate max-w-[140px]">
                {focusState.targetLabel || currentActivity?.app}
              </span>
            </div>
            <p className="text-xs text-[#E6EDF3] truncate">
              Important for{" "}
              <span className="font-semibold">{focusState.activeTask.title}</span>?
            </p>
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                data-no-drag="true"
                onClick={() => handleSnooze(5)}
                className={`${buttonSecondary} py-1 px-2.5 text-[11px] flex-1 cursor-pointer`}
              >
                Ignore 5m
              </button>
              <button
                type="button"
                data-no-drag="true"
                onClick={() => handleSnooze(0)}
                className={`${buttonSecondary} py-1 px-2.5 text-[11px] flex-1 cursor-pointer`}
              >
                Allow Session
              </button>
            </div>
          </div>
        )}

        {/* Live current window */}
        <div className="rounded-lg border border-[#30363D] bg-[#0D1117] px-2.5 py-2 space-y-1 min-w-0 flex-1 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#58A6FF]">
              NOW ACTIVE
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              {currentActivity?.category && (
                <CategoryPill category={currentActivity.category} />
              )}
              {currentActivity?.source && (
                <ModelBadge source={currentActivity.source} />
              )}
            </div>
          </div>

          {currentActivity ? (
            <div className="space-y-0.5 min-w-0">
              <p className="text-sm font-semibold text-[#E6EDF3] truncate">
                {currentActivity.app}
              </p>
              <p className="text-xs text-[#8B949E] truncate">
                {currentActivity.title}
              </p>
              {currentActivity.rationale && !isSocialDistraction && !isCommWarning && (
                <p className="text-[11px] text-[#6E7681] truncate">
                  Why: {currentActivity.rationale}
                </p>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#8B949E] py-0.5">
              {trackingEnabled
                ? "Waiting for active window or browser tab..."
                : "Desktop tracking paused in Privacy controls."}
            </p>
          )}
        </div>

        {/* Focus / Daily Streak Strip */}
        <div className="rounded-lg border border-[#30363D] bg-[#0D1117] px-3 py-1.5 flex items-center justify-between gap-2 text-xs shrink-0">
          {isFocusing && focusState?.activeTask ? (
            <>
              <span className="text-[#E6EDF3] truncate">
                Goal: {focusState.activeTask.title}
              </span>
              <span
                className={`font-semibold tabular-nums shrink-0 ${
                  isSocialDistraction
                    ? "text-[#F85149]"
                    : isCommWarning
                      ? "text-[#D29922]"
                      : isSnoozed
                        ? "text-[#3FB950]"
                        : "text-[#58A6FF]"
                }`}
              >
                {isSnoozed
                  ? "Snoozed"
                  : `${focusState.driftSeconds}s / ${focusState.thresholdSeconds}s`}
              </span>
            </>
          ) : (
            <>
              <span className="text-[#8B949E] truncate">
                Today: {productiveRatio}% productive ·{" "}
                {formatDuration(totals?.longestFocusStreakSeconds ?? 0)} streak
              </span>
              <span className="text-[11px] font-semibold text-[#3FB950] shrink-0">
                {keyStatus?.aiMode === "local_only" ? "Local" : "Hybrid"}
              </span>
            </>
          )}
        </div>

        {/* Footer with Distractions avoided + Open App shortcut */}
        <footer className="flex items-center justify-between gap-2 pt-0.5 shrink-0">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[#8B949E] truncate">
            <ShieldIcon className="w-3.5 h-3.5 text-[#3FB950] shrink-0" />
            <span className="tabular-nums font-medium text-[#3FB950]">
              {savesToday} avoided today
            </span>
          </span>
          <button
            type="button"
            data-no-drag="true"
            onClick={handleOpenApp}
            className={`${buttonPrimary} py-1 px-3 text-xs shrink-0 cursor-pointer`}
          >
            Open App →
          </button>
        </footer>
      </section>
    </div>
  );
}
