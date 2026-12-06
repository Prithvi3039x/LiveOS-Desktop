const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { initDatabase, closeDatabase } = require("../database/database");
const planningRepo = require("../database/planningRepository");
const sessionRepo = require("../database/sessionRepository");
const workBlockRepo = require("../database/workBlockRepository");
const proposalRepo = require("../database/proposalRepository");

test("proposalRepository deduplicates proposals and applies accepted links transactionally", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-proposal-repo-"));
  try {
    initDatabase(path.join(tmpDir, "test.db"));
    const task = planningRepo.createTask({ title: "Finalize Proposal Tests" });

    const s1 = sessionRepo.saveSession({
      app: "Code",
      title: "proposalRepository.test.js",
      category: "development",
      startTime: "2026-12-06T09:00:00.000Z",
      endTime: "2026-12-06T09:10:00.000Z",
      duration: 600,
    });
    const wb = workBlockRepo.upsertWorkBlock({
      dominantCategory: "development",
      apps: ["Code"],
      startTime: "2026-12-06T09:00:00.000Z",
      endTime: "2026-12-06T09:10:00.000Z",
      totalDuration: 600,
    });
    sessionRepo.linkSessionsToWorkBlock([s1.id], wb.id);

    const p1 = proposalRepo.createProposalIfNew({
      workBlockId: wb.id,
      sessionId: s1.id,
      proposedTaskId: task.id,
      confidence: 0.91,
      evidence: "Matched proposal tests in Code",
      model: "gemini:gemini-3.5-flash-lite",
    });
    const pDup = proposalRepo.createProposalIfNew({
      workBlockId: wb.id,
      sessionId: s1.id,
      proposedTaskId: task.id,
      confidence: 0.91,
      evidence: "Duplicate should return existing ID",
      model: "gemini:gemini-3.5-flash-lite",
    });
    assert.strictEqual(pDup.id, p1.id);
    assert.strictEqual(proposalRepo.hasProposalsForWorkBlock(wb.id), true);

    const resolved = proposalRepo.resolveProposal(p1.id, "accepted");
    assert.strictEqual(resolved.status, "accepted");
    assert.strictEqual(sessionRepo.getTaskTrackedSeconds()[task.id], 600);
    assert.strictEqual(workBlockRepo.getWorkBlocks(5)[0].taskId, task.id);
  } finally {
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
