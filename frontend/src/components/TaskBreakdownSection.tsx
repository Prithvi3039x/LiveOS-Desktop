import { useEffect, useState } from "react";
import type { Task, TaskStep } from "../types/planning";
import { SparkleIcon } from "./FigmaPrimitives";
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
  subCardClass,
} from "./ui";

export default function TaskBreakdownSection() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [steps, setSteps] = useState<TaskStep[]>([]);
  const [newStepTitle, setNewStepTitle] = useState("");
  const [decomposing, setDecomposing] = useState(false);
  const [movingStep, setMovingStep] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  async function loadSteps(taskId: number) {
    const data = await window.liveOS.getTaskSteps(taskId);
    setSteps(data);
  }

  useEffect(() => {
    let active = true;
    window.liveOS.getTasks().then((data) => {
      if (!active) return;
      setTasks(data);
      if (data.length > 0) {
        setSelectedTaskId((prev) => (prev === null ? data[0].id : prev));
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (selectedTaskId === null) return;
    let active = true;
    window.liveOS.getTaskSteps(selectedTaskId).then((data) => {
      if (active) setSteps(data);
    });
    const unsubPlan = window.liveOS.onActivePlanUpdate?.(() => {
      window.liveOS.getTaskSteps(selectedTaskId).then((data) => {
        if (active) setSteps(data);
      });
    });
    return () => {
      active = false;
      unsubPlan?.();
    };
  }, [selectedTaskId]);

  async function handleAddStep(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTaskId || !newStepTitle.trim()) return;

    await window.liveOS.createTaskStep(selectedTaskId, newStepTitle.trim());
    setNewStepTitle("");
    loadSteps(selectedTaskId);
  }

  async function handleGeminiDecompose() {
    if (!selectedTaskId) return;
    setDecomposing(true);
    setAiError(null);
    try {
      const generated = await window.liveOS.decomposeGoal(selectedTaskId);
      setSteps(generated);
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : "Configure your Gemini API key in Gemini & Privacy first."
      );
    } finally {
      setDecomposing(false);
    }
  }

  async function toggleStep(step: TaskStep) {
    await window.liveOS.updateTaskStep(step.id, {
      completed: !step.completed,
    });
    if (selectedTaskId) loadSteps(selectedTaskId);
  }

  async function deleteStep(id: number) {
    await window.liveOS.deleteTaskStep(id);
    if (selectedTaskId) loadSteps(selectedTaskId);
  }

  async function moveStep(index: number, direction: "up" | "down") {
    if (!selectedTaskId || movingStep) return;
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= steps.length) return;

    setMovingStep(true);
    try {
      const orderedIds = steps.map((s) => s.id);
      [orderedIds[index], orderedIds[target]] = [
        orderedIds[target],
        orderedIds[index],
      ];

      const reordered = await window.liveOS.reorderTaskSteps(
        selectedTaskId,
        orderedIds
      );
      setSteps(reordered);
    } finally {
      setMovingStep(false);
    }
  }

  const selectedTask = tasks.find((t) => t.id === selectedTaskId);

  return (
    <div className="space-y-6">
      <header>
        <p className={eyebrowClass}>PLANNING / MILESTONES</p>
        <h2 className={`${pageTitleClass} mt-1`}>Task Breakdown</h2>
        <p className={pageSubtitleClass}>
          Break work into granular steps manually or auto-generate them with
          Gemini.
        </p>
      </header>

      {tasks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#30363D] bg-[#161B22]/60 p-8 text-center text-sm text-[#8B949E]">
          Create a goal first, then break it into steps here.
        </div>
      ) : (
        <>
          <div className={`${cardClass} p-5 space-y-3`}>
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1">
                <label htmlFor="breakdown-task-select" className={labelClass}>
                  Select task
                </label>
                <select
                  id="breakdown-task-select"
                  className={selectClass}
                  value={selectedTaskId ?? ""}
                  onChange={(e) => setSelectedTaskId(Number(e.target.value))}
                >
                  {tasks.map((task) => (
                    <option key={task.id} value={task.id}>
                      {task.title}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={handleGeminiDecompose}
                disabled={decomposing || selectedTaskId === null}
                className={buttonPrimary}
              >
                <SparkleIcon className="w-3.5 h-3.5" />
                <span>
                  {decomposing ? "Generating..." : "Break down with Gemini"}
                </span>
              </button>
            </div>

            {aiError && (
              <p
                role="status"
                className="rounded-lg border border-[#F85149]/35 bg-[#562527]/50 px-3 py-2 text-xs text-[#F85149]"
              >
                {aiError}
              </p>
            )}

            {selectedTask && (
              <p className="text-xs text-[#8B949E]">
                {selectedTask.expectedOutcome
                  ? `Goal: ${selectedTask.expectedOutcome}`
                  : "Add an expected outcome in Goals for clearer guidance."}
              </p>
            )}
          </div>

          <form
            onSubmit={handleAddStep}
            className={`${cardClass} p-4 flex flex-wrap sm:flex-nowrap gap-2.5`}
          >
            <input
              aria-label="New task step title"
              className={inputClass}
              value={newStepTitle}
              onChange={(e) => setNewStepTitle(e.target.value)}
              placeholder="e.g. Read papers, Extract features..."
            />
            <button type="submit" className={`${buttonPrimary} shrink-0`}>
              Add Step
            </button>
          </form>

          <div className={`${cardClass} p-5`}>
            {steps.length === 0 ? (
              <p className="text-sm text-[#8B949E] text-center py-4">
                No steps yet. Add the first sub-task above or generate steps
                with Gemini.
              </p>
            ) : (
              <div className="space-y-1">
                {steps.map((step, index) => (
                  <div key={step.id}>
                    <div
                      className={`${subCardClass} px-3.5 py-3 flex items-center gap-3 transition-opacity ${
                        step.completed ? "opacity-65" : ""
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={step.completed}
                        onChange={() => toggleStep(step)}
                        aria-label={`Mark "${step.title}" ${step.completed ? "incomplete" : "complete"}`}
                        className="w-4 h-4 accent-[#3FB950] cursor-pointer"
                      />
                      <span
                        className={`flex-1 text-sm font-medium ${
                          step.completed
                            ? "line-through text-[#6E7681]"
                            : "text-[#E6EDF3]"
                        }`}
                      >
                        {step.title}
                      </span>
                      <div className="flex gap-1.5 shrink-0">
                        <button
                          type="button"
                          className={buttonSecondary}
                          onClick={() => moveStep(index, "up")}
                          disabled={index === 0}
                          aria-label={`Move "${step.title}" up`}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className={buttonSecondary}
                          onClick={() => moveStep(index, "down")}
                          disabled={index === steps.length - 1}
                          aria-label={`Move "${step.title}" down`}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className={buttonDanger}
                          onClick={() => deleteStep(step.id)}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                    {index < steps.length - 1 && (
                      <div className="flex justify-center text-[#30363D] text-sm leading-none py-1">
                        ↓
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
