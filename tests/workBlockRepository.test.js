const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { initDatabase, closeDatabase } = require("../database/database");
const planningRepo = require("../database/planningRepository");
const workBlockRepo = require("../database/workBlockRepository");

test("workBlockRepository upserts rolling blocks, updates summaries, and links goals", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-wb-repo-"));
  try {
    initDatabase(path.join(tmpDir, "test.db"));
    const task = planningRepo.createTask({ title: "Refactor Database Layer" });

    const created = workBlockRepo.upsertWorkBlock({
      dominantCategory: "development",
      apps: ["Visual Studio Code"],
      startTime: "2026-12-06T09:00:00.000Z",
      endTime: "2026-12-06T09:15:00.000Z",
      totalDuration: 900,
      interruptionCount: 0,
    });
    assert.strictEqual(created.totalDuration, 900);

    // Extending same startTime updates existing rolling block in place
    const extended = workBlockRepo.upsertWorkBlock({
      dominantCategory: "development",
      apps: ["Visual Studio Code", "Chrome"],
      startTime: "2026-12-06T09:00:00.000Z",
      endTime: "2026-12-06T09:25:00.000Z",
      totalDuration: 1500,
      interruptionCount: 1,
    });
    assert.strictEqual(extended.id, created.id);
    assert.strictEqual(extended.totalDuration, 1500);

    workBlockRepo.updateWorkBlockSummary(extended.id, "25m coding & docs");
    workBlockRepo.assignTaskToWorkBlock(extended.id, task.id);

    const list = workBlockRepo.getWorkBlocks(10);
    assert.strictEqual(list.length, 1);
    assert.strictEqual(list[0].summary, "25m coding & docs");
    assert.strictEqual(list[0].taskId, task.id);
    assert.strictEqual(list[0].taskTitle, "Refactor Database Layer");
  } finally {
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
