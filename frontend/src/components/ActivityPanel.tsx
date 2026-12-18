import { useEffect, useRef, useState } from "react";
import type {
  ActivityAnalytics,
  CurrentActivity,
  FocusGuardState,
  FocusSaveStats,
  PersistedPlan,
  Session,
  TaskProposal,
  WorkBlock,
} from "../types/liveOS";
import type { Task } from "../types/planning";
import { CATEGORY_THEME, getCategoryTheme } from "../utils/categoryTheme";
import { formatDuration } from "../utils/formatTime";
import {
  CategoryPill,
  FocusTimerIcon,
  ModelBadge,
  PlannerRouteIcon,
  ProgressBar,
  ShieldIcon,
  SparkleIcon,
} from "./FigmaPrimitives";
import FocusRulesCard from "./FocusRulesCard";
import type { Section } from "./Sidebar";
import {
  buttonDanger,
  buttonPrimary,
  buttonSecondary,
  cardClass,
  eyebrowClass,
  infoCardClass,
  labelClass,
  pageSubtitleClass,
  pageTitleClass,
  selectClass,
  subCardClass,
} from "./ui";

type UsageSummary = {
  app: string;
  totalTime: number;
};

type Props = {
  onNavigate?: (section: Section) => void;
  trackingEnabled?: boolean;
};

async function fetchActivityBundle() {
  const [
    blocks,
    analytics,
    proposals,
    focusState,
    focusStats,
    tasks,
    trackedByTask,
    activePlan,
  ] = await Promise.all([
    window.liveOS.getWorkBlocks(),
    window.liveOS.getActivityAnalytics(1),
    window.liveOS.getProposals("pending"),
    window.liveOS.getFocusState(),
    typeof window.liveOS.getFocusStats === "function"
      ? window.liveOS.getFocusStats()
      : Promise.resolve({ savesToday: 0, savesTotal: 0 }),
    window.liveOS.getTasks(),
    window.liveOS.getTaskTrackedSeconds(),
    typeof window.liveOS.getActivePlan === "function"
      ? window.liveOS.getActivePlan()
      : Promise.resolve(null),
  ]);

  // Keep Usage Summary scoped to today's sessions so totals match KPIs & timeline
  const grouped: Record<string, number> = {};
  (analytics?.timeline || []).forEach((session) => {
    grouped[session.app] = (grouped[session.app] ?? 0) + session.duration;
  });

  const summary = Object.entries(grouped)
    .map(([app, totalTime]) => ({ app, totalTime }))
    .sort((a, b) => b.totalTime - a.totalTime);

  return {
    summary,
    blocks,
    analytics,
    proposals,
    focusState,
    focusStats,
    tasks,
    trackedByTask,
    activePlan,
  };
}

function computeTimelineItems(timeline: Session[]) {
  const maxDuration = Math.max(
    1,
    ...timeline.map((s) => Math.max(1, s.duration || 0))
  );

  let lastShownIdx = -10;
  let lastShownLabel = "";

  return timeline.map((s, idx) => {
    const duration = Math.max(1, s.duration || 0);
    const widthPx = Math.max(
      88,
      Math.min(220, Math.round(88 + (duration / maxDuration) * 132))
    );

    let timeLabel = "";
    if (s.startTime) {
      const formatted = new Date(s.startTime).toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      });
      if (idx === 0) {
        timeLabel = formatted;
        lastShownIdx = idx;
        lastShownLabel = formatted;
      } else if (
        formatted !== lastShownLabel &&
        (timeline.length <= 16 || idx - lastShownIdx >= 2)
      ) {
        timeLabel = formatted;
        lastShownIdx = idx;
        lastShownLabel = formatted;
      }
    }

    return { session: s, widthPx, timeLabel };
  });
}

