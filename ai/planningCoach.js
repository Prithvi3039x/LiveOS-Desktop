const planningRepository = require("../database/planningRepository");
const planRepository = require("../database/planRepository");
const sessionRepository = require("../database/sessionRepository");
const geminiGateway = require("./geminiGateway");
const localPlanner = require("./localPlanner");

function normalizeTimeHHMM(raw, fallback = "09:00") {
  const mins = localPlanner.parseTimeToMinutes(raw);
  if (mins === null) return fallback;
  return localPlanner.formatMinutesToHHMM(mins);
}

function sanitizeGeneratedBlocks(blocks = [], validTaskId = null, validStepIds = new Set()) {
  let rollingMinutes = 9 * 60;
  return blocks.map((b, idx) => {
    let startMin = localPlanner.parseTimeToMinutes(b.start_time ?? b.startTime);
    let endMin = localPlanner.parseTimeToMinutes(b.end_time ?? b.endTime);

    if (startMin === null) startMin = rollingMinutes;
    if (endMin === null || endMin <= startMin) {
      endMin = Math.min(23 * 60 + 55, startMin + 45);
    }
    rollingMinutes = Math.min(23 * 60, endMin + 15);

    const candidateStepId = Number(b.step_id ?? b.stepId ?? 0);
    const resolvedStepId =
      Number.isInteger(candidateStepId) &&
      candidateStepId > 0 &&
      (validStepIds.size === 0 || validStepIds.has(candidateStepId))
        ? candidateStepId
        : null;

    const candidateTaskId = Number(b.task_id ?? b.taskId ?? validTaskId ?? 0);
    const resolvedTaskId =
      Number.isInteger(candidateTaskId) && candidateTaskId > 0 ? candidateTaskId : validTaskId;

    return {
      taskId: resolvedTaskId ?? null,
      stepId: resolvedStepId,
      title: String(b.title || `Focus Block ${idx + 1}`)
        .trim()
        .slice(0, 160),
      startTime: normalizeTimeHHMM(localPlanner.formatMinutesToHHMM(startMin)),
      endTime: normalizeTimeHHMM(localPlanner.formatMinutesToHHMM(endMin), "09:45"),
      energyMatch: String(b.energy_match ?? b.energyMatch ?? "Balanced").slice(0, 100),
      reason: String(b.reason || "Guided focus block").slice(0, 220),
    };
  });
}

async function clarifyGoal(goalDraft = {}) {
  const constraints = planningRepository.getActiveConstraintsForDate();
  const energyPreferences = planningRepository.getEnergyPreferences();
  const recentAnalytics = sessionRepository.getActivityAnalytics(7);
  const currentHour = new Date().getHours();

  let existingSteps = [];
  if (goalDraft.id) {
    existingSteps = planningRepository.getTaskSteps(Number(goalDraft.id));
  }

  const feasibility = localPlanner.computeGoalFeasibility({
    goalDraft,
    steps: existingSteps,
    constraints,
    energyPreferences,
    recentAnalytics,
    analyticsDays: 7,
    currentHour,
  });

  const aiClarification = await geminiGateway.clarifyGoalWithGemini({
    goalDraft,
    feasibility,
  });

  const stepsToReturn =
    existingSteps.length > 0
      ? existingSteps.map((s) => ({
          id: s.id,
          title: String(s.title || "")
            .replace(/\s*\(~?\d+\s*m(?:in)?\)\s*$/i, "")
            .trim(),
          estimated_minutes: localPlanner.parseEstimatedMinutesFromTitle(
            s.title,
            goalDraft.preferredWorkSession || 45
          ),
          completed: Boolean(s.completed),
        }))
      : aiClarification.suggestedSteps;

  const updatedFeasibility = localPlanner.computeGoalFeasibility({
    goalDraft,
    steps: stepsToReturn.filter((s) => !s.completed),
    constraints,
    energyPreferences,
    recentAnalytics,
    analyticsDays: 7,
    currentHour,
  });

  return {
    questions: aiClarification.questions,
    suggestedSteps: stepsToReturn,
    feasibility: updatedFeasibility,
    source: aiClarification.source || "local",
  };
}

