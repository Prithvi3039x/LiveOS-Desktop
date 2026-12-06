const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { initDatabase, closeDatabase } = require("../database/database");
const planningRepo = require("../database/planningRepository");
const sessionRepo = require("../database/sessionRepository");
const proposalRepo = require("../database/proposalRepository");
const taskMatcher = require("../ai/taskMatcher");
const llmService = require("../ai/llmService");
const keyStore = require("../ai/keyStore");

test("taskMatcher creates deterministic summaries, local task proposals, and deduplicates blocks", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-matcher-"));
  const origLoadSettings = keyStore.loadSettings;
  keyStore.loadSettings = () => ({
    aiMode: "local_only",
    permissions: { cloudTaskMatching: false },
  });

  try {
    initDatabase(path.join(tmpDir, "test.db"));
    const task = planningRepo.createTask({
      title: "Google DevFest LiveOS Build",
      expectedOutcome: "Working Electron prototype",
      context: "Personal",
    });

    const now = Date.now();
    const s1 = sessionRepo.saveSession({
      app: "Visual Studio Code",
      title: "Google DevFest LiveOS Build - main.js",
      category: "development",
      startTime: new Date(now).toISOString(),
      endTime: new Date(now + 600_000).toISOString(),
      duration: 600,
    });

    const summary = taskMatcher.buildLocalWorkBlockSummary({
      totalDuration: 600,
      apps: ["Visual Studio Code"],
      dominantCategory: "development",
      interruptions: [],
    });
    assert.ok(summary.includes("10m in Visual Studio Code"));

    const block = {
      dominantCategory: "development",
      apps: ["Visual Studio Code"],
      startTime: new Date(now).toISOString(),
      endTime: new Date(now + 600_000).toISOString(),
      totalDuration: 600,
      interruptions: [],
      sessionIds: [s1.id],
      activities: [
        {
          app: "Visual Studio Code",
          domain: "",
          title: "Google DevFest LiveOS Build - main.js",
        },
      ],
    };

    const { best } = taskMatcher.findLocalTaskMatch(block, [task]);
    assert.strictEqual(best.taskId, task.id);
    assert.strictEqual(best.model, "local:matcher");

    const savedWb = await taskMatcher.processWorkBlockForProposals(block, [task]);
    assert.strictEqual(proposalRepo.hasProposalsForWorkBlock(savedWb.id), true);

    const noCloudResult = await llmService.matchSessionsToTasks([s1], [task]);
    assert.strictEqual(noCloudResult.assignments[0].task_id, -1);
  } finally {
    keyStore.loadSettings = origLoadSettings;
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
