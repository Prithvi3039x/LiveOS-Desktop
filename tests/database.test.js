const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { initDatabase, getDb, getDbPath, closeDatabase } = require("../database/database");

test("initDatabase creates schema tables, indexes, and is idempotent", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-db-test-"));
  const dbPath = path.join(tmpDir, "test.db");

  try {
    const db = initDatabase(dbPath);
    assert.strictEqual(getDb(), db);
    assert.strictEqual(getDbPath(), dbPath);

    const tables = db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
      .all()
      .map((r) => r.name);

    const expectedTables = [
      "activity_categories",
      "activity_signatures",
      "ai_privacy_ledger",
      "constraints",
      "corrections",
      "energy_preferences",
      "focus_rules",
      "focus_saves",
      "plan_blocks",
      "plans",
      "sessions",
      "task_proposals",
      "task_steps",
      "tasks",
      "work_blocks",
    ];
    for (const table of expectedTables) {
      assert.ok(tables.includes(table), `Missing table: ${table}`);
    }

    const indexes = db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'index'`)
      .all()
      .map((r) => r.name);
    assert.ok(indexes.includes("idx_sessions_start_time"));
    assert.ok(indexes.includes("idx_plan_blocks_plan_id"));
    assert.ok(indexes.includes("idx_focus_saves_created_at"));
    assert.ok(indexes.includes("idx_constraints_source"));
    assert.ok(indexes.includes("idx_constraints_event_date"));

    // Calling initDatabase again returns existing connection cleanly
    assert.strictEqual(initDatabase(dbPath), db);
  } finally {
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