async function buildGuidedPlan({
  task = {},
  steps = [],
  answers = {},
  constraints = null,
  energyPreferences = null,
  analytics = null,
  currentHour = null,
} = {}) {
  const resolvedConstraints = Array.isArray(constraints)
    ? constraints
    : planningRepository.getActiveConstraintsForDate();
  const resolvedEnergy = Array.isArray(energyPreferences)
    ? energyPreferences
    : planningRepository.getEnergyPreferences();
  const resolvedAnalytics = analytics || sessionRepository.getActivityAnalytics(7);
  const resolvedHour =
    typeof currentHour === "number" && Number.isFinite(currentHour)
      ? currentHour
      : new Date().getHours();

  const feasibility = localPlanner.computeGoalFeasibility({
    goalDraft: task,
    steps,
    constraints: resolvedConstraints,
    energyPreferences: resolvedEnergy,
    recentAnalytics: resolvedAnalytics,
    analyticsDays: 7,
    currentHour: resolvedHour,
  });

  const generated = await geminiGateway.generateGuidedPlanWithGemini({
    task,
    steps,
    answers,
    constraints: resolvedConstraints,
    energyPreferences: resolvedEnergy,
    analyticsSummary: feasibility,
    currentHour: resolvedHour,
  });

  const validStepIds = new Set(
    (steps || [])
      .map((s) => Number(s.id ?? s.step_id ?? 0))
      .filter((id) => Number.isInteger(id) && id > 0)
  );

  const sanitizedBlocks = sanitizeGeneratedBlocks(
    generated.blocks || [],
    task.id ? Number(task.id) : null,
    validStepIds
  );

  return {
    summary: generated.summary,
    blocks: sanitizedBlocks,
    source: generated.source || "local",
    feasibility,
  };
}

function reconcileReplannedBlocks(sanitizedBlocks = [], pendingBlocks = []) {
  const remaining = pendingBlocks.map((b, idx) => ({ block: b, idx }));
  const consumed = new Set();

  const takeMatch = (candidate) => {
    const candStepId = Number(candidate.stepId ?? candidate.step_id ?? 0);
    if (Number.isInteger(candStepId) && candStepId > 0) {
      const byStep = remaining.find(
        (entry) =>
          !consumed.has(entry.idx) &&
          Number(entry.block.stepId ?? entry.block.step_id ?? 0) === candStepId
      );
      if (byStep) {
        consumed.add(byStep.idx);
        return byStep.block;
      }
    }
    const candTitle = String(candidate.title || "")
      .trim()
      .toLowerCase();
    if (candTitle) {
      const byTitle = remaining.find(
        (entry) =>
          !consumed.has(entry.idx) &&
          String(entry.block.title || "")
            .trim()
            .toLowerCase() === candTitle
      );
      if (byTitle) {
        consumed.add(byTitle.idx);
        return byTitle.block;
      }
    }
    return null;
  };

  const merged = sanitizedBlocks.map((b) => {
    const matched = takeMatch(b);
    if (!matched) return b;
    const priorSeconds = Math.max(0, Number(matched.actualSeconds ?? matched.actual_seconds ?? 0));
    const currentSeconds = Math.max(0, Number(b.actualSeconds ?? b.actual_seconds ?? 0));
    return {
      ...b,
      taskId: b.taskId ?? matched.taskId ?? matched.task_id ?? null,
      stepId: b.stepId ?? matched.stepId ?? matched.step_id ?? null,
      status: matched.status === "in_progress" ? "in_progress" : "pending",
      actualSeconds: Math.max(currentSeconds, priorSeconds),
    };
  });

  // Preserve any pending/in_progress blocks omitted by Gemini or beyond its slice
  const unmatched = remaining
    .filter((entry) => !consumed.has(entry.idx))
    .map((entry) => entry.block);
  if (unmatched.length > 0) {
    let rollingMin = merged.reduce((maxEnd, b) => {
      const parsed = localPlanner.parseTimeToMinutes(b.endTime);
      return parsed !== null && parsed > maxEnd ? parsed : maxEnd;
    }, 9 * 60);

    for (const omitted of unmatched) {
      const origStart = localPlanner.parseTimeToMinutes(omitted.startTime ?? omitted.start_time);
      const origEnd = localPlanner.parseTimeToMinutes(omitted.endTime ?? omitted.end_time);
      const duration =
        origStart !== null && origEnd !== null && origEnd > origStart ? origEnd - origStart : 30;
      const nextStart =
        origStart !== null && origStart >= rollingMin
          ? origStart
          : Math.min(23 * 60 + 54, rollingMin);
      const nextEnd = Math.min(23 * 60 + 59, Math.max(nextStart + 5, nextStart + duration));
      rollingMin = Math.min(23 * 60 + 54, nextEnd);

      merged.push({
        taskId: omitted.taskId ?? omitted.task_id ?? null,
        stepId: omitted.stepId ?? omitted.step_id ?? null,
        title: String(omitted.title || "Focus block")
          .trim()
          .slice(0, 160),
        startTime: localPlanner.formatMinutesToHHMM(nextStart),
        endTime: localPlanner.formatMinutesToHHMM(nextEnd),
        energyMatch: omitted.energyMatch ?? omitted.energy_match ?? "Balanced",
        reason: omitted.reason || "Preserved from original plan during replan",
        status: omitted.status === "in_progress" ? "in_progress" : "pending",
        actualSeconds: Math.max(0, Number(omitted.actualSeconds ?? omitted.actual_seconds ?? 0)),
      });
    }
  }

  return merged;
}

