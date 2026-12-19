import { useEffect, useState } from "react";
import type {
  FocusGuardState,
  GuidedPlanBlock,
  PersistedPlan,
  StepGuidanceResult,
} from "../types/liveOS";
import type { Task } from "../types/planning";
import { formatDuration } from "../utils/formatTime";
import {
  FocusTimerIcon,
  ModelBadge,
  ProgressBar,
  SparkleIcon,
} from "./FigmaPrimitives";
import GuidedPlanWizard from "./GuidedPlanWizard";
import { WIZARD_RETURN_FLAG_KEY } from "../utils/wizardDraft";
import type { Section } from "./Sidebar";
import {
  buttonGhost,
  buttonPrimary,
  buttonSecondary,
  cardClass,
  eyebrowClass,
  infoCardClass,
  inputClass,
  pageSubtitleClass,
  pageTitleClass,
  subCardClass,
} from "./ui";

type Props = {
  onNavigate?: (section: Section) => void;
};

const QUICK_BLOCKERS = [
  "Overwhelmed / blank page",
  "Stuck on a bug or error",
  "Low energy / keep switching tabs",
];

function findCurrentBlock(blocks: GuidedPlanBlock[]): GuidedPlanBlock | null {
  return (
    blocks.find((b) => b.status === "in_progress") ||
    blocks.find((b) => b.status === "pending") ||
    null
  );
}

