const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { initDatabase, closeDatabase } = require("../database/database");
const sessionRepo = require("../database/sessionRepository");
const signatureRepo = require("../database/activityCategoryRepository");
const { buildActivitySignature } = require("../ai/redactor");

test("sessionRepository saves checkpoints, computes analytics, and persists corrections", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-session-repo-"));
  try {
    const db = initDatabase(path.join(tmpDir, "test.db"));
    const taskRes = db
      .prepare(`INSERT INTO tasks (title, context) VALUES (?, ?)`)
      .run("Ship Milestone", "Job");
    const taskId = Number(taskRes.lastInsertRowid);

    const base = new Date();
    base.setHours(9, 0, 0, 0);
    const t0 = base.toISOString();
    const t1 = new Date(base.getTime() + 600_000).toISOString();
    const t2 = new Date(base.getTime() + 630_000).toISOString();
    const t3 = new Date(base.getTime() + 750_000).toISOString();

    const s1 = sessionRepo.saveSession({
      app: "Visual Studio Code",
      title: "sessionRepository.js",
      domain: "",
      category: "development",
      confidence: 0.95,
      rationale: "IDE rule",
      classificationSource: "rule",
      startTime: t0,
      endTime: t1,
      duration: 600,
    });
    assert.ok(s1.id > 0);

    sessionRepo.updateSessionCheckpoint(s1.id, {
      endTime: t1,
      duration: 650,
    });

    const s2 = sessionRepo.saveSession({
      app: "YouTube",
      title: "Architecture Tutorial",
      domain: "youtube.com",
      category: "entertainment",
      confidence: 0.6,
      rationale: "Default media",
      classificationSource: "gemini:gemini-3.5-flash-lite",
      startTime: t2,
      endTime: t3,
      duration: 120,
    });

    sessionRepo.assignTask(s1.id, taskId);
    const trackedMap = sessionRepo.getTaskTrackedSeconds();
    assert.strictEqual(trackedMap[taskId], 650);

    const corrected = sessionRepo.correctSessionCategory(s2.id, "education");
    assert.strictEqual(corrected.category, "education");
    assert.strictEqual(corrected.classificationSource, "user-correction");

    const sig = buildActivitySignature({
      app: "YouTube",
      domain: "youtube.com",
      title: "Architecture Tutorial",
    });
    const learned = signatureRepo.findSignature(sig.hash);
    assert.strictEqual(learned.category, "education");
    assert.strictEqual(learned.source, "user");

    const analytics = sessionRepo.getActivityAnalytics(1);
    assert.strictEqual(analytics.totals.totalTrackedSeconds, 770);
    assert.strictEqual(analytics.totals.productiveSeconds, 770);
    assert.strictEqual(analytics.totals.contextSwitches, 1);
    assert.strictEqual(analytics.totals.longestFocusStreakSeconds, 770);
  } finally {
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("sessionRepository aggregates Goal effort from both sessions and guided plan blocks", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-effort-agg-"));
  try {
    initDatabase(path.join(tmpDir, "test.db"));
    const planningRepo = require("../database/planningRepository");
    const planRepo = require("../database/planRepository");

    const task = planningRepo.createTask({ title: "Add a new feature" });
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(10, 0, 0, 0);

    // 1) Yesterday session linked directly to task (600s)
    sessionRepo.saveSession({
      app: "VS Code",
      title: "yesterday work",
      domain: "",
      category: "development",
      confidence: 1,
      rationale: "Rule",
      classificationSource: "rule",
      startTime: yesterday.toISOString(),
      endTime: new Date(yesterday.getTime() + 600_000).toISOString(),
      duration: 600,
      task_id: task.id,
    });

    // 2) Today Guided Plan blocks tracked 385s + 99s = 484s without matching sessions yet
    const plan = planRepo.savePlan({
      taskId: task.id,
      summary: "Today guided execution",
      source: "local",
      blocks: [
        {
          taskId: task.id,
          title: "Step 1",
          startTime: "19:00",
          endTime: "19:20",
          actualSeconds: 385,
        },
        {
          taskId: null, // Inherits task via plans.task_id
          title: "Step 2",
          startTime: "19:20",
          endTime: "19:25",
          actualSeconds: 99,
        },
      ],
    });
    assert.ok(plan.id > 0);

    let totals = sessionRepo.getTaskTrackedSeconds();
    assert.strictEqual(totals[task.id], 600 + 484);

    // 3) Same-day matched session larger than plan block deduplicates today's bucket via max
    const today = new Date();
    today.setHours(19, 0, 0, 0);
    sessionRepo.saveSession({
      app: "VS Code",
      title: "today matched",
      domain: "",
      category: "development",
      confidence: 1,
      rationale: "Rule",
      classificationSource: "rule",
      startTime: today.toISOString(),
      endTime: new Date(today.getTime() + 700_000).toISOString(),
      duration: 700,
      task_id: task.id,
    });

    totals = sessionRepo.getTaskTrackedSeconds();
    assert.strictEqual(totals[task.id], 600 + 700);
  } finally {
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("sessionRepository does not double-count effort on a carried-over plan worked on the next day", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-effort-carry-"));
  try {
    initDatabase(path.join(tmpDir, "test.db"));
    const planningRepo = require("../database/planningRepository");
    const planRepo = require("../database/planRepository");

    const task = planningRepo.createTask({ title: "Cross-day sprint" });
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yKey = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, "0")}-${String(yesterday.getDate()).padStart(2, "0")}`;

    // Plan created yesterday, worked on today (updated_at defaults to today UTC)
    const plan = planRepo.savePlan({
      planDate: yKey,
      taskId: task.id,
      summary: "Yesterday plan continued today",
      source: "local",
      blocks: [
        {
          taskId: task.id,
          title: "Step A",
          startTime: "10:00",
          endTime: "10:30",
          actualSeconds: 600,
        },
      ],
    });
    assert.ok(plan.id > 0);

    const today = new Date();
    today.setHours(10, 0, 0, 0);
    sessionRepo.saveSession({
      app: "VS Code",
      title: "continuing yesterday plan",
      domain: "",
      category: "development",
      confidence: 1,
      rationale: "Rule",
      classificationSource: "rule",
      startTime: today.toISOString(),
      endTime: new Date(today.getTime() + 600_000).toISOString(),
      duration: 600,
      task_id: task.id,
    });

    const totals = sessionRepo.getTaskTrackedSeconds();
    assert.strictEqual(totals[task.id], 600);
  } finally {
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