async function replanRemaining({
  planId = null,
  currentHour = null,
  constraints = null,
  energyPreferences = null,
} = {}) {
  const targetPlan = planId ? planRepository.getPlanById(planId) : planRepository.getActivePlan();

  if (!targetPlan) {
    throw new Error("No active guided plan found to replan.");
  }

  const lockedBlocks = (targetPlan.blocks || []).filter(
    (b) => b.status === "completed" || b.status === "skipped"
  );
  const pendingBlocks = (targetPlan.blocks || []).filter(
    (b) => b.status === "pending" || b.status === "in_progress"
  );

  if (!pendingBlocks.length) {
    return targetPlan;
  }

  const resolvedConstraints = Array.isArray(constraints)
    ? constraints
    : planningRepository.getActiveConstraintsForDate();
  const resolvedEnergy = Array.isArray(energyPreferences)
    ? energyPreferences
    : planningRepository.getEnergyPreferences();
  const resolvedHour =
    typeof currentHour === "number" && Number.isFinite(currentHour)
      ? currentHour
      : new Date().getHours();

  const replanned = await geminiGateway.replanRemainingWithGemini({
    pendingBlocks,
    lockedBlocks: lockedBlocks.filter((b) => b.status === "completed"),
    constraints: resolvedConstraints,
    energyPreferences: resolvedEnergy,
    currentHour: resolvedHour,
  });

  const validStepIds = new Set(
    pendingBlocks.map((b) => Number(b.stepId ?? 0)).filter((id) => Number.isInteger(id) && id > 0)
  );

  const sanitized = sanitizeGeneratedBlocks(
    replanned.blocks || [],
    targetPlan.taskId ?? null,
    validStepIds
  );
  const reconciled = reconcileReplannedBlocks(sanitized, pendingBlocks);

  return planRepository.replacePendingBlocks(targetPlan.id, reconciled, {
    summary: replanned.summary || targetPlan.summary,
    source: replanned.source || targetPlan.source,
  });
}

async function getStepGuidance({ task = null, step = null, blocker = "" } = {}) {
  let resolvedTask = task || {};
  if (typeof task === "number" || (task?.id && !task?.title)) {
    const fetched = planningRepository.getTask(Number(task.id ?? task));
    if (fetched) resolvedTask = fetched;
  }

  const resolvedStep =
    typeof step === "string"
      ? { title: step }
      : step && typeof step === "object"
        ? step
        : { title: resolvedTask.title || "Current step" };

  const result = await geminiGateway.generateStepGuidanceWithGemini({
    task: resolvedTask,
    step: resolvedStep,
    blocker: String(blocker || "").slice(0, 240),
  });

  return {
    starter5Min: result.starter_5min,
    microSteps: result.micro_steps,
    encouragement: result.encouragement,
    source: result.source || "local",
  };
}

function extendBlockAndReschedule({ blockId, extendMinutes = 10, nowMinutes = null } = {}) {
  const block = planRepository.getPlanBlock(blockId);
  if (!block) {
    throw new Error("Plan block not found.");
  }
  const plan = planRepository.getPlanById(block.planId);
  if (!plan) {
    throw new Error("Active plan not found.");
  }

  const now = new Date();
  const resolvedNow =
    typeof nowMinutes === "number" && Number.isFinite(nowMinutes)
      ? nowMinutes
      : now.getHours() * 60 + now.getMinutes();

  const constraints = planningRepository.getActiveConstraintsForDate();
  const rescheduled = localPlanner.extendBlockWithGapPreservation({
    blocks: plan.blocks || [],
    targetBlockId: block.id,
    extendMinutes,
    constraints,
    nowMinutes: resolvedNow,
  });

  if (rescheduled.updatedBlocks.length === 0) {
    return { plan, extendedBlock: null, shiftedCount: 0 };
  }

  const updatedPlan = planRepository.applyBlockScheduleUpdates(plan.id, rescheduled.updatedBlocks);
  return {
    plan: updatedPlan,
    extendedBlock:
      updatedPlan?.blocks?.find((b) => Number(b.id) === Number(block.id)) ||
      rescheduled.extendedBlock,
    shiftedCount: rescheduled.shiftedCount,
  };
}

module.exports = {
  clarifyGoal,
  buildGuidedPlan,
  replanRemaining,
  getStepGuidance,
  extendBlockAndReschedule,
};