export default function ActivityPanel({
  onNavigate,
  trackingEnabled = true,
}: Props) {
  const [currentActivity, setCurrentActivity] =
    useState<CurrentActivity | null>(null);
  const [usage, setUsage] = useState<UsageSummary[]>([]);
  const [workBlocks, setWorkBlocks] = useState<WorkBlock[]>([]);
  const [analytics, setAnalytics] = useState<ActivityAnalytics | null>(null);
  const [proposals, setProposals] = useState<TaskProposal[]>([]);
  const [focusState, setFocusState] = useState<FocusGuardState | null>(null);
  const [focusStats, setFocusStats] = useState<FocusSaveStats>({
    savesToday: 0,
    savesTotal: 0,
  });
  const [tasks, setTasks] = useState<Task[]>([]);
  const [trackedByTask, setTrackedByTask] = useState<Record<number, number>>(
    {}
  );
  const [activePlan, setActivePlan] = useState<PersistedPlan | null>(null);
  const [selectedSession, setSelectedSession] = useState<Session | null>(null);
  const [editingLabel, setEditingLabel] = useState(false);
  const [correctedCategory, setCorrectedCategory] = useState("development");
  const [correctionNotice, setCorrectionNotice] = useState<string | null>(null);
  const [rebuilding, setRebuilding] = useState(false);

  const [focusModalOpen, setFocusModalOpen] = useState(false);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);
  const [focusTaskId, setFocusTaskId] = useState<number | "">("");
  const [focusThreshold, setFocusThreshold] = useState<number>(90);
  const focusDialogRef = useRef<HTMLDialogElement | null>(null);
  const rulesDialogRef = useRef<HTMLDialogElement | null>(null);
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const scrolledInitialRef = useRef(false);
  const dragPanRef = useRef({
    active: false,
    moved: false,
    startX: 0,
    startScrollLeft: 0,
  });

  async function loadDashboardData() {
    const data = await fetchActivityBundle();
    setUsage(data.summary);
    setWorkBlocks(data.blocks);
    setAnalytics(data.analytics);
    setProposals(data.proposals);
    setFocusState(data.focusState);
    setFocusStats(data.focusStats);
    setTasks(data.tasks);
    setTrackedByTask(data.trackedByTask);
    setActivePlan(data.activePlan);
    if (data.tasks.length > 0 && focusTaskId === "") {
      setFocusTaskId(data.tasks[0].id);
    }
  }

  useEffect(() => {
    let active = true;
    const sync = () => {
      fetchActivityBundle().then((data) => {
        if (!active) return;
        setUsage(data.summary);
        setWorkBlocks(data.blocks);
        setAnalytics(data.analytics);
        setProposals(data.proposals);
        setFocusState(data.focusState);
        setFocusStats(data.focusStats);
        setTasks(data.tasks);
        setTrackedByTask(data.trackedByTask);
        setActivePlan(data.activePlan);
        setFocusTaskId((prev) =>
          prev === "" && data.tasks.length > 0 ? data.tasks[0].id : prev
        );
      });
    };

    sync();
    const unsubActivity = window.liveOS.onCurrentActivity((data) =>
      setCurrentActivity(data)
    );
    const unsubFocus = window.liveOS.onFocusGuardUpdate((state) => {
      setFocusState(state);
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
    const unsubPlan = window.liveOS.onActivePlanUpdate?.((plan) => {
      if (active) setActivePlan(plan);
    });
    const interval = setInterval(sync, 15000);
    return () => {
      active = false;
      unsubActivity();
      unsubFocus();
      unsubPlan?.();
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const dialog = focusDialogRef.current;
    if (!dialog) return;
    if (focusModalOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.returnValue = "";
      dialog.close();
    }
  }, [focusModalOpen]);

  useEffect(() => {
    const dialog = rulesDialogRef.current;
    if (!dialog) return;
    if (rulesModalOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.returnValue = "";
      dialog.close();
    }
  }, [rulesModalOpen]);

  async function handleRebuildBlocks() {
    setRebuilding(true);
    try {
      await window.liveOS.rebuildWorkBlocks();
      await loadDashboardData();
    } finally {
      setRebuilding(false);
    }
  }

  async function handleSaveCorrection(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSession?.id) return;
    const updated = await window.liveOS.correctSessionCategory(
      selectedSession.id,
      correctedCategory
    );
    if (updated) {
      setSelectedSession(updated);
      setEditingLabel(false);
      setCorrectionNotice(
        `Saved — future matches for this activity will use "${updated.category}" from cache.`
      );
      await loadDashboardData();
    }
  }

  async function handleResolveProposal(
    id: number,
    decision: "accepted" | "rejected"
  ) {
    await window.liveOS.resolveProposal(id, decision);
    await loadDashboardData();
  }

  async function handleStartFocusSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (focusTaskId === "") return;
    const next = await window.liveOS.startFocus(
      Number(focusTaskId),
      focusThreshold
    );
    setFocusState(next);
    setFocusModalOpen(false);
  }

  const totals = analytics?.totals;
  const totalTracked = Math.max(1, totals?.totalTrackedSeconds ?? 0);
  const timeline = analytics?.timeline || [];
  const timelineItems = computeTimelineItems(timeline);

  useEffect(() => {
    const el = timelineScrollRef.current;
    if (!el || timeline.length === 0 || scrolledInitialRef.current) return;
    el.scrollLeft = el.scrollWidth;
    scrolledInitialRef.current = true;
  }, [timeline.length]);

  function handleTimelineWheel(e: React.WheelEvent<HTMLDivElement>) {
    const el = timelineScrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      const atStart = el.scrollLeft <= 0 && e.deltaY < 0;
      const atEnd =
        el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 && e.deltaY > 0;
      if (!atStart && !atEnd) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    }
  }

  function handleTimelinePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    const el = timelineScrollRef.current;
    if (!el) return;
    dragPanRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
    };
  }

  function handleTimelinePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const drag = dragPanRef.current;
    const el = timelineScrollRef.current;
    if (!drag.active || !el) return;
    const deltaX = e.clientX - drag.startX;
    if (Math.abs(deltaX) > 5) {
      drag.moved = true;
      el.scrollLeft = drag.startScrollLeft - deltaX;
    }
  }

  function handleTimelinePointerUp() {
    dragPanRef.current.active = false;
  }

  function handleTimelineClickCapture(e: React.MouseEvent<HTMLDivElement>) {
    if (dragPanRef.current.moved) {
      e.preventDefault();
      e.stopPropagation();
      dragPanRef.current.moved = false;
    }
  }

  function scrollTimelineBy(offset: number) {
    const el = timelineScrollRef.current;
    if (!el) return;
    el.scrollBy({ left: offset, behavior: "smooth" });
  }

  const productiveRatio =
    totals && totals.totalTrackedSeconds > 0
      ? Math.round((totals.productiveSeconds / totals.totalTrackedSeconds) * 100)
      : 0;
  const streakRatio =
    totals && totals.totalTrackedSeconds > 0
      ? Math.min(
          100,
          Math.round(
            (totals.longestFocusStreakSeconds / totals.totalTrackedSeconds) *
              100
          )
        )
      : 0;
  const commRatio =
    totals && totals.totalTrackedSeconds > 0
      ? Math.min(
          100,
          Math.round(
            (totals.communicationSeconds / totals.totalTrackedSeconds) * 100
          )
        )
      : 0;
  const distractionRatio =
    totals && totals.totalTrackedSeconds > 0
      ? Math.min(
          100,
          Math.round(
            (totals.distractionSeconds / totals.totalTrackedSeconds) * 100
          )
        )
      : 0;

  const savesToday = focusState?.savesToday ?? focusStats.savesToday;
  const savesTotal = focusState?.savesTotal ?? focusStats.savesTotal;
  const distractionAttempts = savesToday + (totals?.interruptionCount ?? 0);
  const saveRatio =
    distractionAttempts > 0
      ? Math.round((savesToday / distractionAttempts) * 100)
      : savesToday > 0
        ? 100
        : 0;

  const maxUsageSeconds = Math.max(1, usage[0]?.totalTime ?? 1);

  return (
    <div className="space-y-4">
      {/* Header matching Figma Dashboard (2:10) */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className={eyebrowClass}>TODAY / ACTIVITY OVERVIEW</p>
          <h2 className={`${pageTitleClass} mt-0.5`}>Dashboard</h2>
          <p className={pageSubtitleClass}>
            Local-first capture with rules, signature cache, Chrome Gemini Nano,
            and redacted Gemini reasoning.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${
              !trackingEnabled || currentActivity?.idle
                ? "border-[#30363D] bg-[#161B22] text-[#8B949E]"
                : "border-[#3FB950]/35 bg-[#1C4529]/55 text-[#3FB950]"
            }`}
          >
            <span className="text-[10px]">●</span>
            <span>
              {!trackingEnabled
                ? "Tracking paused"
                : currentActivity?.idle
                  ? "Idle / Away"
                  : "Tracking on"}
            </span>
          </span>

          {focusState?.activeTask ? (
            <button
              type="button"
              onClick={async () => {
                const next = await window.liveOS.stopFocus();
                setFocusState(next);
              }}
              className={buttonSecondary}
            >
              <FocusTimerIcon className="w-4 h-4 text-[#58A6FF]" />
              <span>End focus</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (tasks.length > 0 && focusTaskId === "") {
                  setFocusTaskId(tasks[0].id);
                }
                setFocusModalOpen(true);
              }}
              className={buttonPrimary}
            >
              <FocusTimerIcon className="w-4 h-4" />
              <span>Focus mode</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setRulesModalOpen(true)}
            className={buttonSecondary}
          >
            <ShieldIcon className="w-4 h-4 text-[#3FB950]" />
            <span>Focus lists</span>
          </button>

          <button
            type="button"
            onClick={handleRebuildBlocks}
            disabled={rebuilding}
            className={buttonSecondary}
          >
            {rebuilding ? "Analyzing..." : "Group & Analyze"}
          </button>
        </div>
      </header>

      {/* Compact Live Window Bar */}
      <section className={`${cardClass} px-4 py-2.5 flex flex-wrap items-center justify-between gap-3`}>
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#58A6FF] shrink-0">
            LIVE
          </span>
          {currentActivity ? (
            <div className="flex flex-wrap items-baseline gap-x-2 min-w-0">
              <span className="text-sm font-semibold text-[#E6EDF3] truncate">
                {currentActivity.app}
              </span>
              <span className="text-xs text-[#8B949E] truncate">
                — {currentActivity.title}
              </span>
            </div>
          ) : (
            <span className="text-xs text-[#8B949E]">
              Waiting for active window or Chrome tab activity...
            </span>
          )}
        </div>

        {currentActivity && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {currentActivity.rationale && (
              <span className="text-xs text-[#6E7681] hidden xl:inline">
                Why: {currentActivity.rationale}
              </span>
            )}
            {currentActivity.category && (
              <CategoryPill category={currentActivity.category} />
            )}
            {currentActivity.source && (
              <ModelBadge source={currentActivity.source} />
            )}
          </div>
        )}
      </section>

      {/* Compact Active Guided Step Card */}
      {(() => {
        const planBlocks = activePlan?.blocks ?? [];
        const currentPlanBlock =
          planBlocks.find((b) => b.status === "in_progress") ||
          planBlocks.find((b) => b.status === "pending") ||
          null;
        const doneBlocks = planBlocks.filter((b) => b.status === "completed").length;

        if (!activePlan || !currentPlanBlock) return null;

        const targetTaskId = currentPlanBlock.taskId ?? activePlan.taskId ?? null;
        const isFocusingBlock =
          focusState?.activePlanBlock?.id === currentPlanBlock.id;

        return (
          <section
            aria-label="Active guided step"
            className={`${infoCardClass} px-4 py-3 flex flex-wrap items-center justify-between gap-3`}
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <PlannerRouteIcon className="w-4 h-4 text-[#58A6FF] shrink-0" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#58A6FF]">
                    GUIDED NEXT STEP
                  </span>
                  <span className="text-xs font-mono text-[#8B949E]">
                    {currentPlanBlock.startTime} – {currentPlanBlock.endTime}
                  </span>
                  <span className="text-[11px] text-[#8B949E]">
                    ({doneBlocks}/{planBlocks.length} done)
                  </span>
                </div>
                <p className="text-sm font-semibold text-[#E6EDF3] truncate">
                  {currentPlanBlock.title}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {targetTaskId && (
                <button
                  type="button"
                  onClick={async () => {
                    if (isFocusingBlock) {
                      const next = await window.liveOS.stopFocus();
                      setFocusState(next);
                    } else {
                      const next = await window.liveOS.startFocus(
                        targetTaskId,
                        90,
                        {
                          planBlockId: currentPlanBlock.id,
                          stepId: currentPlanBlock.stepId,
                          stepTitle: currentPlanBlock.title,
                        }
                      );
                      setFocusState(next);
                    }
                    await loadDashboardData();
                  }}
                  className={isFocusingBlock ? buttonSecondary : buttonPrimary}
                >
                  <FocusTimerIcon className="w-3.5 h-3.5" />
                  <span>{isFocusingBlock ? "Pause Focus" : "Start Guided Focus"}</span>
                </button>
              )}
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate("planner")}
                  className={buttonSecondary}
                >
                  Open Coach
                </button>
              )}
            </div>
          </section>
        );
      })()}

      {/* 5 Compact Category StatTiles matching Figma Dashboard */}
      <section
        aria-label="Daily productivity metrics"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5"
      >
        <div className={`${cardClass} px-4 py-3.5 space-y-2`}>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-xs font-medium text-[#8B949E]">
              <span className="w-2 h-2 rounded-full bg-[#3FB950]" />
              <span>Productive Today</span>
            </span>
            <span className="text-[11px] font-medium text-[#3FB950]">
              {productiveRatio}%
            </span>
          </div>
          <p className="text-2xl font-bold tabular-nums text-[#E6EDF3]">
            {formatDuration(totals?.productiveSeconds ?? 0)}
          </p>
          <ProgressBar
            color="#3FB950"
            max={100}
            value={productiveRatio}
            label="Productive share of tracked time"
          />
        </div>

        <div className={`${cardClass} px-4 py-3.5 space-y-2`}>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-xs font-medium text-[#8B949E]">
              <span className="w-2 h-2 rounded-full bg-[#58A6FF]" />
              <span>Longest Focus Streak</span>
            </span>
            <span className="text-[11px] text-[#8B949E]">Deep work</span>
          </div>
          <p className="text-2xl font-bold tabular-nums text-[#E6EDF3]">
            {formatDuration(totals?.longestFocusStreakSeconds ?? 0)}
          </p>
          <ProgressBar
            color="#58A6FF"
            max={100}
            value={streakRatio}
            label="Longest focus streak share"
          />
        </div>

        <div className={`${cardClass} px-4 py-3.5 space-y-2`}>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-xs font-medium text-[#8B949E]">
              <span className="w-2 h-2 rounded-full bg-[#D29922]" />
              <span>Context Switches</span>
            </span>
            <span className="text-[11px] text-[#8B949E]">
              {formatDuration(totals?.communicationSeconds ?? 0)} comm
            </span>
          </div>
          <p className="text-2xl font-bold tabular-nums text-[#E6EDF3]">
            {totals?.contextSwitches ?? 0}
          </p>
          <ProgressBar
            color="#D29922"
            max={100}
            value={commRatio}
            label="Communication and switch proportion"
          />
        </div>

        <div className={`${cardClass} px-4 py-3.5 space-y-2`}>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-xs font-medium text-[#8B949E]">
              <span className="w-2 h-2 rounded-full bg-[#F85149]" />
              <span>Off-task / Distractions</span>
            </span>
            <span className="text-[11px] text-[#F85149]">
              {totals?.interruptionCount ?? 0} brief
            </span>
          </div>
          <p className="text-2xl font-bold tabular-nums text-[#E6EDF3]">
            {formatDuration(totals?.distractionSeconds ?? 0)}
          </p>
          <ProgressBar
            color="#F85149"
            max={100}
            value={distractionRatio}
            label="Off-task share"
          />
        </div>

        <div className={`${cardClass} px-4 py-3.5 space-y-2`}>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-xs font-medium text-[#8B949E]">
              <span className="w-2 h-2 rounded-full bg-[#3FB950]" />
              <span>Distractions Avoided</span>
            </span>
            <span className="text-[11px] text-[#3FB950] tabular-nums">
              {savesTotal} total
            </span>
          </div>
          <p className="text-2xl font-bold tabular-nums text-[#E6EDF3]">
            {savesToday}
          </p>
          <ProgressBar
            color="#3FB950"
            max={100}
            value={saveRatio}
            label="Distractions avoided rate"
          />
        </div>
      </section>

      {/* Activity Timeline matching Figma pill strip (scrollable without visible scrollbar) */}
      <section className={`${cardClass} p-5 space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-[#E6EDF3]">
            Activity timeline
          </h3>

          <div className="flex flex-wrap items-center gap-3 text-xs text-[#8B949E]">
            {Object.entries(CATEGORY_THEME).map(([key, theme]) => (
              <span key={key} className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block w-2 h-2 rounded-full"
                  style={{ backgroundColor: theme.dot }}
                />
                <span>{theme.label}</span>
              </span>
            ))}
          </div>
        </div>

        {timeline.length === 0 ? (
          <div
            className={`${subCardClass} px-4 py-5 text-center text-sm text-[#8B949E]`}
          >
            No sessions logged today yet. Switch between apps or Chrome tabs to
            populate your chronological activity timeline.
          </div>
        ) : (
          <>
            <div
              ref={timelineScrollRef}
              onWheel={handleTimelineWheel}
              onPointerDown={handleTimelinePointerDown}
              onPointerMove={handleTimelinePointerMove}
              onPointerUp={handleTimelinePointerUp}
              onPointerLeave={handleTimelinePointerUp}
              onClickCapture={handleTimelineClickCapture}
              className="timeline-scroll flex w-full gap-1.5 py-1.5 px-1 cursor-grab active:cursor-grabbing select-none"
              role="group"
              aria-label="Today's chronological activity blocks"
            >
              {timelineItems.map(({ session: s, widthPx, timeLabel }, idx) => {
                const theme = getCategoryTheme(s.category);
                const isSelected =
                  selectedSession?.id === s.id &&
                  selectedSession?.startTime === s.startTime;

                return (
                  <div
                    key={`${s.id ?? idx}-${s.startTime}`}
                    style={{ flex: "1 0 auto", minWidth: `${widthPx}px` }}
                    className="flex flex-col gap-1.5"
                  >
                    <span className="h-4 text-[11px] font-medium text-[#6E7681] leading-none whitespace-nowrap">
                      {timeLabel}
                    </span>
                    <button
                      type="button"
                      style={{
                        backgroundColor: theme.blockBg,
                        color: theme.blockText,
                        borderColor: isSelected ? "#58A6FF" : theme.blockBorder,
                      }}
                      onClick={() => {
                        setSelectedSession(s);
                        setCorrectedCategory(s.category || "other");
                        setEditingLabel(false);
                        setCorrectionNotice(null);
                      }}
                      title={`${s.app} (${s.category || "other"}) — ${formatDuration(s.duration)}`}
                      aria-label={`${s.app}, ${s.category || "other"}, ${formatDuration(s.duration)}`}
                      className={`h-9 w-full rounded-md border px-2.5 text-xs font-medium truncate transition-all hover:brightness-125 ${
                        isSelected
                          ? "ring-2 ring-[#58A6FF] ring-offset-1 ring-offset-[#161B22]"
                          : ""
                      }`}
                    >
                      {s.app}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E7681]">
              <span>
                Select an activity block to see why it was classified. Scroll or
                drag timeline to pan.
              </span>
              <div className="flex items-center gap-2.5 shrink-0">
                <span>
                  {timeline.length} block{timeline.length === 1 ? "" : "s"} ·{" "}
                  {formatDuration(totals?.totalTrackedSeconds ?? 0)} tracked
                </span>
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => scrollTimelineBy(-320)}
                    aria-label="Scroll timeline earlier"
                    className="w-6 h-6 rounded border border-[#30363D] bg-[#0D1117] text-[#8B949E] hover:text-[#E6EDF3] hover:border-[#444C56] flex items-center justify-center transition-colors"
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollTimelineBy(320)}
                    aria-label="Scroll timeline later"
                    className="w-6 h-6 rounded border border-[#30363D] bg-[#0D1117] text-[#8B949E] hover:text-[#E6EDF3] hover:border-[#444C56] flex items-center justify-center transition-colors"
                  >
                    ›
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Main Two-Column Section matching Figma Dashboard (2:10) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Column: Session Explanation + Grouped Work Blocks */}
        <div className="lg:col-span-7 space-y-4 min-w-0">
          <section className={`${cardClass} p-5 space-y-3.5`}>
            <div className="flex items-center justify-between gap-2">
              <span className={eyebrowClass}>SESSION EXPLANATION</span>
              {selectedSession && (
                <ModelBadge source={selectedSession.classificationSource} />
              )}
            </div>

            {selectedSession ? (
              <div className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                    <h4 className="text-base font-semibold text-[#E6EDF3] truncate">
                      {selectedSession.app}
                    </h4>
                    <CategoryPill category={selectedSession.category} />
                  </div>
                  <span className="text-xs font-medium text-[#8B949E] shrink-0">
                    {selectedSession.startTime
                      ? new Date(selectedSession.startTime).toLocaleTimeString()
                      : ""}{" "}
                    · {formatDuration(selectedSession.duration)}
                  </span>
                </div>

                <p className="text-sm text-[#8B949E] break-words">
                  {selectedSession.title}
                </p>

                <div className="border-t border-[#30363D] pt-3 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#6E7681]">
                      LINKED TASK
                    </p>
                    <p className="text-sm font-medium text-[#E6EDF3]">
                      {selectedSession.task_title ? (
                        <span className="text-[#3FB950]">
                          {selectedSession.task_title}
                        </span>
                      ) : (
                        <span className="text-[#8B949E]">Unassigned</span>
                      )}
                    </p>
                  </div>

                  <div className="space-y-1">
                    <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#6E7681]">
                      WHY LIVEOS PICKED THIS
                    </p>
                    <p className="text-sm text-[#E6EDF3] break-words">
                      {selectedSession.rationale ||
                        "Classified locally using deterministic rules"}
                    </p>
                  </div>
                </div>

                {correctionNotice && (
                  <p
                    role="status"
                    className="rounded-lg border border-[#3FB950]/35 bg-[#1C4529]/50 px-3 py-2 text-xs text-[#3FB950]"
                  >
                    {correctionNotice}
                  </p>
                )}

                <div className="border-t border-[#30363D] pt-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-[#8B949E]">
                    Source: {selectedSession.classificationSource || "rule"}
                  </span>
                  {selectedSession.id && (
                    <button
                      type="button"
                      onClick={() => {
                        setCorrectedCategory(selectedSession.category || "other");
                        setEditingLabel((prev) => !prev);
                        setCorrectionNotice(null);
                      }}
                      className={buttonSecondary}
                    >
                      {editingLabel ? "Cancel" : "Wrong? Change category"}
                    </button>
                  )}
                </div>

                {editingLabel && (
                  <form
                    onSubmit={handleSaveCorrection}
                    className={`${subCardClass} p-3 flex flex-wrap items-center gap-2.5`}
                  >
                    <label
                      htmlFor="correct-category-select"
                      className="text-xs font-medium text-[#8B949E]"
                    >
                      Correct category:
                    </label>
                    <select
                      id="correct-category-select"
                      value={correctedCategory}
                      onChange={(e) => setCorrectedCategory(e.target.value)}
                      className="rounded-lg border border-[#30363D] bg-[#161B22] px-2.5 py-1.5 text-xs text-[#E6EDF3]"
                    >
                      {Object.keys(CATEGORY_THEME).map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                    <button type="submit" className={buttonPrimary}>
                      Save Label
                    </button>
                  </form>
                )}
              </div>
            ) : (
              <p className="text-sm text-[#8B949E]">
                {timeline.length > 0
                  ? "Select any block on the Activity timeline above to inspect the exact reason LiveOS categorized it, see the linked goal, or teach a local correction."
                  : "Once sessions appear in your timeline, click any block to inspect its classification source and rationale."}
              </p>
            )}
          </section>

          <section className={`${cardClass} p-5 space-y-3.5`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-[#E6EDF3]">
                Grouped Work Blocks
              </h3>
              <span className="text-xs text-[#8B949E]">
                {workBlocks.length} block{workBlocks.length === 1 ? "" : "s"}
              </span>
            </div>

            {workBlocks.length === 0 ? (
              <p className="text-sm text-[#8B949E]">
                No work blocks grouped yet. Work for at least 1 minute across
                apps or click Group & Analyze.
              </p>
            ) : (
              <div className="space-y-2.5">
                {workBlocks.map((block) => (
                  <div
                    key={block.id}
                    className={`${subCardClass} p-3.5 space-y-2`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap min-w-0">
                        <CategoryPill category={block.dominantCategory} />
                        <span className="text-sm font-medium text-[#E6EDF3] break-words">
                          {block.apps.join(", ")}
                        </span>
                        {block.taskTitle && (
                          <span className="inline-flex items-center rounded-md border border-[#3FB950]/35 bg-[#1C4529]/60 px-2 py-0.5 text-xs text-[#3FB950]">
                            Task: {block.taskTitle}
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-[#8B949E] shrink-0">
                        {formatDuration(block.totalDuration)}
                        {block.interruptionCount > 0
                          ? ` · ${block.interruptionCount} interruption${block.interruptionCount === 1 ? "" : "s"}`
                          : ""}
                      </span>
                    </div>
                    {block.summary && (
                      <p className="text-xs text-[#8B949E] break-words">
                        {block.summary}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Focus Summary + Pending Proposals + Usage Summary */}
        <div className="lg:col-span-5 space-y-4 min-w-0">
          <section className={`${cardClass} p-5 space-y-1.5`}>
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#BC8CFF]">
              ↗ YOUR FOCUS PATTERN
            </p>
            <h3 className="text-base font-semibold text-[#E6EDF3]">
              {totals && totals.totalTrackedSeconds > 0
                ? `${productiveRatio}% of today in focused categories`
                : "Ready to capture your work rhythm"}
            </h3>
            <p className="text-xs text-[#8B949E] leading-relaxed">
              {totals && totals.totalTrackedSeconds > 0
                ? `Longest unbroken focus streak so far is ${formatDuration(totals.longestFocusStreakSeconds)} across ${formatDuration(totalTracked)} total tracked time.`
                : "Work across your editor, notes, and browser — LiveOS computes streaks and interruptions strictly on your device."}
            </p>
          </section>

          {proposals.length > 0 && (
            <section className={`${cardClass} p-5 space-y-3 border-[#294569]`}>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#BC8CFF]">
                  <SparkleIcon className="w-3.5 h-3.5" />
                  <span>LiveOS noticed something</span>
                </span>
                <span className="rounded bg-[#21262D] px-2 py-0.5 text-[10px] font-bold text-[#8B949E]">
                  Showing {Math.min(2, proposals.length)} of {proposals.length}
                </span>
              </div>

              {proposals.slice(0, 2).map((p) => (
                <div key={p.id} className={`${subCardClass} p-3.5 space-y-2.5`}>
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-[#E6EDF3] break-words">
                      Link {p.blockApps.join(", ") || "session"} →{" "}
                      <span className="text-[#58A6FF]">{p.taskTitle}</span>
                    </p>
                    <p className="text-xs text-[#8B949E] break-words">
                      {p.evidence}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded bg-[#111E2E] border border-[#294569] px-2 py-0.5 text-[11px] font-medium text-[#58A6FF]">
                      {Math.round(p.confidence * 100)}% confidence
                    </span>
                    <ModelBadge source={p.model} />
                  </div>

                  <div className="flex flex-wrap gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => handleResolveProposal(p.id, "accepted")}
                      className={buttonPrimary}
                    >
                      Yes, link
                    </button>
                    <button
                      type="button"
                      onClick={() => handleResolveProposal(p.id, "rejected")}
                      className={buttonDanger}
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))}

              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate("gemini")}
                  className="text-xs font-medium text-[#58A6FF] hover:underline"
                >
                  Open full queue in Gemini & Privacy →
                </button>
              )}
            </section>
          )}

          <section className={`${cardClass} p-5 space-y-3.5`}>
            <h3 className="text-base font-semibold text-[#E6EDF3]">
              Usage Summary
            </h3>
            {usage.length === 0 ? (
              <p className="text-sm text-[#8B949E]">
                No sessions recorded yet.
              </p>
            ) : (
              <div className="space-y-3">
                {usage.map((item) => {
                  const pct = Math.min(
                    100,
                    Math.round((item.totalTime / maxUsageSeconds) * 100)
                  );
                  return (
                    <div key={item.app} className="space-y-1.5">
                      <div className="flex justify-between gap-4 text-sm">
                        <span className="truncate font-medium text-[#E6EDF3]">
                          {item.app}
                        </span>
                        <span className="text-xs font-medium tabular-nums text-[#8B949E] shrink-0">
                          {formatDuration(item.totalTime)}
                        </span>
                      </div>
                      <ProgressBar
                        color="#58A6FF"
                        max={100}
                        value={pct}
                        label={`${item.app} share`}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Bottom 2-column Goals Quick Row matching Figma Dashboard (2:10) */}
      {tasks.length > 0 && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {tasks.slice(0, 4).map((task) => {
            const secs = trackedByTask[task.id] || 0;
            const estSecs = task.estimatedHours ? task.estimatedHours * 3600 : 0;
            const pct =
              estSecs > 0
                ? Math.min(100, Math.round((secs / estSecs) * 100))
                : 0;
            return (
              <button
                key={task.id}
                type="button"
                onClick={() => onNavigate?.("goals")}
                className={`${cardClass} p-4 text-left hover:border-[#444C56] transition-colors space-y-2`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[#E6EDF3] truncate">
                    {task.title}
                  </span>
                  <span className="rounded-full border border-[#58A6FF]/35 bg-[#111E2E] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[#58A6FF] shrink-0">
                    {task.priority || "ACTIVE"}
                  </span>
                </div>
                <p className="text-xs text-[#8B949E] truncate">
                  {formatDuration(secs)} tracked
                  {task.deadline ? ` · Due ${task.deadline}` : ""}
                  {task.context ? ` · ${task.context}` : ""}
                </p>
                {estSecs > 0 && (
                  <ProgressBar
                    color="#58A6FF"
                    max={100}
                    value={pct}
                    label={`${task.title} tracked effort`}
                  />
                )}
              </button>
            );
          })}
        </section>
      )}

      {/* Native Focus Mode Launcher Dialog */}
      <dialog
        ref={focusDialogRef}
        closedby="any"
        aria-labelledby="focus-dialog-title"
        onClose={() => setFocusModalOpen(false)}
        className="liveos-dialog w-[min(460px,calc(100vw-2rem))] p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className={eyebrowClass}>FOCUS GUARD</p>
            <h1
              id="focus-dialog-title"
              className="text-lg font-bold text-[#E6EDF3] mt-1"
            >
              Start Focus Session
            </h1>
            <p className="text-xs text-[#8B949E] mt-1">
              LiveOS watches your active window and alerts you if you drift off
              the chosen goal.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setFocusModalOpen(false)}
            aria-label="Close focus dialog"
            className="rounded-lg border border-[#30363D] px-2 py-1 text-xs text-[#8B949E] hover:text-[#E6EDF3]"
          >
            ×
          </button>
        </div>

        {tasks.length === 0 ? (
          <div className="mt-5 space-y-4">
            <div className={`${infoCardClass} p-4 text-xs text-[#E6EDF3]`}>
              Create a goal first so Focus Guard knows what you want to stay
              anchored on.
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFocusModalOpen(false)}
                className={buttonSecondary}
              >
                Close
              </button>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => {
                    setFocusModalOpen(false);
                    onNavigate("goals");
                  }}
                  className={buttonPrimary}
                >
                  Create a Goal
                </button>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleStartFocusSubmit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="focus-goal-select" className={labelClass}>
                Anchor Goal
              </label>
              <select
                id="focus-goal-select"
                value={focusTaskId}
                onChange={(e) => setFocusTaskId(Number(e.target.value))}
                className={selectClass}
              >
                {tasks.map((task) => (
                  <option key={task.id} value={task.id}>
                    {task.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="focus-threshold-select" className={labelClass}>
                Drift warning threshold
              </label>
              <select
                id="focus-threshold-select"
                value={focusThreshold}
                onChange={(e) => setFocusThreshold(Number(e.target.value))}
                className={selectClass}
              >
                <option value={30}>30 seconds (strict)</option>
                <option value={60}>60 seconds</option>
                <option value={90}>90 seconds (recommended)</option>
                <option value={180}>3 minutes (relaxed)</option>
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFocusModalOpen(false)}
                className={buttonSecondary}
              >
                Cancel
              </button>
              <button type="submit" className={buttonPrimary}>
                Start Focus
              </button>
            </div>
          </form>
        )}
      </dialog>
      {/* Focus Guard Custom Lists Dialog */}
      <dialog
        ref={rulesDialogRef}
        closedby="any"
        aria-labelledby="focus-rules-dialog-title"
        onClose={() => setRulesModalOpen(false)}
        className="liveos-dialog w-[min(720px,calc(100vw-2rem))] p-6"
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <p className={eyebrowClass}>FOCUS GUARD RULES</p>
            <h1
              id="focus-rules-dialog-title"
              className="text-lg font-bold text-[#E6EDF3] mt-1"
            >
              Always Allow & Strict Distractions
            </h1>
          </div>
          <button
            type="button"
            onClick={() => setRulesModalOpen(false)}
            aria-label="Close focus rules dialog"
            className="rounded-lg border border-[#30363D] px-2 py-1 text-xs text-[#8B949E] hover:text-[#E6EDF3]"
          >
            ×
          </button>
        </div>

        <FocusRulesCard
          compact
          onUpdated={(_, nextState) => {
            setFocusState(nextState);
          }}
        />
      </dialog>
    </div>
  );
}
