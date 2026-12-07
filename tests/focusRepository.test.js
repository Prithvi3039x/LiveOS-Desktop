const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { initDatabase, closeDatabase } = require("../database/database");
const focusRepository = require("../database/focusRepository");

test("focusRepository manages custom allow/block rules and records daily/total distraction saves", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-focus-repo-"));
  const dbPath = path.join(tmpDir, "test.db");

  try {
    initDatabase(dbPath);

    assert.strictEqual(
      focusRepository.normalizeRulePattern("https://www.Reddit.com/r/ts"),
      "reddit.com"
    );
    assert.strictEqual(focusRepository.normalizeRulePattern("Spotify.exe"), "spotify");
    assert.strictEqual(focusRepository.normalizeRulePattern("a"), "");

    assert.throws(() => focusRepository.upsertFocusRule({ pattern: "x", ruleType: "block" }));
    assert.throws(() =>
      focusRepository.upsertFocusRule({ pattern: "reddit.com", ruleType: "invalid" })
    );

    let rules = focusRepository.upsertFocusRule({
      pattern: "https://www.reddit.com/r/programming",
      ruleType: "block",
    });
    assert.strictEqual(rules.block.length, 1);
    assert.strictEqual(rules.block[0].pattern, "reddit.com");
    assert.strictEqual(rules.allow.length, 0);

    // Moving same pattern from block to allow upserts cleanly without duplicates
    rules = focusRepository.upsertFocusRule({
      pattern: "reddit.com",
      ruleType: "allow",
    });
    assert.strictEqual(rules.block.length, 0);
    assert.strictEqual(rules.allow.length, 1);

    const ruleId = rules.allow[0].id;
    rules = focusRepository.deleteFocusRule(ruleId);
    assert.strictEqual(rules.allow.length, 0);

    // Saves recorded today vs yesterday
    const yesterday = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    focusRepository.recordFocusSave({
      targetKey: "domain:instagram.com",
      targetLabel: "Instagram",
      actionType: "close_tab",
      createdAt: yesterday,
    });
    focusRepository.recordFocusSave({
      targetKey: "domain:youtube.com#shorts",
      targetLabel: "YouTube Shorts",
      actionType: "self_corrected",
    });

    const stats = focusRepository.getFocusSaveStats();
    assert.strictEqual(stats.savesToday, 1);
    assert.strictEqual(stats.savesTotal, 2);
  } finally {
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
