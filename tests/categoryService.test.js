const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { initDatabase, closeDatabase } = require("../database/database");
const { classifyWithCaching } = require("../ai/categoryService");
const { classifyActivity } = require("../ai/categorizer");
const keyStore = require("../ai/keyStore");

test("categoryService routes privacy blocklist, rules, Gemini Nano, signature cache, and local fallbacks", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-cat-service-"));
  const origLoadSettings = keyStore.loadSettings;
  keyStore.loadSettings = () => ({
    aiMode: "local_only",
    permissions: { cloudClassification: false },
  });

  try {
    initDatabase(path.join(tmpDir, "test.db"));

    // Tier 0: Privacy blocklist
    const blocked = await classifyWithCaching({ app: "1Password", title: "Master Vault" });
    assert.strictEqual(blocked.source, "privacy-filter");
    assert.strictEqual(blocked.sensitive, true);

    // Tier 1: Deterministic rules
    const ruleHit = await classifyActivity("Visual Studio Code", "App.tsx");
    assert.strictEqual(ruleHit.category, "development");
    assert.strictEqual(ruleHit.source, "rule");

    // Tier 3: Chrome Gemini Nano enrichment gets persisted into Tier 2 cache
    const nanoRes = await classifyWithCaching({
      app: "Chrome",
      domain: "reddit.com",
      title: "Architecture Discussion",
      nanoClassification: {
        category: "research",
        confidence: 0.88,
        rationale: "On-device engineering discussion",
      },
    });
    assert.strictEqual(nanoRes.category, "research");
    assert.strictEqual(nanoRes.source, "chrome:gemini-nano");

    // Subsequent call hits SQLite cache directly
    const cachedHit = await classifyWithCaching({
      app: "Chrome",
      domain: "reddit.com",
      title: "Architecture Discussion",
    });
    assert.strictEqual(cachedHit.category, "research");
    assert.strictEqual(cachedHit.source, "cache:chrome:gemini-nano");

    // Tier 4 fallback in Strict Local Mode uses title heuristics cleanly
    const fallback = await classifyWithCaching({
      app: "Chrome",
      domain: "youtube.com",
      title: "Systems Programming Tutorial",
    });
    assert.strictEqual(fallback.category, "education");
    assert.strictEqual(fallback.source, "local:heuristic");

    // Manual user correction overrides even deterministic Tier 1 rules (e.g. VS Code)
    const sessionRepo = require("../database/sessionRepository");
    const savedVscode = sessionRepo.saveSession({
      app: "Visual Studio Code",
      title: "study notes",
      domain: "",
      category: "development",
      confidence: 0.9,
      rationale: "IDE",
      classificationSource: "rule",
      startTime: new Date().toISOString(),
      endTime: new Date().toISOString(),
      duration: 60,
    });
    sessionRepo.correctSessionCategory(savedVscode.id, "education");
    const correctedHit = await classifyWithCaching({
      app: "Visual Studio Code",
      title: "study notes",
      domain: "",
    });
    assert.strictEqual(correctedHit.category, "education");
    assert.strictEqual(correctedHit.source, "cache:user");
  } finally {
    keyStore.loadSettings = origLoadSettings;
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
