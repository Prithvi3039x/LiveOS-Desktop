const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { initDatabase, closeDatabase } = require("../database/database");
const sessionRepository = require("../database/sessionRepository");
const { classifyActivity } = require("../ai/categorizer");
const keyStore = require("../ai/keyStore");

test("categorizer pipeline integrates session persistence, user correction learning, and cache hits", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-pipeline-"));
  const origLoadSettings = keyStore.loadSettings;
  keyStore.loadSettings = () => ({
    aiMode: "local_only",
    permissions: { cloudClassification: false },
  });

  try {
    initDatabase(path.join(tmpDir, "test.db"));

    const now = Date.now();
    const firstPass = await classifyActivity(
      "Google Chrome",
      "r/MachineLearning Benchmark Paper",
      "reddit.com"
    );
    assert.strictEqual(firstPass.category, "research");

    const saved = sessionRepository.saveSession({
      app: "Google Chrome",
      domain: "reddit.com",
      title: "reddit.com - AI Weekly Discussion",
      category: "entertainment",
      confidence: 0.65,
      rationale: "Initial fallback",
      classificationSource: "fallback:local",
      startTime: new Date(now).toISOString(),
      endTime: new Date(now + 300_000).toISOString(),
      duration: 300,
    });

    const corrected = sessionRepository.correctSessionCategory(saved.id, "research");
    assert.strictEqual(corrected.category, "research");
    assert.strictEqual(corrected.classificationSource, "user-correction");

    const learnedHit = await classifyActivity({
      app: "Google Chrome",
      domain: "reddit.com",
      title: "reddit.com - AI Weekly Discussion",
    });
    assert.strictEqual(learnedHit.category, "research");
    assert.strictEqual(learnedHit.source, "cache:user");
  } finally {
    keyStore.loadSettings = origLoadSettings;
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
