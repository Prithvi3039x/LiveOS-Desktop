const test = require("node:test");
const assert = require("node:assert/strict");

const localPlanner = require("../ai/localPlanner");

test("localPlanner generates constraint-safe day plans, feasibility checks, replans, and unblock guidance", () => {
  const goal = {
    id: 1,
    title: "Ship Guided Planner Feature",
    context: "Job",
    priority: "High",
    estimatedHours: 3,
    preferredWorkSession: 45,
  };

  const clarification = localPlanner.buildLocalGoalClarification(goal);
  assert.ok(clarification.questions.length >= 2);
  assert.ok(clarification.suggestedSteps.length >= 3);

  const todayKey = localPlanner.getLocalDateKey();
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowKey = localPlanner.getLocalDateKey(tomorrow);

  const constraints = [
    { label: "Standup", startTime: "10:00", endTime: "11:00", eventDate: todayKey },
    { label: "Future All Day", startTime: "08:00", endTime: "20:00", eventDate: tomorrowKey },
  ];
  const energy = [
    { timeOfDay: "Morning", energyLevel: "High focus" },
    { timeOfDay: "Afternoon", energyLevel: "Medium" },
  ];

  const feasibility = localPlanner.computeGoalFeasibility({
    goalDraft: goal,
    steps: clarification.suggestedSteps,
    constraints,
    energyPreferences: energy,
    currentHour: 9,
  });
  assert.ok(["comfortable", "tight", "over_scoped"].includes(feasibility.status));
  assert.strictEqual(feasibility.constrainedMinutesPerDay, 60);

  const guidedPlan = localPlanner.buildLocalGuidedPlan({
    task: goal,
    steps: clarification.suggestedSteps,
    answers: { starting_point: "Clear spec, ready to build" },
    constraints,
    energyPreferences: energy,
    currentHour: 9,
  });
  assert.ok(guidedPlan.blocks.length >= 3);
  for (const b of guidedPlan.blocks) {
    assert.ok(!(b.start_time < "11:00" && b.end_time > "10:00"));
  }

  const replan = localPlanner.buildLocalReplan({
    pendingBlocks: guidedPlan.blocks.slice(1),
    lockedBlocks: [guidedPlan.blocks[0]],
    constraints,
    energyPreferences: energy,
    currentHour: 13,
  });
  assert.ok(replan.blocks.length >= 1);
  assert.ok(replan.blocks[0].start_time >= "13:00");

  const dayPlan = localPlanner.buildLocalDayPlan({
    tasks: [goal],
    constraints,
    energyPreferences: energy,
    currentHour: 9,
  });
  assert.strictEqual(dayPlan.blocks.length, 1);

  const review = localPlanner.buildLocalWeeklyReview({
    tasks: [goal],
    trackedSecondsByTask: { 1: 3600 },
    energyPreferences: energy,
    weeklyAnalytics: {
      totals: {
        productiveSeconds: 3600,
        distractionSeconds: 300,
        longestFocusStreakSeconds: 1800,
        interruptionCount: 1,
        contextSwitches: 4,
      },
      hourlyBreakdown: [{ hour: 9, productiveSeconds: 3600, totalSeconds: 3900 }],
    },
  });
  assert.ok(review.headline.includes("Offline Weekly Summary"));

  const micro = localPlanner.buildLocalStepGuidance({
    task: goal,
    step: { title: "Fix edge case" },
    blocker: "Stuck on a bug",
  });
  assert.strictEqual(micro.micro_steps.length, 3);
  assert.ok(micro.starter_5min.includes("Fix edge case"));
});
