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

    // Extend active pending block safely around a constraint
    planningRepo.createConstraint({
      label: "Evening Break",
      startTime: "15:20",
      endTime: "15:40",
    });
    const shiftSeed = planRepo.savePlan({
      taskId: task.id,
      summary: "Shift test",
      source: "local",
      blocks: [
        {
          taskId: task.id,
          title: "Done Step",
          status: "completed",
          startTime: "14:00",
          endTime: "14:30",
        },
        {
          taskId: task.id,
          title: "Active Step",
          status: "in_progress",
          startTime: "14:30",
          endTime: "15:00",
        },
        {
          taskId: task.id,
          title: "Final Step",
          status: "pending",
          startTime: "15:05",
          endTime: "15:25",
        },
      ],
    });
    const extended = planningCoach.extendBlockAndReschedule({
      blockId: shiftSeed.blocks[1].id,
      extendMinutes: 15,
      nowMinutes: 15 * 60,
    });
    assert.strictEqual(extended.shiftedCount, 1);
    assert.strictEqual(extended.plan.blocks[0].startTime, "14:00");
    assert.strictEqual(extended.plan.blocks[1].endTime, "15:15");
    assert.strictEqual(extended.plan.blocks[2].startTime, "15:40");
    assert.strictEqual(extended.plan.blocks[2].endTime, "16:00");
  } finally {
    keyStore.loadSettings = origLoadSettings;
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("planningCoach.replanRemaining preserves blocks omitted beyond Gemini slice and keeps in_progress state", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-coach-slice-"));
  const geminiGateway = require("../ai/geminiGateway");
  const origReplan = geminiGateway.replanRemainingWithGemini;

  try {
    initDatabase(path.join(tmpDir, "test.db"));
    const task = planningRepo.createTask({ title: "Large 12-block sprint" });
    const blocks = Array.from({ length: 12 }, (_, idx) => ({
      taskId: task.id,
      title: `Sprint Block ${idx + 1}`,
      startTime: `${String(8 + idx).padStart(2, "0")}:00`,
      endTime: `${String(8 + idx).padStart(2, "0")}:30`,
      status: idx === 0 ? "in_progress" : "pending",
    }));
    const saved = planRepo.savePlan({
      taskId: task.id,
      summary: "12 blocks",
      source: "local",
      blocks,
    });
    planRepo.incrementBlockSeconds(saved.blocks[0].id, 420);

    // Simulate Gemini returning only the first 2 blocks
    geminiGateway.replanRemainingWithGemini = async () => ({
      summary: "Partial AI replan",
      source: "gemini:test",
      blocks: [
        {
          task_id: task.id,
          title: "Sprint Block 1",
          start_time: "13:00",
          end_time: "13:30",
          energy_match: "High",
          reason: "Continue active block",
        },
        {
          task_id: task.id,
          title: "Sprint Block 2",
          start_time: "13:40",
          end_time: "14:10",
          energy_match: "Medium",
          reason: "Next block",
        },
      ],
    });

    const replanned = await planningCoach.replanRemaining({ planId: saved.id, currentHour: 13 });
    assert.strictEqual(replanned.blocks.length, 12);
    assert.strictEqual(replanned.blocks[0].status, "in_progress");
    assert.strictEqual(replanned.blocks[0].actualSeconds, 420);
    assert.strictEqual(replanned.blocks[11].title, "Sprint Block 12");
    assert.strictEqual(replanned.blocks[11].status, "pending");
  } finally {
    geminiGateway.replanRemainingWithGemini = origReplan;
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
