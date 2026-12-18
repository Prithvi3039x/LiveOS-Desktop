const sessionRepository = require("../database/sessionRepository");
const taskRepository = require("../database/taskRepository");
const proposalRepository = require("../database/proposalRepository");
const workBlockRepository = require("../database/workBlockRepository");
const taskSessionBuilder = require("./taskSessionBuilder");
const geminiGateway = require("./geminiGateway");
const keyStore = require("./keyStore");
const { isSensitiveActivity, redactActivity } = require("./redactor");

const MIN_BLOCK_SECONDS_FOR_AI = 60;
const QUEUE_DEBOUNCE_MS = 5000;

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "into",
  "that",
  "this",
  "your",
  "you",
  "are",
  "was",
  "were",
  "have",
  "has",
  "will",
  "work",
  "task",
  "goal",
  "session",
  "window",
  "chrome",
  "page",
]);

const pendingSessions = [];
let isProcessing = false;
let debounceTimer = null;

function tokenize(text = "") {
  return String(text || "")
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
}

function buildLocalWorkBlockSummary(block) {
  const totalSec = Math.max(60, Math.round(Number(block.totalDuration || 0)));
  const totalMins = Math.round(totalSec / 60);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  const durationLabel = hours > 0 ? `${hours}h ${mins}m` : `${totalMins}m`;

  const apps = (block.apps || []).filter(Boolean).slice(0, 3);
  const appsLabel = apps.length > 0 ? apps.join(", ") : "desktop activity";
  const interruptions = (block.interruptions || []).length;
  const interruptionSuffix =
    interruptions > 0 ? ` · ${interruptions} interruption${interruptions === 1 ? "" : "s"}` : "";

  return `${durationLabel} in ${appsLabel} (${block.dominantCategory || "other"}${interruptionSuffix})`;
}

function findLocalTaskMatch(block, tasks = []) {
  if (!tasks.length) return { best: null, maxScore: 0 };

  const sampleText = (block.activities || [])
    .slice(0, 10)
    .map((act) => {
      const { redacted } = redactActivity(act);
      return `${redacted.app} ${redacted.domain || ""} ${redacted.title}`;
    })
    .join(" ");

  const blockTokens = new Set([...tokenize(sampleText), ...tokenize((block.apps || []).join(" "))]);
  const normalizedBlockText = sampleText.toLowerCase();

  let best = null;
  let maxScore = 0;

  for (const task of tasks) {
    const titleLower = String(task.title || "")
      .trim()
      .toLowerCase();
    const taskTokens = [...new Set(tokenize(`${task.title || ""} ${task.expectedOutcome || ""}`))];
    if (taskTokens.length === 0) continue;

    let overlapCount = 0;
    const matchedWords = [];
    for (const token of taskTokens) {
      if (blockTokens.has(token)) {
        overlapCount += 1;
        matchedWords.push(token);
      }
    }

    const tokenRatio = overlapCount / taskTokens.length;
    const phraseBonus =
      titleLower.length >= 6 && normalizedBlockText.includes(titleLower) ? 0.35 : 0;
    const multiMatchBonus = overlapCount >= 2 ? 0.2 : 0;
    const score = Math.min(0.95, tokenRatio * 0.75 + phraseBonus + multiMatchBonus);

    if (score > maxScore) {
      maxScore = score;
      if (score >= 0.78 && overlapCount >= 2) {
        best = {
          taskId: task.id,
          confidence: Number(score.toFixed(2)),
          evidence: `Matched local keywords (${matchedWords.slice(0, 4).join(", ")})`,
          model: "local:matcher",
        };
      }
    }
  }

  return { best, maxScore };
}

function enqueueSession(session) {
  if (!session || !session.id) return;
  if (isSensitiveActivity(session)) return;
  pendingSessions.push(session);

  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    processQueue();
  }, QUEUE_DEBOUNCE_MS);
}

