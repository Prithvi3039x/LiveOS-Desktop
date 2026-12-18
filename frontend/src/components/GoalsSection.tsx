import { useEffect, useState } from "react";
import type { FocusGuardState } from "../types/liveOS";
import type { Task, TaskInput } from "../types/planning";
import { CONTEXTS, DIFFICULTIES, PRIORITIES } from "../types/planning";
import { formatDuration } from "../utils/formatTime";
import { ProgressBar } from "./FigmaPrimitives";
import FocusRulesCard from "./FocusRulesCard";
import {
  buttonDanger,
  buttonPrimary,
  buttonSecondary,
  cardClass,
  eyebrowClass,
  inputClass,
  labelClass,
  pageSubtitleClass,
  pageTitleClass,
  selectClass,
} from "./ui";

const emptyForm: TaskInput = {
  title: "",
  deadline: "",
  expectedOutcome: "",
  estimatedHours: null,
  priority: "Medium",
  difficulty: "Medium",
  canBeSplit: true,
  preferredWorkSession: 90,
  context: "Personal",
};

type StepStats = Record<number, { completed: number; total: number }>;

function priorityColor(priority: string | null) {
  if (priority === "High")
    return "border-[#F85149]/35 bg-[#562527]/70 text-[#F85149]";
  if (priority === "Low")
    return "border-[#58A6FF]/35 bg-[#111E2E] text-[#58A6FF]";
  return "border-[#D29922]/35 bg-[#4A3B1A]/70 text-[#D29922]";
}

async function fetchGoalsMetadata() {
  const [tasks, trackedSeconds, focusState] = await Promise.all([
    window.liveOS.getTasks(),
    window.liveOS.getTaskTrackedSeconds(),
    window.liveOS.getFocusState(),
  ]);

  const stepEntries = await Promise.all(
    tasks.map(async (t) => {
      const steps = await window.liveOS.getTaskSteps(t.id);
      const completed = steps.filter((s) => s.completed).length;
      return [t.id, { completed, total: steps.length }] as const;
    })
  );

  const stepStats: StepStats = Object.fromEntries(stepEntries);
  return { tasks, trackedSeconds, focusState, stepStats };
}

