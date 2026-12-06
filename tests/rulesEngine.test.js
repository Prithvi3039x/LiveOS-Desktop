const test = require("node:test");
const assert = require("node:assert/strict");

const {
  VALID_CATEGORIES,
  classifyByRules,
  classifyByTitleHeuristics,
} = require("../ai/rulesEngine");

test("rulesEngine classifies deterministic apps/domains while deferring ambiguous browsers", () => {
  assert.strictEqual(VALID_CATEGORIES.length, 7);

  assert.strictEqual(
    classifyByRules({ app: "Visual Studio Code", title: "index.ts" }).category,
    "development"
  );
  assert.strictEqual(
    classifyByRules({ app: "Chrome", domain: "github.com", title: "LiveOS PR" }).category,
    "development"
  );
  assert.strictEqual(
    classifyByRules({ app: "Chrome", domain: "coursera.org", title: "ML Week 2" }).category,
    "education"
  );
  assert.strictEqual(
    classifyByRules({ app: "Chrome", domain: "arxiv.org", title: "Attention Paper" }).category,
    "research"
  );
  assert.strictEqual(
    classifyByRules({ app: "Chrome", domain: "figma.com", title: "Onboarding Flow" }).category,
    "productivity"
  );
  assert.strictEqual(
    classifyByRules({ app: "Chrome", domain: "slack.com", title: "#general" }).category,
    "communication"
  );
  assert.strictEqual(
    classifyByRules({ app: "Chrome", domain: "netflix.com", title: "Show" }).category,
    "entertainment"
  );

  // Ambiguous domains like youtube.com are intentionally deferred to Cache / Gemini Nano / Flash
  assert.strictEqual(
    classifyByRules({ app: "Chrome", domain: "youtube.com", title: "System Design Lecture" }),
    null
  );
});

test("classifyByTitleHeuristics resolves entertainment, research, and technical tutorials offline", () => {
  assert.strictEqual(
    classifyByTitleHeuristics({ domain: "youtube.com", title: "Dijkstra Algorithm Lecture" })
      .category,
    "education"
  );
  assert.strictEqual(
    classifyByTitleHeuristics({ domain: "reddit.com", title: "New Transformer Benchmark Paper" })
      .category,
    "research"
  );
  assert.strictEqual(
    classifyByTitleHeuristics({ domain: "youtube.com", title: "Funny Cat #shorts" }).category,
    "entertainment"
  );
  assert.strictEqual(
    classifyByTitleHeuristics({ domain: "example.com", title: "Home Page" }),
    null
  );
});
