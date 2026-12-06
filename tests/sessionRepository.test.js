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