export default function GoalsSection() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [trackedByTask, setTrackedByTask] = useState<Record<number, number>>(
    {}
  );
  const [stepStats, setStepStats] = useState<StepStats>({});
  const [focusState, setFocusState] = useState<FocusGuardState | null>(null);
  const [form, setForm] = useState<TaskInput>(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);

  async function loadTasks() {
    const data = await fetchGoalsMetadata();
    setTasks(data.tasks);
    setTrackedByTask(data.trackedSeconds);
    setFocusState(data.focusState);
    setStepStats(data.stepStats);
  }

  useEffect(() => {
    let active = true;
    fetchGoalsMetadata().then((data) => {
      if (!active) return;
      setTasks(data.tasks);
      setTrackedByTask(data.trackedSeconds);
      setFocusState(data.focusState);
      setStepStats(data.stepStats);
    });
    const refreshTracked = () => {
      window.liveOS.getTaskTrackedSeconds().then((seconds) => {
        if (active) setTrackedByTask(seconds);
      });
    };
    const unsubscribeFocus = window.liveOS.onFocusGuardUpdate((state) => {
      if (!active) return;
      setFocusState(state);
      refreshTracked();
    });
    const unsubscribePlan = window.liveOS.onActivePlanUpdate?.(() => {
      fetchGoalsMetadata()
        .then((data) => {
          if (!active) return;
          setTasks(data.tasks);
          setTrackedByTask(data.trackedSeconds);
          setFocusState(data.focusState);
          setStepStats(data.stepStats);
        })
        .catch(() => {});
    });
    return () => {
      active = false;
      unsubscribeFocus();
      unsubscribePlan?.();
    };
  }, []);

  const isFocusRunning = Boolean(focusState?.activeTask);
  useEffect(() => {
    if (!isFocusRunning) return;
    let active = true;
    const timer = window.setInterval(() => {
      window.liveOS.getTaskTrackedSeconds().then((seconds) => {
        if (active) setTrackedByTask(seconds);
      });
    }, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isFocusRunning]);

  function updateField<K extends keyof TaskInput>(key: K, value: TaskInput[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function startCreate() {
    setEditingId(null);
    setForm(emptyForm);
    setShowForm(true);
  }

  function startEdit(task: Task) {
    setEditingId(task.id);
    setForm({
      title: task.title,
      deadline: task.deadline ?? "",
      expectedOutcome: task.expectedOutcome ?? "",
      estimatedHours: task.estimatedHours,
      priority: task.priority ?? "Medium",
      difficulty: task.difficulty ?? "Medium",
      canBeSplit: task.canBeSplit,
      preferredWorkSession: task.preferredWorkSession ?? 90,
      context: task.context ?? "Personal",
    });
    setShowForm(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) return;

    const payload: TaskInput = {
      ...form,
      title: form.title.trim(),
      deadline: form.deadline || null,
      expectedOutcome: form.expectedOutcome || null,
    };

    if (editingId) {
      await window.liveOS.updateTask(editingId, payload);
    } else {
      await window.liveOS.createTask(payload);
    }

    setShowForm(false);
    setForm(emptyForm);
    setEditingId(null);
    loadTasks();
  }

  async function handleDelete(id: number) {
    await window.liveOS.deleteTask(id);
    if (editingId === id) {
      setShowForm(false);
      setEditingId(null);
    }
    loadTasks();
  }

  async function toggleFocus(task: Task) {
    if (focusState?.activeTask?.id === task.id) {
      const next = await window.liveOS.stopFocus();
      setFocusState(next);
    } else {
      const next = await window.liveOS.startFocus(task.id, 90);
      setFocusState(next);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className={eyebrowClass}>PLANNING / THIS WEEK</p>
          <h2 className={`${pageTitleClass} mt-1`}>Goals</h2>
          <p className={pageSubtitleClass}>
            Define what success looks like, track real effort vs estimates, and
            pin Focus Guard.
          </p>
        </div>
        <button type="button" onClick={startCreate} className={buttonPrimary}>
          + New Task
        </button>
      </header>

      {showForm && (
        <form onSubmit={handleSubmit} className={`${cardClass} p-5 space-y-4`}>
          <h3 className="text-base font-semibold text-[#E6EDF3]">
            {editingId ? "Edit Task" : "Create Task"}
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label htmlFor="goal-title" className={labelClass}>
                Task
              </label>
              <input
                id="goal-title"
                className={inputClass}
                value={form.title}
                onChange={(e) => updateField("title", e.target.value)}
                placeholder="Machine Learning Research Paper"
                required
              />
            </div>

            <div>
              <label htmlFor="goal-deadline" className={labelClass}>
                Deadline
              </label>
              <input
                id="goal-deadline"
                type="date"
                className={inputClass}
                value={form.deadline ?? ""}
                onChange={(e) => updateField("deadline", e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="goal-hours" className={labelClass}>
                Estimated Hours
              </label>
              <input
                id="goal-hours"
                type="number"
                min={0}
                step={0.5}
                className={inputClass}
                value={form.estimatedHours ?? ""}
                onChange={(e) =>
                  updateField(
                    "estimatedHours",
                    e.target.value ? Number(e.target.value) : null
                  )
                }
                placeholder="25"
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="goal-outcome" className={labelClass}>
                Expected Outcome
              </label>
              <input
                id="goal-outcome"
                className={inputClass}
                value={form.expectedOutcome ?? ""}
                onChange={(e) => updateField("expectedOutcome", e.target.value)}
                placeholder="Complete first draft"
              />
            </div>

            <div>
              <label htmlFor="goal-priority" className={labelClass}>
                Priority
              </label>
              <select
                id="goal-priority"
                className={selectClass}
                value={form.priority ?? "Medium"}
                onChange={(e) =>
                  updateField("priority", e.target.value as TaskInput["priority"])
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
              <label htmlFor="goal-difficulty" className={labelClass}>
                Difficulty
              </label>
              <select
                id="goal-difficulty"
                className={selectClass}
                value={form.difficulty ?? "Medium"}
                onChange={(e) =>
                  updateField(
                    "difficulty",
                    e.target.value as TaskInput["difficulty"]
                  )
                }
              >
                {DIFFICULTIES.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="goal-split" className={labelClass}>
                Can be split?
              </label>
              <select
                id="goal-split"
                className={selectClass}
                value={form.canBeSplit ? "yes" : "no"}
                onChange={(e) =>
                  updateField("canBeSplit", e.target.value === "yes")
                }
              >
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </div>

            <div>
              <label htmlFor="goal-session" className={labelClass}>
                Preferred work session (min)
              </label>
              <input
                id="goal-session"
                type="number"
                min={15}
                step={15}
                className={inputClass}
                value={form.preferredWorkSession ?? 90}
                onChange={(e) =>
                  updateField("preferredWorkSession", Number(e.target.value))
                }
              />
            </div>

            <div>
              <label htmlFor="goal-context" className={labelClass}>
                Context
              </label>
              <select
                id="goal-context"
                className={selectClass}
                value={form.context ?? "Personal"}
                onChange={(e) =>
                  updateField("context", e.target.value as TaskInput["context"])
                }
              >
                {CONTEXTS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex gap-2 pt-2">
            <button type="submit" className={buttonPrimary}>
              {editingId ? "Save Changes" : "Create Task"}
            </button>
            <button
              type="button"
              className={buttonSecondary}
              onClick={() => {
                setShowForm(false);
                setEditingId(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {tasks.length === 0 && (
          <div className="xl:col-span-2 rounded-xl border border-dashed border-[#30363D] bg-[#161B22]/60 p-8 text-center text-sm text-[#8B949E]">
            No tasks yet. Create your first goal to tell LiveOS what you&apos;re
            working toward.
          </div>
        )}

        {tasks.map((task) => {
          const trackedSecs = trackedByTask[task.id] || 0;
          const estimatedSecs = task.estimatedHours
            ? task.estimatedHours * 3600
            : 0;
          const timePct =
            estimatedSecs > 0
              ? Math.min(100, Math.round((trackedSecs / estimatedSecs) * 100))
              : 0;
          const stepsInfo = stepStats[task.id] || { completed: 0, total: 0 };
          const isFocused = focusState?.activeTask?.id === task.id;
          const allDone =
            stepsInfo.total > 0 && stepsInfo.completed === stepsInfo.total;

          return (
            <div key={task.id} className={`${cardClass} p-5 space-y-4`}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="text-lg font-semibold text-[#E6EDF3] break-words">
                      {task.title}
                    </h3>
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] ${
                        allDone
                          ? "border-[#3FB950]/40 bg-[#1C4529]/60 text-[#3FB950]"
                          : "border-[#58A6FF]/35 bg-[#111E2E] text-[#58A6FF]"
                      }`}
                    >
                      {allDone ? "ON TRACK" : "IN PROGRESS"}
                    </span>
                  </div>
                  {task.expectedOutcome && (
                    <p className="text-sm text-[#8B949E] break-words">
                      Outcome: {task.expectedOutcome}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    aria-pressed={isFocused}
                    className={isFocused ? buttonPrimary : buttonSecondary}
                    onClick={() => toggleFocus(task)}
                  >
                    {isFocused ? "Focusing" : "Focus"}
                  </button>
                  <button
                    type="button"
                    className={buttonSecondary}
                    onClick={() => startEdit(task)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className={buttonDanger}
                    onClick={() => handleDelete(task.id)}
                  >
                    Delete
                  </button>
                </div>
              </div>

              {(estimatedSecs > 0 || trackedSecs > 0 || stepsInfo.total > 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  {(estimatedSecs > 0 || trackedSecs > 0) && (
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs text-[#8B949E]">
                        <label htmlFor={`task-time-${task.id}`}>
                          Effort tracked
                        </label>
                        <span className="tabular-nums text-[#E6EDF3]">
                          {formatDuration(trackedSecs)}
                          {task.estimatedHours != null
                            ? ` / ${task.estimatedHours}h (${timePct}%)`
                            : ""}
                        </span>
                      </div>
                      {estimatedSecs > 0 && (
                        <ProgressBar
                          id={`task-time-${task.id}`}
                          color="#58A6FF"
                          max={100}
                          value={timePct}
                          label={`${task.title} effort tracked`}
                        />
                      )}
                    </div>
                  )}

                  {stepsInfo.total > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs text-[#8B949E]">
                        <label htmlFor={`task-steps-${task.id}`}>
                          Steps completed
                        </label>
                        <span className="tabular-nums text-[#E6EDF3]">
                          {stepsInfo.completed} / {stepsInfo.total}
                        </span>
                      </div>
                      <ProgressBar
                        id={`task-steps-${task.id}`}
                        color="#3FB950"
                        max={stepsInfo.total}
                        value={stepsInfo.completed}
                        label={`${task.title} steps completed`}
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                {task.priority && (
                  <span
                    className={`text-xs px-2.5 py-0.5 rounded-md border font-medium ${priorityColor(
                      task.priority
                    )}`}
                  >
                    {task.priority} priority
                  </span>
                )}
                {task.difficulty && (
                  <span className="text-xs px-2.5 py-0.5 rounded-md border border-[#30363D] bg-[#0D1117] text-[#8B949E]">
                    {task.difficulty}
                  </span>
                )}
                {task.context && (
                  <span className="text-xs px-2.5 py-0.5 rounded-md border border-[#30363D] bg-[#0D1117] text-[#8B949E]">
                    {task.context}
                  </span>
                )}
                {task.deadline && (
                  <span className="text-xs px-2.5 py-0.5 rounded-md border border-[#30363D] bg-[#0D1117] text-[#8B949E]">
                    Due {task.deadline}
                  </span>
                )}
                {task.estimatedHours != null && (
                  <span className="text-xs px-2.5 py-0.5 rounded-md border border-[#30363D] bg-[#0D1117] text-[#8B949E]">
                    ~{task.estimatedHours}h
                  </span>
                )}
                {task.preferredWorkSession != null && (
                  <span className="text-xs px-2.5 py-0.5 rounded-md border border-[#30363D] bg-[#0D1117] text-[#8B949E]">
                    {task.preferredWorkSession} min sessions
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <FocusRulesCard
        onUpdated={(_, nextState) => {
          setFocusState(nextState);
        }}
      />
    </div>
  );
}
