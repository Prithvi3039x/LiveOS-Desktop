import { useEffect, useState } from "react";
import type {
  ClarifyingQuestion,
  GoalFeasibility,
  GuidedPlanBlockDraft,
  PersistedPlan,
  SuggestedStepDraft,
} from "../types/liveOS";
import type {
  Constraint,
  EnergyPreference,
  Task,
  TaskInput,
} from "../types/planning";
import { CONTEXTS, DIFFICULTIES, PRIORITIES } from "../types/planning";
import { ModelBadge, SparkleIcon } from "./FigmaPrimitives";
import type { Section } from "./Sidebar";
import {
  clearWizardDraft,
  readWizardDraft,
  type SavedWizardDraft,
  WIZARD_DRAFT_STORAGE_KEY,
  WIZARD_RETURN_FLAG_KEY,
  type WizardStep,
} from "../utils/wizardDraft";
import {
  buttonDanger,
  buttonGhost,
  buttonPrimary,
  buttonSecondary,
  cardClass,
  eyebrowClass,
  infoCardClass,
  inputClass,
  labelClass,
  selectClass,
  subCardClass,
} from "./ui";

type Props = {
  existingTasks: Task[];
  onCommitted: (plan: PersistedPlan) => void;
  onCancel?: () => void;
  onNavigate?: (section: Section) => void;
};

const WIZARD_STEPS: { id: WizardStep; title: string; subtitle: string }[] = [
  { id: 1, title: "Goal & Context", subtitle: "Define or pick target" },
  { id: 2, title: "Clarify & Steps", subtitle: "Scope & timed steps" },
  { id: 3, title: "Reality Check", subtitle: "Feasibility vs limits" },
  { id: 4, title: "Schedule & Commit", subtitle: "Lock into SQLite" },
];

const emptyDraft: TaskInput = {
  title: "",
  deadline: "",
  expectedOutcome: "",
  estimatedHours: null,
  priority: "High",
  difficulty: "Medium",
  canBeSplit: true,
  preferredWorkSession: 60,
  context: "Personal",
};

function feasibilityBadge(status: GoalFeasibility["status"]) {
  if (status === "over_scoped") {
    return {
      label: "Over-scoped",
      classes: "border-[#F85149]/40 bg-[#562527]/60 text-[#F85149]",
    };
  }
  if (status === "tight") {
    return {
      label: "Tight fit",
      classes: "border-[#D29922]/45 bg-[#4A3B1A]/60 text-[#D29922]",
    };
  }
  return {
    label: "Comfortable fit",
    classes: "border-[#3FB950]/40 bg-[#1C4529]/65 text-[#3FB950]",
  };
}

