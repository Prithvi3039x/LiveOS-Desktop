const signatureRepo = require("../database/activityCategoryRepository");
const taskRepository = require("../database/taskRepository");
const keyStore = require("./keyStore");
const { classifyByRules, classifyByTitleHeuristics } = require("./rulesEngine");
const { classifyActivityWithGemini } = require("./geminiGateway");
const { isSensitiveActivity, redactActivity, buildActivitySignature } = require("./redactor");

const SIGNATURE_TTL_HOURS = 24;

function saveSignatureToCache(activity, result) {
  const signature = buildActivitySignature(activity);
  const expiresAt = new Date(Date.now() + SIGNATURE_TTL_HOURS * 60 * 60 * 1000).toISOString();

  signatureRepo.saveSignature({
    signatureHash: signature.hash,
    app: signature.app,
    domain: signature.domain,
    pattern: signature.pattern,
    category: result.category,
    confidence: result.confidence,
    rationale: result.rationale,
    source: result.source,
    expiresAt,
  });
}

function buildLocalFallback(activity, reasonLabel) {
  const heuristic = classifyByTitleHeuristics(activity);
  if (heuristic) {
    return { ...heuristic, sensitive: false };
  }
  return {
    category: "other",
    confidence: 0.4,
    rationale: reasonLabel,
    source: "fallback:local",
    sensitive: false,
  };
}

async function classifyWithCaching(activity = {}) {
  if (isSensitiveActivity(activity)) {
    return {
      category: "other",
      confidence: 1,
      rationale: "Masked locally by privacy blocklist",
      source: "privacy-filter",
      sensitive: true,
    };
  }

  // Check manual user corrections in Tier 2 cache before built-in Tier 1 rules
  const signature = buildActivitySignature(activity);
  const cached = signatureRepo.findSignature(signature.hash);
  if (cached && cached.source === "user") {
    signatureRepo.touchSignature(signature.hash);
    return {
      category: cached.category,
      confidence: cached.confidence,
      rationale: cached.rationale || "Learned from your manual category correction",
      source: `cache:${cached.source}`,
      sensitive: false,
    };
  }

  // Tier 1: Deterministic local rules (0ms, $0)
  const ruleResult = classifyByRules(activity);
  if (ruleResult) {
    return { ...ruleResult, sensitive: false };
  }

  // Tier 2: Local activity_signatures cache (24h TTL)
  if (cached) {
    signatureRepo.touchSignature(signature.hash);
    return {
      category: cached.category,
      confidence: cached.confidence,
      rationale: cached.rationale || "Matched recent local signature cache",
      source: `cache:${cached.source}`,
      sensitive: false,
    };
  }

  // Tier 3: Chrome Built-in AI (Gemini Nano on-device inside browser extension)
  if (activity.nanoClassification && activity.nanoClassification.confidence >= 0.75) {
    const nanoResult = {
      category: activity.nanoClassification.category,
      confidence: activity.nanoClassification.confidence,
      rationale: activity.nanoClassification.rationale,
      source: "chrome:gemini-nano",
      sensitive: false,
    };
    saveSignatureToCache(activity, nanoResult);
    return nanoResult;
  }

  // Skip cloud call cleanly in Strict Local Mode or when Activity classification permission is off
  const settings = keyStore.loadSettings();
  if (settings.aiMode === "local_only" || settings.permissions?.cloudClassification === false) {
    return buildLocalFallback(
      activity,
      "Local classification — cloud activity classification paused"
    );
  }

  // Tier 4: Redacted Google Gemini API classification (only for uncached ambiguous cases)
  const { redacted } = redactActivity(activity);
  const tasks = await taskRepository.getAllTasks();
  const taskTitles = tasks.map((t) => t.title);

  try {
    const aiResult = await classifyActivityWithGemini(redacted, taskTitles);
    saveSignatureToCache(activity, aiResult);
    return { ...aiResult, sensitive: false };
  } catch (err) {
    console.warn("Gemini classify skipped/failed:", err.message);
    return buildLocalFallback(activity, "Local fallback (cloud AI unavailable)");
  }
}

async function getCategory(identifier, title, domain = "") {
  const result = await classifyWithCaching({ app: identifier, title, domain });
  return result.category;
}

module.exports = {
  classifyWithCaching,
  getCategory,
};
