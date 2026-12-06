import { useEffect, useState } from "react";
import type { Task, TaskContext } from "../types/planning";
import { CONTEXTS } from "../types/planning";
import {
  cardClass,
  eyebrowClass,
  pageSubtitleClass,
  pageTitleClass,
  subCardClass,
} from "./ui";

const CONTEXT_INFO: Record<
  TaskContext,
  { description: string; advice: string; badgeClass: string }
> = {
  College: {
    description: "Academic coursework, lectures, and assignments.",
    advice:
      "Prioritize deadlines and exam windows. Shorter, focused sessions work well.",
    badgeClass: "border-[#58A6FF]/35 bg-[#111E2E] text-[#58A6FF]",
  },
  Personal: {
    description: "Side projects, hobbies, and self-improvement.",
    advice:
      "Flexible scheduling — protect deep work during your peak energy hours.",
    badgeClass: "border-[#3FB950]/35 bg-[#1C4529]/60 text-[#3FB950]",
  },
  Job: {
    description: "Professional deliverables and workplace responsibilities.",
    advice:
      "Align with meeting constraints. Batch communication outside focus blocks.",
    badgeClass: "border-[#D29922]/35 bg-[#4A3B1A]/70 text-[#D29922]",
  },
  Research: {
    description: "Papers, experiments, and long-form intellectual work.",
    advice:
      "Break into literature → method → results. Expect non-linear progress.",
    badgeClass: "border-[#BC8CFF]/35 bg-[#35284E]/70 text-[#D2A8FF]",
  },
  Health: {
    description: "Fitness, recovery, and wellbeing routines.",
    advice:
      "Consistency beats intensity. Schedule around fixed commitments like gym.",
    badgeClass: "border-[#3FB950]/35 bg-[#1B3D28]/60 text-[#3FB950]",
  },
};

export default function ContextSection() {
  const [tasks, setTasks] = useState<Task[]>([]);

  useEffect(() => {
    window.liveOS.getTasks().then(setTasks);
  }, []);

  const grouped = CONTEXTS.map((context) => ({
    context,
    tasks: tasks.filter((t) => t.context === context),
    ...CONTEXT_INFO[context],
  }));

  const uncategorized = tasks.filter(
    (t) => !t.context || !CONTEXTS.includes(t.context)
  );

  return (
    <div className="space-y-6">
      <header>
        <p className={eyebrowClass}>PLANNING / WORK CONTEXTS</p>
        <h2 className={`${pageTitleClass} mt-1`}>Context</h2>
        <p className={pageSubtitleClass}>
          Why are you doing each task? Advice changes based on context — college
          deadlines differ from personal projects or research.
        </p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {grouped.map(
          ({ context, tasks: contextTasks, description, advice, badgeClass }) => (
            <div key={context} className={`${cardClass} p-5 space-y-3`}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-[#E6EDF3]">
                  {context}
                </h3>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badgeClass}`}
                >
                  {contextTasks.length} task
                  {contextTasks.length !== 1 ? "s" : ""}
                </span>
              </div>

              <p className="text-sm text-[#8B949E]">{description}</p>
              <p className="border-l-2 border-[#58A6FF] bg-[#58A6FF]/[0.08] rounded-r-md px-3 py-2 text-xs text-[#E6EDF3]/90">
                {advice}
              </p>

              {contextTasks.length > 0 ? (
                <ul className="pt-1 space-y-2">
                  {contextTasks.map((task) => (
                    <li
                      key={task.id}
                      className={`${subCardClass} px-3 py-2 text-sm flex flex-wrap items-center justify-between gap-2`}
                    >
                      <span className="font-medium text-[#E6EDF3]">
                        {task.title}
                      </span>
                      {task.deadline && (
                        <span className="text-xs text-[#8B949E]">
                          Due {task.deadline}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#6E7681] pt-1">
                  No tasks in this context.
                </p>
              )}
            </div>
          )
        )}
      </div>

      {uncategorized.length > 0 && (
        <div className={`${cardClass} p-5`}>
          <h3 className="text-base font-semibold text-[#E6EDF3]">
            Uncategorized
          </h3>
          <ul className="mt-3 space-y-2">
            {uncategorized.map((task) => (
              <li
                key={task.id}
                className={`${subCardClass} px-3 py-2 text-sm text-[#8B949E]`}
              >
                {task.title}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