export default function GuidedPlanWizard({
  existingTasks,
  onCommitted,
  onCancel,
  onNavigate,
}: Props) {
  const [initialDraft] = useState<SavedWizardDraft | null>(() => readWizardDraft());
  const [step, setStep] = useState<WizardStep>(() => {
    const s = initialDraft?.step;
    return s === 1 || s === 2 || s === 3 || s === 4 ? s : 1;
  });
  const [goalMode, setGoalMode] = useState<"new" | "existing">(() =>
    initialDraft?.goalMode === "new" || initialDraft?.goalMode === "existing"
      ? initialDraft.goalMode
      : existingTasks.length > 0
        ? "existing"
        : "new"
  );
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(() =>
    initialDraft?.selectedTaskId !== undefined
      ? initialDraft.selectedTaskId
      : (existingTasks[0]?.id ?? null)
  );
  const [goalForm, setGoalForm] = useState<TaskInput>(() => {
    if (initialDraft?.goalForm && typeof initialDraft.goalForm.title === "string") {
      return initialDraft.goalForm;
    }
    const first = existingTasks[0];
    if (!first) return emptyDraft;
    return {
      title: first.title,
      deadline: first.deadline ?? "",
      expectedOutcome: first.expectedOutcome ?? "",
      estimatedHours: first.estimatedHours,
      priority: first.priority ?? "High",
      difficulty: first.difficulty ?? "Medium",
      canBeSplit: first.canBeSplit,
      preferredWorkSession: first.preferredWorkSession ?? 60,
      context: first.context ?? "Personal",
    };
  });

  const [questions, setQuestions] = useState<ClarifyingQuestion[]>(() =>
    Array.isArray(initialDraft?.questions) ? initialDraft.questions : []
  );
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    initialDraft?.answers && typeof initialDraft.answers === "object"
      ? initialDraft.answers
      : {}
  );
  const [stepsDraft, setStepsDraft] = useState<SuggestedStepDraft[]>(() =>
    Array.isArray(initialDraft?.stepsDraft) ? initialDraft.stepsDraft : []
  );
  const [newStepTitle, setNewStepTitle] = useState(
    () => initialDraft?.newStepTitle ?? ""
  );
  const [newStepMins, setNewStepMins] = useState(
    () => Number(initialDraft?.newStepMins) || 45
  );

  const [feasibility, setFeasibility] = useState<GoalFeasibility | null>(
    () => initialDraft?.feasibility ?? null
  );
  const [constraints, setConstraints] = useState<Constraint[]>([]);
  const [energyPrefs, setEnergyPrefs] = useState<EnergyPreference[]>([]);
  const [clarifySource, setClarifySource] = useState<string>(
    () => initialDraft?.clarifySource ?? "local"
  );

  const [planSummary, setPlanSummary] = useState(
    () => initialDraft?.planSummary ?? ""
  );
  const [planSource, setPlanSource] = useState<string>(
    () => initialDraft?.planSource ?? "local"
  );
  const [blocksDraft, setBlocksDraft] = useState<GuidedPlanBlockDraft[]>(() =>
    Array.isArray(initialDraft?.blocksDraft) ? initialDraft.blocksDraft : []
  );

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const snapshot: SavedWizardDraft = {
        step,
        goalMode,
        selectedTaskId,
        goalForm,
        questions,
        answers,
        stepsDraft,
        newStepTitle,
        newStepMins,
        feasibility,
        clarifySource,
        planSummary,
        planSource,
        blocksDraft,
      };
      window.sessionStorage.setItem(
        WIZARD_DRAFT_STORAGE_KEY,
        JSON.stringify(snapshot)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [
    step,
    goalMode,
    selectedTaskId,
    goalForm,
    questions,
    answers,
    stepsDraft,
    newStepTitle,
    newStepMins,
    feasibility,
    clarifySource,
    planSummary,
    planSource,
    blocksDraft,
  ]);

  useEffect(() => {
    let active = true;
    try {
      window.sessionStorage.removeItem(WIZARD_RETURN_FLAG_KEY);
    } catch {
      // Ignore
    }
    Promise.all([
      window.liveOS.getConstraints(),
      window.liveOS.getEnergyPreferences(),
    ])
      .then(([c, e]) => {
        if (!active) return;
        setConstraints(c);
        setEnergyPrefs(e);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  function selectExistingTask(id: number) {
    setSelectedTaskId(id);
    const found = existingTasks.find((t) => t.id === id);
    if (found) {
      setGoalForm({
        title: found.title,
        deadline: found.deadline ?? "",
        expectedOutcome: found.expectedOutcome ?? "",
        estimatedHours: found.estimatedHours,
        priority: found.priority ?? "High",
        difficulty: found.difficulty ?? "Medium",
        canBeSplit: found.canBeSplit,
        preferredWorkSession: found.preferredWorkSession ?? 60,
        context: found.context ?? "Personal",
      });
    }
  }

  function switchGoalMode(mode: "new" | "existing") {
    setGoalMode(mode);
    if (mode === "new") {
      setSelectedTaskId(null);
      setGoalForm(emptyDraft);
    } else if (existingTasks.length > 0) {
      selectExistingTask(existingTasks[0].id);
    }
  }

  function currentGoalPayload() {
    return {
      ...goalForm,
      id: goalMode === "existing" ? selectedTaskId : null,
      title: goalForm.title.trim(),
      deadline: goalForm.deadline || null,
      expectedOutcome: goalForm.expectedOutcome || null,
    };
  }

  async function handleStep1Next(e: React.FormEvent) {
    e.preventDefault();
    if (!goalForm.title.trim()) {
      setError("Enter a goal title to continue.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await window.liveOS.clarifyGoal(currentGoalPayload());
      setQuestions(res.questions);
      setStepsDraft(res.suggestedSteps);
      setFeasibility(res.feasibility);
      setClarifySource(res.source);
      setStep(2);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to clarify goal."
      );
    } finally {
      setLoading(false);
    }
  }

  function handleAddStep() {
    const clean = newStepTitle.trim();
    if (!clean) return;
    setStepsDraft((prev) => [
      ...prev,
      {
        title: clean,
        estimated_minutes: Math.max(15, Math.min(240, Number(newStepMins || 45))),
      },
    ]);
    setNewStepTitle("");
  }

  function moveStep(index: number, dir: "up" | "down") {
    const target = dir === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= stepsDraft.length) return;
    setStepsDraft((prev) => {
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });
  }

  function removeStep(index: number) {
    setStepsDraft((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleStep2Next() {
    if (stepsDraft.length === 0) {
      setError("Keep at least one actionable step before checking feasibility.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const stepTotalHours = Number(
        (
          stepsDraft.reduce(
            (sum, s) => sum + Math.max(10, Number(s.estimated_minutes || 45)),
            0
          ) / 60
        ).toFixed(1)
      );
      const updatedGoal = {
        ...currentGoalPayload(),
        estimatedHours: goalForm.estimatedHours ?? stepTotalHours,
      };
      const refreshed = await window.liveOS.clarifyGoal(updatedGoal);
      setFeasibility(refreshed.feasibility);
      setStep(3);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to compute feasibility."
      );
    } finally {
      setLoading(false);
    }
  }

  async function refreshFeasibilityWithOverrides(
    nextDeadline: string,
    nextSessionMins: number
  ) {
    const stepTotalHours = Number(
      (
        stepsDraft.reduce(
          (sum, s) => sum + Math.max(10, Number(s.estimated_minutes || 45)),
          0
        ) / 60
      ).toFixed(1)
    );
    try {
      const refreshed = await window.liveOS.clarifyGoal({
        ...currentGoalPayload(),
        deadline: nextDeadline || null,
        preferredWorkSession: nextSessionMins,
        estimatedHours: goalForm.estimatedHours ?? stepTotalHours,
      });
      setFeasibility(refreshed.feasibility);
    } catch {
      // Non-blocking live refresh
    }
  }

  async function handleGenerateSchedule() {
    setLoading(true);
    setError(null);
    try {
      const generated = await window.liveOS.generateGuidedPlan({
        task: currentGoalPayload(),
        steps: stepsDraft,
        answers,
        currentHour: new Date().getHours(),
      });
      const indexedBlocks = generated.blocks.map((b, idx) => ({
        ...b,
        stepIndex: idx < stepsDraft.length ? idx : undefined,
      }));
      setBlocksDraft(indexedBlocks);
      setPlanSummary(generated.summary);
      setPlanSource(generated.source);
      setFeasibility(generated.feasibility);
      setStep(4);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to generate guided plan."
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleCommitPlan() {
    if (blocksDraft.length === 0) {
      setError("Add or generate at least one time block before committing.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const stepTotalHours = Number(
        (
          stepsDraft.reduce(
            (sum, s) => sum + Math.max(10, Number(s.estimated_minutes || 45)),
            0
          ) / 60
        ).toFixed(1)
      );
      const saved = await window.liveOS.savePlan({
        summary: planSummary,
        source: planSource,
        status: "active",
        goalDraft: {
          ...currentGoalPayload(),
          title: goalForm.title.trim(),
          estimatedHours: goalForm.estimatedHours ?? stepTotalHours,
        },
        stepsDraft,
        blocks: blocksDraft,
      });
      clearWizardDraft();
      onCommitted(saved);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save guided plan."
      );
    } finally {
      setLoading(false);
    }
  }

  const totalStepMinutes = stepsDraft.reduce(
    (sum, s) => sum + Math.max(10, Number(s.estimated_minutes || 0)),
    0
  );

  return (
    <div className="space-y-5">
      {/* Stepper Header */}
      <div className={`${cardClass} p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <SparkleIcon className="w-4 h-4 text-[#58A6FF]" />
            <span className={eyebrowClass}>GUIDED GOAL-TO-ACTION WIZARD</span>
          </div>
          {onCancel && (
            <button
              type="button"
              onClick={() => {
                clearWizardDraft();
                onCancel();
              }}
              className={buttonGhost}
            >
              Back to Active Plan
            </button>
          )}
        </div>

        <ol className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          {WIZARD_STEPS.map((ws) => {
            const isActive = step === ws.id;
            const isDone = step > ws.id;
            return (
              <li
                key={ws.id}
                className={`rounded-lg border px-3 py-2.5 transition-colors ${
                  isActive
                    ? "border-[#58A6FF] bg-[#111E2E]"
                    : isDone
                      ? "border-[#3FB950]/35 bg-[#1C4529]/30"
                      : "border-[#30363D] bg-[#0D1117]"
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 ${
                      isActive
                        ? "bg-[#58A6FF] text-[#0D1117]"
                        : isDone
                          ? "bg-[#3FB950] text-[#0D1117]"
                          : "bg-[#21262D] text-[#8B949E]"
                    }`}
                  >
                    {isDone ? "✓" : ws.id}
                  </span>
                  <span className="text-xs font-semibold text-[#E6EDF3] truncate">
                    {ws.title}
                  </span>
                </div>
                <p className="text-[11px] text-[#8B949E] mt-1 pl-7 truncate">
                  {ws.subtitle}
                </p>
              </li>
            );
          })}
        </ol>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#F85149]/40 bg-[#562527]/40 px-4 py-2.5 text-xs text-[#F85149]"
        >
          {error}
        </div>
      )}

      {/* STEP 1: Define Goal & Context */}
      {step === 1 && (
        <form onSubmit={handleStep1Next} className={`${cardClass} p-5 space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[#E6EDF3]">
                1. What are we planning to accomplish?
              </h3>
              <p className="text-xs text-[#8B949E] mt-0.5">
                Start from an existing goal or define a new one — LiveOS will clarify scope, check feasibility, and schedule steps.
              </p>
            </div>

            {existingTasks.length > 0 && (
              <div className="inline-flex rounded-lg border border-[#30363D] bg-[#0D1117] p-0.5">
                <button
                  type="button"
                  onClick={() => switchGoalMode("existing")}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    goalMode === "existing"
                      ? "bg-[#21262D] text-[#E6EDF3]"
                      : "text-[#8B949E] hover:text-[#E6EDF3]"
                  }`}
                >
                  Existing Goal ({existingTasks.length})
                </button>
                <button
                  type="button"
                  onClick={() => switchGoalMode("new")}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    goalMode === "new"
                      ? "bg-[#21262D] text-[#E6EDF3]"
                      : "text-[#8B949E] hover:text-[#E6EDF3]"
                  }`}
                >
                  + New Goal
                </button>
              </div>
            )}
          </div>

          {goalMode === "existing" && existingTasks.length > 0 && (
            <div>
              <label htmlFor="wizard-existing-goal" className={labelClass}>
                Select existing goal
              </label>
              <select
                id="wizard-existing-goal"
                className={selectClass}
                value={selectedTaskId ?? ""}
                onChange={(e) => selectExistingTask(Number(e.target.value))}
              >
                {existingTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} ({t.context ?? "Personal"})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label htmlFor="wizard-goal-title" className={labelClass}>
                Goal title
              </label>
              <input
                id="wizard-goal-title"
                className={inputClass}
                value={goalForm.title}
                onChange={(e) =>
                  setGoalForm((prev) => ({ ...prev, title: e.target.value }))
                }
                placeholder="e.g. Ship Guided Coach feature for DevFest demo"
                required
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="wizard-goal-outcome" className={labelClass}>
                Expected outcome (what defines done?)
              </label>
              <input
                id="wizard-goal-outcome"
                className={inputClass}
                value={goalForm.expectedOutcome ?? ""}
                onChange={(e) =>
                  setGoalForm((prev) => ({
                    ...prev,
                    expectedOutcome: e.target.value,
                  }))
                }
                placeholder="e.g. Tested end-to-end build with clean 2-minute walkthrough"
              />
            </div>

            <div>
              <label htmlFor="wizard-goal-context" className={labelClass}>
                Context
              </label>
              <select
                id="wizard-goal-context"
                className={selectClass}
                value={goalForm.context ?? "Personal"}
                onChange={(e) =>
                  setGoalForm((prev) => ({
                    ...prev,
                    context: e.target.value as TaskInput["context"],
                  }))
                }
              >
                {CONTEXTS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="wizard-goal-deadline" className={labelClass}>
                Target deadline
              </label>
              <input
                id="wizard-goal-deadline"
                type="date"
                className={inputClass}
                value={goalForm.deadline ?? ""}
                onChange={(e) =>
                  setGoalForm((prev) => ({ ...prev, deadline: e.target.value }))
                }
              />
            </div>

            <div>
              <label htmlFor="wizard-goal-hours" className={labelClass}>
                Estimated total hours (optional)
              </label>
              <input
                id="wizard-goal-hours"
                type="number"
                min={0.5}
                step={0.5}
                className={inputClass}
                value={goalForm.estimatedHours ?? ""}
                onChange={(e) =>
                  setGoalForm((prev) => ({
                    ...prev,
                    estimatedHours: e.target.value
                      ? Number(e.target.value)
                      : null,
                  }))
                }
                placeholder="Auto-calculated from steps if blank"
              />
            </div>

            <div>
              <label htmlFor="wizard-goal-session" className={labelClass}>
                Preferred focus block (minutes)
              </label>
              <input
                id="wizard-goal-session"
                type="number"
                min={20}
                max={120}
                step={5}
                className={inputClass}
                value={goalForm.preferredWorkSession ?? 60}
                onChange={(e) =>
                  setGoalForm((prev) => ({
                    ...prev,
                    preferredWorkSession: Number(e.target.value),
                  }))
                }
              />
            </div>

            <div>
              <label htmlFor="wizard-goal-priority" className={labelClass}>
                Priority
              </label>
              <select
                id="wizard-goal-priority"
                className={selectClass}
                value={goalForm.priority ?? "High"}
                onChange={(e) =>
                  setGoalForm((prev) => ({
                    ...prev,
                    priority: e.target.value as TaskInput["priority"],
                  }))
                }
              >
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="wizard-goal-difficulty" className={labelClass}>
                Difficulty
              </label>
              <select
                id="wizard-goal-difficulty"
                className={selectClass}
                value={goalForm.difficulty ?? "Medium"}
                onChange={(e) =>
                  setGoalForm((prev) => ({
                    ...prev,
                    difficulty: e.target.value as TaskInput["difficulty"],
                  }))
                }
              >
                {DIFFICULTIES.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button type="submit" disabled={loading} className={buttonPrimary}>
              {loading ? "Analyzing goal..." : "Continue → Clarify & Break Down"}
            </button>
          </div>
        </form>
      )}

      {/* STEP 2: AI Clarification & Editable Timed Steps */}
      {step === 2 && (
        <div className="space-y-4">
          <section className={`${cardClass} p-5 space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-[#E6EDF3]">
                  2A. Quick Scope Clarification
                </h3>
                <p className="text-xs text-[#8B949E] mt-0.5">
                  Tap an option or add context so your schedule reflects how you actually work.
                </p>
              </div>
              <ModelBadge source={clarifySource} />
            </div>

            <div className="space-y-4">
              {questions.map((q) => {
                const selectedVal = answers[q.id] ?? "";
                return (
                  <div key={q.id} className={`${subCardClass} p-3.5 space-y-2.5`}>
                    <label
                      htmlFor={`clarify-${q.id}`}
                      className="block text-sm font-medium text-[#E6EDF3]"
                    >
                      {q.question}
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {q.options.map((opt) => {
                        const active = selectedVal === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() =>
                              setAnswers((prev) => ({ ...prev, [q.id]: opt }))
                            }
                            className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                              active
                                ? "border-[#58A6FF] bg-[#111E2E] text-[#58A6FF] font-medium"
                                : "border-[#30363D] bg-[#161B22] text-[#8B949E] hover:text-[#E6EDF3]"
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                    <input
                      id={`clarify-${q.id}`}
                      className={inputClass}
                      value={selectedVal}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [q.id]: e.target.value,
                        }))
                      }
                      placeholder={q.placeholder || "Optional custom note..."}
                    />
                  </div>
                );
              })}
            </div>
          </section>

          <section className={`${cardClass} p-5 space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-[#E6EDF3]">
                  2B. Actionable Step Breakdown
                </h3>
                <p className="text-xs text-[#8B949E] mt-0.5">
                  Edit titles, tune minutes, reorder, or prune steps ({stepsDraft.length} steps · ~{(totalStepMinutes / 60).toFixed(1)}h total).
                </p>
              </div>
            </div>

            <div className="space-y-2">
              {stepsDraft.map((s, idx) => (
                <div
                  key={`${idx}-${s.id ?? "draft"}`}
                  className={`${subCardClass} p-3 flex flex-wrap items-center gap-2`}
                >
                  <span className="text-xs font-mono text-[#6E7681] w-5 shrink-0">
                    {idx + 1}.
                  </span>
                  <input
                    aria-label={`Step ${idx + 1} title`}
                    className={`${inputClass} flex-1 min-w-[200px]`}
                    value={s.title}
                    onChange={(e) =>
                      setStepsDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, title: e.target.value } : item
                        )
                      )
                    }
                  />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      type="number"
                      min={10}
                      max={240}
                      step={5}
                      aria-label={`Step ${idx + 1} minutes`}
                      className="w-20 rounded-lg border border-[#30363D] bg-[#161B22] px-2.5 py-1.5 text-xs text-[#E6EDF3]"
                      value={s.estimated_minutes}
                      onChange={(e) =>
                        setStepsDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? {
                                  ...item,
                                  estimated_minutes: Number(e.target.value),
                                }
                              : item
                          )
                        )
                      }
                    />
                    <span className="text-xs text-[#8B949E]">min</span>
                    <button
                      type="button"
                      onClick={() => moveStep(idx, "up")}
                      disabled={idx === 0}
                      aria-label={`Move step ${idx + 1} up`}
                      className={buttonSecondary}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => moveStep(idx, "down")}
                      disabled={idx === stepsDraft.length - 1}
                      aria-label={`Move step ${idx + 1} down`}
                      className={buttonSecondary}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => removeStep(idx)}
                      className={buttonDanger}
                    >
                      Prune
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                aria-label="New step title"
                className={`${inputClass} flex-1 min-w-[200px]`}
                value={newStepTitle}
                onChange={(e) => setNewStepTitle(e.target.value)}
                placeholder="Add another step..."
              />
              <input
                type="number"
                min={10}
                max={240}
                step={5}
                aria-label="New step estimated minutes"
                className="w-24 rounded-lg border border-[#30363D] bg-[#0D1117] px-2.5 py-2 text-sm text-[#E6EDF3]"
                value={newStepMins}
                onChange={(e) => setNewStepMins(Number(e.target.value))}
              />
              <button
                type="button"
                onClick={handleAddStep}
                className={buttonSecondary}
              >
                + Add Step
              </button>
            </div>

            <div className="flex justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className={buttonSecondary}
              >
                ← Back
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={handleStep2Next}
                className={buttonPrimary}
              >
                {loading ? "Checking capacity..." : "Continue → Reality Check"}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* STEP 3: Feasibility & Reality Check */}
      {step === 3 && feasibility && (
        <section className={`${cardClass} p-5 space-y-5`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[#E6EDF3]">
                3. Feasibility & Reality Check
              </h3>
              <p className="text-xs text-[#8B949E] mt-0.5">
                Cross-checking required effort against fixed Constraints, Energy windows, and your tracked pace.
              </p>
            </div>
            <span
              className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${
                feasibilityBadge(feasibility.status).classes
              }`}
            >
              {feasibilityBadge(feasibility.status).label}
            </span>
          </div>

          <div className={`${infoCardClass} p-4 text-sm text-[#E6EDF3]`}>
            {feasibility.recommendation}
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className={`${subCardClass} p-3.5`}>
              <p className="text-[11px] text-[#8B949E]">Effort Required</p>
              <p className="text-lg font-bold text-[#E6EDF3] mt-1">
                {feasibility.requiredHours}h
              </p>
              <p className="text-[11px] text-[#6E7681]">
                Across {stepsDraft.length} steps
              </p>
            </div>
            <div className={`${subCardClass} p-3.5`}>
              <p className="text-[11px] text-[#8B949E]">Available Focus Capacity</p>
              <p className="text-lg font-bold text-[#58A6FF] mt-1">
                {feasibility.availableHours}h
              </p>
              <p className="text-[11px] text-[#6E7681]">
                Over {feasibility.daysAvailable} day
                {feasibility.daysAvailable === 1 ? "" : "s"} (~{feasibility.dailyAvailableHours}h/day)
              </p>
            </div>
            <div className={`${subCardClass} p-3.5`}>
              <p className="text-[11px] text-[#8B949E]">Fixed Constraints</p>
              <p className="text-lg font-bold text-[#E6EDF3] mt-1">
                {constraints.length} block{constraints.length === 1 ? "" : "s"}
              </p>
              <p className="text-[11px] text-[#6E7681]">
                {Math.round(feasibility.constrainedMinutesPerDay / 60 * 10) / 10}h/day reserved
              </p>
            </div>
            <div className={`${subCardClass} p-3.5`}>
              <p className="text-[11px] text-[#8B949E]">Tracked Baseline (7d)</p>
              <p className="text-lg font-bold text-[#3FB950] mt-1">
                {feasibility.recentDailyProductiveHours !== null
                  ? `${feasibility.recentDailyProductiveHours}h/d`
                  : "Calibrating"}
              </p>
              <p className="text-[11px] text-[#6E7681]">
                Peak:{" "}
                {feasibility.highFocusWindows.length > 0
                  ? feasibility.highFocusWindows.join(", ")
                  : energyPrefs.map((e) => e.timeOfDay)[0] || "Morning"}
              </p>
            </div>
          </div>

          <div className={`${subCardClass} p-4 grid grid-cols-1 md:grid-cols-3 gap-4 items-end`}>
            <div>
              <label htmlFor="feasibility-deadline" className={labelClass}>
                Adjust deadline (if over-scoped)
              </label>
              <input
                id="feasibility-deadline"
                type="date"
                className={inputClass}
                value={goalForm.deadline ?? ""}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setGoalForm((prev) => ({ ...prev, deadline: nextDate }));
                  refreshFeasibilityWithOverrides(
                    nextDate,
                    goalForm.preferredWorkSession ?? 60
                  );
                }}
              />
            </div>
            <div>
              <label htmlFor="feasibility-session" className={labelClass}>
                Preferred block length (min)
              </label>
              <input
                id="feasibility-session"
                type="number"
                min={20}
                max={120}
                step={5}
                className={inputClass}
                value={goalForm.preferredWorkSession ?? 60}
                onChange={(e) => {
                  const nextSession = Number(e.target.value);
                  setGoalForm((prev) => ({
                    ...prev,
                    preferredWorkSession: nextSession,
                  }));
                  refreshFeasibilityWithOverrides(
                    goalForm.deadline ?? "",
                    nextSession
                  );
                }}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {onNavigate && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        window.sessionStorage.setItem(WIZARD_RETURN_FLAG_KEY, "1");
                      } catch {
                        // Ignore
                      }
                      onNavigate("constraints");
                    }}
                    className={buttonSecondary}
                  >
                    Edit Constraints
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        window.sessionStorage.setItem(WIZARD_RETURN_FLAG_KEY, "1");
                      } catch {
                        // Ignore
                      }
                      onNavigate("energy");
                    }}
                    className={buttonSecondary}
                  >
                    Edit Energy
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex justify-between pt-1">
            <button
              type="button"
              onClick={() => setStep(2)}
              className={buttonSecondary}
            >
              ← Back to Steps
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={handleGenerateSchedule}
              className={buttonPrimary}
            >
              {loading
                ? "Building schedule..."
                : "Continue → Build Time-Blocked Schedule"}
            </button>
          </div>
        </section>
      )}

      {/* STEP 4: Schedule & Commit */}
      {step === 4 && (
        <section className={`${cardClass} p-5 space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[#E6EDF3]">
                4. Review Time-Blocked Schedule & Commit
              </h3>
              <p className="text-xs text-[#8B949E] mt-0.5">
                {planSummary}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <ModelBadge source={planSource} />
              <button
                type="button"
                disabled={loading}
                onClick={handleGenerateSchedule}
                className={buttonSecondary}
              >
                Regenerate
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {blocksDraft.map((b, idx) => (
              <div
                key={`block-${idx}-${b.stepId ?? "draft"}`}
                className={`${subCardClass} p-3.5 flex flex-col md:flex-row md:items-center gap-3`}
              >
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="time"
                    aria-label={`Block ${idx + 1} start time`}
                    value={b.startTime}
                    onChange={(e) =>
                      setBlocksDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, startTime: e.target.value } : item
                        )
                      )
                    }
                    className="rounded-lg border border-[#30363D] bg-[#161B22] px-2.5 py-1.5 text-xs text-[#E6EDF3]"
                  />
                  <span className="text-xs text-[#6E7681]">–</span>
                  <input
                    type="time"
                    aria-label={`Block ${idx + 1} end time`}
                    value={b.endTime}
                    onChange={(e) =>
                      setBlocksDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, endTime: e.target.value } : item
                        )
                      )
                    }
                    className="rounded-lg border border-[#30363D] bg-[#161B22] px-2.5 py-1.5 text-xs text-[#E6EDF3]"
                  />
                </div>

                <div className="flex-1 min-w-0 space-y-1">
                  <input
                    aria-label={`Block ${idx + 1} title`}
                    value={b.title}
                    onChange={(e) =>
                      setBlocksDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, title: e.target.value } : item
                        )
                      )
                    }
                    className={inputClass}
                  />
                  {b.reason && (
                    <p className="text-[11px] text-[#8B949E] px-1">
                      {b.reason}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {b.energyMatch && (
                    <span className="rounded-md border border-[#30363D] bg-[#161B22] px-2 py-1 text-[11px] text-[#8B949E]">
                      {b.energyMatch}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setBlocksDraft((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className={buttonDanger}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep(3)}
              className={buttonSecondary}
            >
              ← Back to Reality Check
            </button>
            <button
              type="button"
              disabled={loading || blocksDraft.length === 0}
              onClick={handleCommitPlan}
              className={buttonPrimary}
            >
              {loading ? "Saving to SQLite..." : "Commit Plan & Enter Guided Coach"}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
