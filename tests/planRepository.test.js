const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { initDatabase, closeDatabase } = require("../database/database");
const planningRepo = require("../database/planningRepository");
const planRepo = require("../database/planRepository");

test("planRepository persists plans, syncs completed steps, tracks block seconds, and replaces pending blocks", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-plan-repo-"));
  try {
    initDatabase(path.join(tmpDir, "test.db"));
    const task = planningRepo.createTask({ title: "Execute Guided Roadmap" });
    const steps = planningRepo.replaceTaskSteps(task.id, [
      "Draft outline (~30m)",
      "Implement feature (~60m)",
    ]);

    const p1 = planRepo.savePlan({
      taskId: task.id,
      summary: "Initial plan",
      source: "local",
      blocks: [
        {
          taskId: task.id,
          stepId: steps[0].id,
          title: "Draft outline",
          startTime: "09:00",
          endTime: "09:30",
        },
        {
          taskId: task.id,
          stepId: steps[1].id,
          title: "Implement feature",
          startTime: "09:45",
          endTime: "10:45",
        },
      ],
    });
    assert.strictEqual(p1.status, "active");
    assert.strictEqual(p1.blocks.length, 2);

    const started = planRepo.updatePlanBlock(p1.blocks[0].id, { status: "in_progress" });
    assert.strictEqual(started.blocks[0].status, "in_progress");

    const updatedBlock = planRepo.incrementBlockSeconds(p1.blocks[0].id, 120);
    assert.strictEqual(updatedBlock.actualSeconds, 120);

    const finished = planRepo.updatePlanBlock(p1.blocks[0].id, { status: "completed" });
    assert.strictEqual(finished.blocks[0].status, "completed");
    assert.strictEqual(planningRepo.getTaskSteps(task.id)[0].completed, true);

    const replanned = planRepo.replacePendingBlocks(
      p1.id,
      [
        {
          taskId: task.id,
          stepId: steps[1].id,
          title: "Implement feature",
          startTime: "14:00",
          endTime: "15:00",
        },
      ],
      { summary: "Replanned afternoon", source: "local" }
    );
    assert.strictEqual(replanned.blocks.length, 2);
    assert.strictEqual(replanned.blocks[0].status, "completed");
    assert.strictEqual(replanned.blocks[1].startTime, "14:00");

    assert.strictEqual(planRepo.archivePlan(p1.id), true);
    assert.strictEqual(planRepo.getActivePlan(), null);
  } finally {
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
