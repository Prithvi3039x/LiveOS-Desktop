const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { initDatabase, closeDatabase } = require("../database/database");
const planningRepo = require("../database/planningRepository");
const planRepo = require("../database/planRepository");
const planningCoach = require("../ai/planningCoach");
const keyStore = require("../ai/keyStore");

test("planningCoach clarifies goals, builds constraint-safe guided plans, replans, and coaches stuck steps", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-coach-"));
  const origLoadSettings = keyStore.loadSettings;
  keyStore.loadSettings = () => ({
    aiMode: "local_only",
    permissions: { cloudPlanning: false },
  });

  try {
    initDatabase(path.join(tmpDir, "test.db"));

    const task = planningRepo.createTask({
      title: "Ship Guided Coach Feature",
      context: "Job",
      estimatedHours: 3,
      preferredWorkSession: 45,
    });
    planningRepo.createConstraint({
      label: "Team Standup",
      startTime: "10:00",
      endTime: "11:00",
    });

    const clarified = await planningCoach.clarifyGoal({
      id: task.id,
      title: task.title,
      context: "Job",
      estimatedHours: 3,
      preferredWorkSession: 45,
    });
    assert.ok(clarified.questions.length >= 2);
    assert.ok(clarified.suggestedSteps.length >= 3);
    assert.ok(["comfortable", "tight", "over_scoped"].includes(clarified.feasibility.status));

    const persistedSteps = planningRepo.replaceTaskSteps(
      task.id,
      clarified.suggestedSteps.map((s) => `${s.title} (~${s.estimated_minutes}m)`)
    );

    const guided = await planningCoach.buildGuidedPlan({
      task,
      steps: persistedSteps.map((s) => ({
        id: s.id,
        title: s.title,
        estimated_minutes: 45,
      })),
      answers: { starting_point: "Clear spec, ready to build" },
      currentHour: 9,
    });
    assert.ok(guided.blocks.length >= 3);
    for (const b of guided.blocks) {
      assert.ok(!(b.startTime < "11:00" && b.endTime > "10:00"));
    }

    const saved = planRepo.savePlan({
      taskId: task.id,
      summary: guided.summary,
      source: guided.source,
      blocks: guided.blocks,
    });
    planRepo.updatePlanBlock(saved.blocks[0].id, { status: "completed" });

    const replanned = await planningCoach.replanRemaining({
      planId: saved.id,
      currentHour: 14,
    });
    assert.strictEqual(replanned.blocks[0].status, "completed");
    assert.ok(replanned.blocks[1].startTime >= "14:00");

    const help = await planningCoach.getStepGuidance({
      task,
      step: replanned.blocks[1],
      blocker: "Stuck on a bug",
    });
    assert.ok(help.starter5Min.length > 10);
    assert.strictEqual(help.microSteps.length, 3);
  } finally {
    keyStore.loadSettings = origLoadSettings;
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
