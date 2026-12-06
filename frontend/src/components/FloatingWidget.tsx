import { useEffect, useRef, useState } from "react";
import type {
  ActivityAnalytics,
  CurrentActivity,
  FocusGuardState,
  KeyStatus,
} from "../types/liveOS";
import { formatDuration } from "../utils/formatTime";
import {
  CategoryPill,
  LogoIcon,
  ModelBadge,
} from "./FigmaPrimitives";
import { buttonPrimary } from "./ui";

export default function FloatingWidget() {
  const [expanded, setExpanded] = useState(false);
  const [currentActivity, setCurrentActivity] =
    useState<CurrentActivity | null>(null);
  const [focusState, setFocusState] = useState<FocusGuardState | null>(null);
  const [analytics, setAnalytics] = useState<ActivityAnalytics | null>(null);
  const [keyStatus, setKeyStatus] = useState<KeyStatus | null>(null);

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
      ]).then(([focus, data, status]) => {
        if (!active) return;
        setFocusState(focus);
        setAnalytics(data);
        setKeyStatus(status);
      });
    };

    loadStats();
    const unsubActivity = window.liveOS.onCurrentActivity((data) => {
      setCurrentActivity(data);
    });
    const unsubFocus = window.liveOS.onFocusGuardUpdate((state) => {
      setFocusState(state);
    });
    const unsubStatus = window.liveOS.onKeyStatusUpdate?.((status) => {
      setKeyStatus(status);
    });
    const timer = setInterval(loadStats, 10000);

    return () => {
      active = false;
      unsubActivity();
      unsubFocus();
      unsubStatus?.();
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
    await window.liveOS.openMainApp?.();
  }

  const trackingEnabled = keyStatus?.permissions?.activityTracking !== false;
  const isDrifting = Boolean(focusState?.isDrifting);
  const isFocusing = Boolean(focusState?.activeTask);

  let accentHex = "#3FB950";
  let statusText = "Tracking on";
  if (!trackingEnabled) {
    accentHex = "#6E7681";
    statusText = "Tracking paused";
  } else if (isDrifting) {
    accentHex = "#D29922";
    statusText = "Off-task drift";
  } else if (isFocusing) {
    accentHex = "#58A6FF";
    statusText = "Focusing";
  } else if (currentActivity?.idle) {
    accentHex = "#6E7681";
    statusText = "Idle / Away";
  }

  const totals = analytics?.totals;
  const totalTracked = totals?.totalTrackedSeconds ?? 0;
  const productiveRatio =
    totalTracked > 0 && totals
      ? Math.round((totals.productiveSeconds / totalTracked) * 100)
      : 0;

  if (!expanded) {
    return (
      <div className="w-screen h-screen flex items-center justify-center bg-transparent select-none overflow-hidden">
        <button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={() => handlePointerUp(true)}
          onPointerCancel={() => handlePointerUp(false)}
          title={`LiveOS — ${statusText}${currentActivity?.app ? ` (${currentActivity.app})` : ""}. Click to inspect or drag to move.`}
          aria-label="LiveOS Floating Status Orb"
          style={{ borderColor: accentHex }}
          className="w-14 h-14 rounded-2xl border-2 bg-[#10151C]/95 shadow-[0_6px_20px_rgba(0,0,0,0.6)] flex flex-col items-center justify-center gap-1 cursor-grab active:cursor-grabbing hover:brightness-110 transition-all"
        >
          <LogoIcon className="w-6 h-6 text-[#58A6FF]" />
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
      <section className="w-full h-full rounded-xl border border-[#30363D] bg-[#161B22] text-[#E6EDF3] shadow-2xl p-3.5 flex flex-col justify-between">
        {/* Draggable header */}
        <header
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={() => handlePointerUp(false)}
          onPointerCancel={() => handlePointerUp(false)}
          className="flex items-center justify-between gap-2 pb-2 border-b border-[#30363D] cursor-grab active:cursor-grabbing"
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

        {/* Live current window (view-focused) */}
        <div className="rounded-lg border border-[#30363D] bg-[#0D1117] p-2.5 space-y-1.5 min-w-0">
          <div className="flex items-center justify-between gap-2">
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
              {currentActivity.rationale && (
                <p className="text-[11px] text-[#6E7681] truncate">
                  Why: {currentActivity.rationale}
                </p>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#8B949E] py-1">
              {trackingEnabled
                ? "Waiting for active window or browser tab..."
                : "Desktop tracking paused in Privacy controls."}
            </p>
          )}
        </div>

        {/* Focus / Daily Streak Strip */}
        <div className="rounded-lg border border-[#30363D] bg-[#0D1117] px-3 py-2 flex items-center justify-between gap-2 text-xs">
          {isFocusing && focusState?.activeTask ? (
            <>
              <span className="text-[#E6EDF3] truncate">
                Goal: {focusState.activeTask.title}
              </span>
              <span
                className={`font-semibold tabular-nums shrink-0 ${
                  isDrifting ? "text-[#D29922]" : "text-[#58A6FF]"
                }`}
              >
                {focusState.driftSeconds}s / {focusState.thresholdSeconds}s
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

        {/* Footer with Open App shortcut */}
        <footer className="flex items-center justify-between gap-2 pt-0.5">
          <span className="text-[11px] text-[#6E7681] truncate">
            Always on top · View only
          </span>
          <button
            type="button"
            data-no-drag="true"
            onClick={handleOpenApp}
            className={`${buttonPrimary} py-1 px-3 text-xs shrink-0`}
          >
            Open App →
          </button>
        </footer>
      </section>
    </div>
  );
}