async function processWorkBlockForProposals(block, tasks) {
  if (!block || (block.totalDuration || 0) < MIN_BLOCK_SECONDS_FOR_AI) {
    return null;
  }

  const savedBlock = workBlockRepository.upsertWorkBlock({
    dominantCategory: block.dominantCategory,
    apps: block.apps,
    startTime: block.startTime,
    endTime: block.endTime,
    totalDuration: block.totalDuration,
    interruptionCount: (block.interruptions || []).length,
    sessionIds: block.sessionIds || [],
  });

  if (block.sessionIds && block.sessionIds.length > 0) {
    sessionRepository.linkSessionsToWorkBlock(block.sessionIds, savedBlock.id);
  }

  // Deterministic local summary avoids spending an API call on every block
  const localSummary = buildLocalWorkBlockSummary(block);
  if (!savedBlock.summary || savedBlock.summary !== localSummary) {
    workBlockRepository.updateWorkBlockSummary(savedBlock.id, localSummary);
  }

  if (!tasks.length || savedBlock.taskId) return savedBlock;
  if (proposalRepository.hasProposalsForWorkBlock(savedBlock.id)) {
    return savedBlock;
  }

  // Tier 1: High-confidence local keyword match (0ms, $0)
  const { best: localMatch, maxScore } = findLocalTaskMatch(block, tasks);
  if (localMatch) {
    proposalRepository.createProposalIfNew({
      workBlockId: savedBlock.id,
      sessionId: block.sessionIds?.[0] ?? null,
      proposedTaskId: localMatch.taskId,
      confidence: localMatch.confidence,
      evidence: localMatch.evidence,
      model: localMatch.model,
    });
    return savedBlock;
  }

  // Skip cloud task matching for distraction noise, Strict Local Mode, or disabled permission
  const settings = keyStore.loadSettings();
  if (settings.aiMode === "local_only" || settings.permissions?.cloudTaskMatching === false) {
    return savedBlock;
  }
  if (block.dominantCategory === "entertainment" && maxScore === 0) {
    return savedBlock;
  }

  // Tier 2 (Hybrid): Redacted Gemini function calling for semantic matching
  try {
    const proposals = await geminiGateway.proposeTaskMatchWithGemini(block, tasks);
    for (const proposal of proposals) {
      proposalRepository.createProposalIfNew({
        workBlockId: savedBlock.id,
        sessionId: block.sessionIds?.[0] ?? null,
        proposedTaskId: proposal.taskId,
        confidence: proposal.confidence,
        evidence: proposal.evidence,
        model: proposal.model,
      });
    }
  } catch (err) {
    console.warn("Gemini task-match proposal skipped:", err.message);
  }

  return savedBlock;
}

async function processQueue() {
  if (isProcessing || pendingSessions.length === 0) return;
  isProcessing = true;

  try {
    const batch = pendingSessions.splice(0, pendingSessions.length);
    const recentUnlinked = sessionRepository.getRecentUnlinkedSessions(25);
    const combinedMap = new Map();

    for (const s of [...recentUnlinked, ...batch]) {
      if (s && s.id && !isSensitiveActivity(s)) {
        combinedMap.set(s.id, s);
      }
    }

    const combined = [...combinedMap.values()];
    if (!combined.length) return;

    const blocks = taskSessionBuilder.buildSessions(combined);
    const tasks = await taskRepository.getAllTasks();

    for (const block of blocks) {
      await processWorkBlockForProposals(block, tasks);
    }
  } catch (err) {
    console.error("Task matcher queue failed:", err.message);
  } finally {
    isProcessing = false;
    if (pendingSessions.length > 0) {
      processQueue();
    }
  }
}

async function rebuildWorkBlocksAndPropose() {
  if (isProcessing) return { skipped: true };
  isProcessing = true;

  try {
    const sessions = sessionRepository.getSessions(100);
    const safeSessions = sessions.filter(
      (s) =>
        s.classificationSource !== "privacy-filter" &&
        s.title !== "Private activity (masked)" &&
        !isSensitiveActivity(s)
    );
    const blocks = taskSessionBuilder.buildSessions(safeSessions);
    const tasks = await taskRepository.getAllTasks();

    let createdBlocks = 0;
    for (const block of blocks) {
      const saved = await processWorkBlockForProposals(block, tasks);
      if (saved) createdBlocks += 1;
    }

    return {
      skipped: false,
      blocksProcessed: createdBlocks,
      pendingProposals: proposalRepository.getProposals("pending").length,
    };
  } finally {
    isProcessing = false;
    if (pendingSessions.length > 0) {
      processQueue();
    }
  }
}

async function retryUnmatchedSessions() {
  return rebuildWorkBlocksAndPropose();
}

module.exports = {
  enqueueSession,
  rebuildWorkBlocksAndPropose,
  retryUnmatchedSessions,
  buildLocalWorkBlockSummary,
  findLocalTaskMatch,
  processWorkBlockForProposals,
};