export default function PlannerSection({ onNavigate }: Props) {
  const [activePlan, setActivePlan] = useState<PersistedPlan | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [focusState, setFocusState] = useState<FocusGuardState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(() => {
    try {
      return window.sessionStorage.getItem(WIZARD_RETURN_FLAG_KEY) === "1";
    } catch {
      return false;
    }
  });

  const [replanning, setReplanning] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [stuckOpen, setStuckOpen] = useState(false);
  const [blockerInput, setBlockerInput] = useState("");
  const [loadingGuidance, setLoadingGuidance] = useState(false);
  const [guidanceEntry, setGuidanceEntry] = useState<{
    blockId: number;
    data: StepGuidanceResult;
  } | null>(null);

  async function refreshPlannerState() {
    const [plan, allTasks, focus] = await Promise.all([
      window.liveOS.getActivePlan(),
      window.liveOS.getTasks(),
      window.liveOS.getFocusState(),
    ]);
    setActivePlan(plan);
    setTasks(allTasks);
    setFocusState(focus);
    setLoaded(true);
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      window.liveOS.getActivePlan(),
      window.liveOS.getTasks(),
      window.liveOS.getFocusState(),
    ]).then(([plan, allTasks, focus]) => {
      if (!active) return;
      setActivePlan(plan);
      setTasks(allTasks);
      setFocusState(focus);
      setLoaded(true);
    });

    const unsubFocus = window.liveOS.onFocusGuardUpdate((state) => {
      if (active) setFocusState(state);
    });
    const unsubPlan = window.liveOS.onActivePlanUpdate?.((plan) => {
      if (active) setActivePlan(plan);
    });
    const pollTimer = setInterval(() => {
      window.liveOS
        .getActivePlan()
        .then((plan) => {
          if (active) setActivePlan(plan);
        })
        .catch(() => {});
    }, 10000);

    return () => {
      active = false;
      unsubFocus();
      unsubPlan?.();
      clearInterval(pollTimer);
    };
  }, []);

  async function handleStartGuidedFocus(block: GuidedPlanBlock) {
    const targetTaskId = block.taskId ?? activePlan?.taskId ?? null;
    if (!targetTaskId) {
      setStatusMessage("Link this plan to a goal to enable Focus Guard drift alerts.");
      return;
    }

    const isFocusingThisBlock =
      focusState?.activePlanBlock?.id === block.id &&
      Boolean(focusState?.activeTask);

    if (isFocusingThisBlock) {
      const stopped = await window.liveOS.stopFocus();
      setFocusState(stopped);
      await refreshPlannerState();
      return;
    }

    const started = await window.liveOS.startFocus(targetTaskId, 90, {
      planBlockId: block.id,
      stepId: block.stepId,
      stepTitle: block.title,
    });
    setFocusState(started);
    await refreshPlannerState();
  }

  async function handleCompleteAndAdvance(block: GuidedPlanBlock) {
    const updated = await window.liveOS.updatePlanBlock(block.id, {
      status: "completed",
    });
    setActivePlan(updated);
    setGuidanceEntry(null);
    setStuckOpen(false);

    if (updated) {
      const nextPending = findCurrentBlock(updated.blocks);
      if (nextPending) {
        setStatusMessage(`Completed "${block.title}" — ready for "${nextPending.title}".`);
      } else {
        setStatusMessage("All guided blocks completed for this plan!");
      }
    }
  }

  async function handleBlockStatusChange(
    blockId: number,
    status: GuidedPlanBlock["status"]
  ) {
    const updated = await window.liveOS.updatePlanBlock(blockId, { status });
    setActivePlan(updated);
    if (status === "completed" || status === "skipped") {
      setGuidanceEntry(null);
      setStuckOpen(false);
    }
  }

  async function handleReplanRemaining() {
    if (!activePlan) return;
    setReplanning(true);
    setStatusMessage(null);
    try {
      const updated = await window.liveOS.replanRemaining({
        planId: activePlan.id,
        currentHour: new Date().getHours(),
      });
      if (updated) {
        setActivePlan(updated);
        setStatusMessage("Remaining pending blocks replanned from the current hour.");
      }
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : "Failed to replan remaining day."
      );
    } finally {
      setReplanning(false);
    }
  }

  async function handleAskMicroCoach(
    block: GuidedPlanBlock,
    customBlocker?: string
  ) {
    const text = customBlocker !== undefined ? customBlocker : blockerInput;
    setLoadingGuidance(true);
    try {
      const res = await window.liveOS.getStepGuidance({
        task: block.taskId ?? activePlan?.taskId ?? { title: activePlan?.taskTitle || block.title },
        step: { id: block.stepId, title: block.title },
        blocker: text,
      });
      setGuidanceEntry({ blockId: block.id, data: res });
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : "Could not load step guidance."
      );
    } finally {
      setLoadingGuidance(false);
    }
  }

  if (!loaded) {
    return (
      <div className="py-12 text-center text-sm text-[#8B949E]">
        Loading Guided Planner...
      </div>
    );
  }

  const showWizard = wizardOpen || !activePlan;
  const blocks = activePlan?.blocks ?? [];
  const completedCount = blocks.filter((b) => b.status === "completed").length;
  const totalFocusedSeconds = blocks.reduce(
    (sum, b) => sum + (b.actualSeconds || 0),
    0
  );
  const currentBlock = findCurrentBlock(blocks);
  const guidance =
    currentBlock && guidanceEntry?.blockId === currentBlock.id
      ? guidanceEntry.data
      : null;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className={eyebrowClass}>GOAL-TO-ACTION COPILOT</p>
          <h2 className={`${pageTitleClass} mt-0.5`}>Guided Planner</h2>
          <p className={pageSubtitleClass}>
            Clarify scope, verify feasibility against real constraints, lock steps into SQLite, and execute one block at a time.
          </p>
        </div>

        {!showWizard && activePlan && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={replanning}
              onClick={handleReplanRemaining}
              className={buttonSecondary}
            >
              {replanning ? "Replanning..." : "Replan Remaining Day"}
            </button>
            <button
              type="button"
              onClick={() => {
                setStatusMessage(null);
                setWizardOpen(true);
              }}
              className={buttonPrimary}
            >
              + New Guided Plan
            </button>
          </div>
        )}
      </header>

      {statusMessage && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border border-[#294569] bg-[#111E2E] px-4 py-2.5 text-xs text-[#E6EDF3]"
        >
          {statusMessage}
        </div>
      )}

      {showWizard ? (
        <GuidedPlanWizard
          existingTasks={tasks}
          onNavigate={onNavigate}
          onCancel={activePlan ? () => setWizardOpen(false) : undefined}
          onCommitted={async (savedPlan) => {
            setActivePlan(savedPlan);
            setWizardOpen(false);
            setGuidanceEntry(null);
            setStuckOpen(false);
            const allTasks = await window.liveOS.getTasks();
            setTasks(allTasks);
            setStatusMessage("Guided plan saved to SQLite — ready to start Step 1.");
          }}
        />
      ) : (
        activePlan && (
          <div className="space-y-5">
            {/* Plan Progress Strip */}
            <section className={`${cardClass} p-5 space-y-3`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#E6EDF3]">
                      {activePlan.taskTitle || "Daily Guided Plan"}
                    </span>
                    <span className="text-xs text-[#8B949E]">
                      · {activePlan.planDate}
                    </span>
                    <ModelBadge source={activePlan.source} />
                  </div>
                  {activePlan.summary && (
                    <p className="text-xs text-[#8B949E] mt-1">
                      {activePlan.summary}
                    </p>
                  )}
                </div>

                <div className="text-right text-xs text-[#8B949E] shrink-0">
                  <p className="font-semibold text-[#E6EDF3]">
                    {completedCount} / {blocks.length} blocks done
                  </p>
                  <p className="text-[#3FB950]">
                    {formatDuration(totalFocusedSeconds)} focused in blocks
                  </p>
                </div>
              </div>

              <ProgressBar
                label="Guided plan completion"
                value={completedCount}
                max={Math.max(1, blocks.length)}
                color="#3FB950"
              />
            </section>

            {/* Active Step Hero Card */}
            {currentBlock ? (
              <section className={`${infoCardClass} p-5 space-y-4`}>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-[#58A6FF]/40 bg-[#58A6FF]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[#58A6FF]">
                        {currentBlock.status === "in_progress"
                          ? "Active Step Now"
                          : "Up Next"}
                      </span>
                      <span className="text-xs font-mono text-[#8B949E]">
                        {currentBlock.startTime} – {currentBlock.endTime}
                      </span>
                      {currentBlock.energyMatch && (
                        <span className="rounded border border-[#294569] px-2 py-0.5 text-[11px] text-[#79B8FF]">
                          {currentBlock.energyMatch}
                        </span>
                      )}
                    </div>

                    <h3 className="text-lg font-bold text-[#E6EDF3] break-words pt-0.5">
                      {currentBlock.title}
                    </h3>

                    {currentBlock.reason && (
                      <p className="text-xs text-[#8B949E]">
                        {currentBlock.reason}
                      </p>
                    )}

                    <p className="text-xs text-[#3FB950] pt-1">
                      Tracked on this step: {formatDuration(currentBlock.actualSeconds)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleStartGuidedFocus(currentBlock)}
                      className={buttonPrimary}
                    >
                      <FocusTimerIcon className="w-4 h-4" />
                      <span>
                        {focusState?.activePlanBlock?.id === currentBlock.id
                          ? "Pause Guided Focus"
                          : "Start Guided Focus"}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCompleteAndAdvance(currentBlock)}
                      className={buttonSecondary}
                    >
                      Complete & Next
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const nextOpen = !stuckOpen;
                        setStuckOpen(nextOpen);
                        if (nextOpen && !guidance) {
                          handleAskMicroCoach(currentBlock, "");
                        }
                      }}
                      className={buttonSecondary}
                    >
                      <SparkleIcon className="w-3.5 h-3.5 text-[#58A6FF]" />
                      <span>I&apos;m Stuck</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        handleBlockStatusChange(currentBlock.id, "skipped")
                      }
                      className={buttonGhost}
                    >
                      Skip
                    </button>
                  </div>
                </div>

                {/* "I'm Stuck" Micro-Coach Drawer */}
                {stuckOpen && (
                  <div className={`${subCardClass} p-4 space-y-3`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#58A6FF]">
                        5-Minute Unblock Micro-Coach
                      </p>
                      {guidance && <ModelBadge source={guidance.source} />}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_BLOCKERS.map((qb) => (
                        <button
                          key={qb}
                          type="button"
                          onClick={() => {
                            setBlockerInput(qb);
                            handleAskMicroCoach(currentBlock, qb);
                          }}
                          className="rounded-full border border-[#30363D] bg-[#161B22] px-2.5 py-1 text-xs text-[#8B949E] hover:text-[#E6EDF3]"
                        >
                          {qb}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <input
                        aria-label="Describe what is blocking you"
                        className={`${inputClass} flex-1 min-w-[200px]`}
                        value={blockerInput}
                        onChange={(e) => setBlockerInput(e.target.value)}
                        placeholder="Optional: what feels stuck right now?"
                      />
                      <button
                        type="button"
                        disabled={loadingGuidance}
                        onClick={() => handleAskMicroCoach(currentBlock)}
                        className={buttonSecondary}
                      >
                        {loadingGuidance ? "Thinking..." : "Refresh Micro-Steps"}
                      </button>
                    </div>

                    {guidance && (
                      <div className="space-y-2.5 pt-1 text-xs">
                        <div className="rounded-lg border border-[#3FB950]/35 bg-[#1C4529]/35 p-3">
                          <p className="font-bold uppercase tracking-wide text-[#3FB950] text-[10px]">
                            First 5-Minute Starter Action
                          </p>
                          <p className="text-[#E6EDF3] text-sm font-medium mt-1">
                            {guidance.starter5Min}
                          </p>
                        </div>

                        <ol className="list-decimal pl-5 space-y-1 text-[#E6EDF3]">
                          {guidance.microSteps.map((ms, idx) => (
                            <li key={idx}>{ms}</li>
                          ))}
                        </ol>

                        <p className="text-[#8B949E] italic">
                          {guidance.encouragement}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </section>
            ) : (
              <section className={`${infoCardClass} p-5 flex flex-wrap items-center justify-between gap-3`}>
                <div>
                  <h3 className="text-base font-semibold text-[#3FB950]">
                    All scheduled blocks in this guided plan are finished!
                  </h3>
                  <p className="text-xs text-[#8B949E] mt-0.5">
                    Start a new guided plan or review your goal progress in Goals.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setWizardOpen(true)}
                  className={buttonPrimary}
                >
                  Plan Next Goal
                </button>
              </section>
            )}

            {/* Full Schedule List */}
            <section className={`${cardClass} p-5 space-y-3`}>
              <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-[#8B949E]">
                Guided Block Sequence
              </h3>

              <div className="space-y-2">
                {blocks.map((block, idx) => {
                  const isCurrent = currentBlock?.id === block.id;
                  const isCompleted = block.status === "completed";
                  const isSkipped = block.status === "skipped";

                  return (
                    <div
                      key={block.id}
                      className={`rounded-lg border p-3.5 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                        isCurrent
                          ? "border-[#58A6FF]/60 bg-[#111E2E]/60"
                          : isCompleted
                            ? "border-[#3FB950]/30 bg-[#0D1117] opacity-80"
                            : isSkipped
                              ? "border-[#30363D] bg-[#0D1117] opacity-55"
                              : "border-[#30363D] bg-[#0D1117]"
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <span
                          className={`mt-0.5 w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 ${
                            isCompleted
                              ? "bg-[#3FB950] text-[#0D1117]"
                              : isCurrent
                                ? "bg-[#58A6FF] text-[#0D1117]"
                                : "bg-[#21262D] text-[#8B949E]"
                          }`}
                        >
                          {isCompleted ? "✓" : idx + 1}
                        </span>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-mono text-[#8B949E]">
                              {block.startTime} – {block.endTime}
                            </span>
                            <span
                              className={`text-sm font-medium break-words ${
                                isCompleted
                                  ? "line-through text-[#8B949E]"
                                  : "text-[#E6EDF3]"
                              }`}
                            >
                              {block.title}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-[#8B949E]">
                            {block.energyMatch && <span>{block.energyMatch}</span>}
                            {block.actualSeconds > 0 && (
                              <span className="text-[#3FB950]">
                                · {formatDuration(block.actualSeconds)} tracked
                              </span>
                            )}
                            {isSkipped && <span>· Skipped</span>}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isCompleted ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleStartGuidedFocus(block)}
                              className={buttonSecondary}
                            >
                              {focusState?.activePlanBlock?.id === block.id
                                ? "Focusing"
                                : "Focus"}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleBlockStatusChange(block.id, "completed")
                              }
                              className={buttonGhost}
                            >
                              Done
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              handleBlockStatusChange(block.id, "pending")
                            }
                            className={buttonGhost}
                          >
                            Reopen
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )
      )}
    </div>
  );
}
