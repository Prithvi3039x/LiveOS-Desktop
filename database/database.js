const { DatabaseSync } = require("node:sqlite");
const fs = require("fs");
const path = require("path");

let dbInstance = null;
let currentDbPath = null;

function resolveDbPath() {
  try {
    const { app } = require("electron");
    if (app && typeof app.getPath === "function") {
      const userDataDir = app.getPath("userData");
      if (!fs.existsSync(userDataDir)) {
        fs.mkdirSync(userDataDir, { recursive: true });
      }
      return path.join(userDataDir, "liveos.db");
    }
  } catch {
    // Fallback for standalone Node scripts/tests
  }

  const localDir = path.join(__dirname, "..", ".local-data");
  if (!fs.existsSync(localDir)) {
    fs.mkdirSync(localDir, { recursive: true });
  }
  return path.join(localDir, "liveos.db");
}

function ensureColumn(db, tableName, columnName, columnDef) {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all();
  const exists = columns.some((c) => c.name === columnName);
  if (!exists) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef}`);
  }
}

function runMigrations(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      app TEXT NOT NULL,
      title TEXT,
      domain TEXT,
      category TEXT,
      confidence REAL DEFAULT 1.0,
      rationale TEXT,
      classificationSource TEXT,
      startTime TEXT NOT NULL,
      endTime TEXT NOT NULL,
      duration INTEGER DEFAULT 0,
      task_id INTEGER,
      work_block_id INTEGER
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      deadline TEXT,
      expectedOutcome TEXT,
      estimatedHours REAL,
      priority TEXT,
      difficulty TEXT,
      canBeSplit INTEGER DEFAULT 1,
      preferredWorkSession INTEGER,
      context TEXT,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS task_steps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      taskId INTEGER NOT NULL,
      title TEXT NOT NULL,
      stepOrder INTEGER NOT NULL,
      completed INTEGER DEFAULT 0,
      FOREIGN KEY (taskId) REFERENCES tasks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS constraints (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      label TEXT NOT NULL,
      startTime TEXT,
      endTime TEXT,
      notes TEXT,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS energy_preferences (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timeOfDay TEXT NOT NULL UNIQUE,
      energyLevel TEXT NOT NULL,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS activity_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      identifier TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP,
      lastUsed TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(identifier, title)
    );

    CREATE TABLE IF NOT EXISTS activity_signatures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      signature_hash TEXT NOT NULL UNIQUE,
      app TEXT NOT NULL,
      domain TEXT DEFAULT '',
      pattern TEXT NOT NULL,
      category TEXT NOT NULL,
      confidence REAL DEFAULT 1.0,
      rationale TEXT,
      source TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      last_used TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS work_blocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dominant_category TEXT NOT NULL,
      apps_json TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      total_duration INTEGER NOT NULL,
      interruption_count INTEGER DEFAULT 0,
      summary TEXT,
      task_id INTEGER,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(start_time, end_time)
    );

    CREATE TABLE IF NOT EXISTS task_proposals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      work_block_id INTEGER,
      session_id INTEGER,
      proposed_task_id INTEGER NOT NULL,
      confidence REAL NOT NULL,
      evidence TEXT NOT NULL,
      model TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      resolved_at TEXT,
      FOREIGN KEY (proposed_task_id) REFERENCES tasks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ai_privacy_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      reason TEXT NOT NULL,
      payload_sent TEXT NOT NULL,
      withheld_fields TEXT NOT NULL,
      status TEXT NOT NULL,
      latency_ms INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS corrections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL,
      signature_hash TEXT NOT NULL,
      old_category TEXT,
      new_category TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_date TEXT NOT NULL,
      task_id INTEGER,
      summary TEXT,
      source TEXT NOT NULL DEFAULT 'local',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS plan_blocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id INTEGER NOT NULL,
      task_id INTEGER,
      step_id INTEGER,
      title TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      energy_match TEXT,
      reason TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      actual_seconds INTEGER DEFAULT 0,
      block_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE CASCADE,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL,
      FOREIGN KEY (step_id) REFERENCES task_steps(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS focus_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pattern TEXT NOT NULL UNIQUE,
      rule_type TEXT NOT NULL CHECK(rule_type IN ('allow', 'block')),
      label TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS focus_saves (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER,
      target_key TEXT NOT NULL,
      target_label TEXT,
      action_type TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
    );
  `);

  // Safe migrations for any pre-existing sessions and constraints tables
  ensureColumn(db, "sessions", "domain", "TEXT");
  ensureColumn(db, "sessions", "confidence", "REAL DEFAULT 1.0");
  ensureColumn(db, "sessions", "rationale", "TEXT");
  ensureColumn(db, "sessions", "classificationSource", "TEXT");
  ensureColumn(db, "sessions", "task_id", "INTEGER");
  ensureColumn(db, "sessions", "work_block_id", "INTEGER");
  ensureColumn(db, "constraints", "source", "TEXT DEFAULT 'manual'");
  ensureColumn(db, "constraints", "external_id", "TEXT");
  ensureColumn(db, "constraints", "calendar_id", "TEXT");
  ensureColumn(db, "constraints", "event_date", "TEXT");

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_sessions_start_time ON sessions(startTime);
    CREATE INDEX IF NOT EXISTS idx_sessions_work_block ON sessions(work_block_id);
    CREATE INDEX IF NOT EXISTS idx_activity_identifier ON activity_categories(identifier);
    CREATE INDEX IF NOT EXISTS idx_activity_signatures_hash ON activity_signatures(signature_hash);
    CREATE INDEX IF NOT EXISTS idx_task_proposals_status ON task_proposals(status);
    CREATE INDEX IF NOT EXISTS idx_privacy_ledger_ts ON ai_privacy_ledger(timestamp);
    CREATE INDEX IF NOT EXISTS idx_plans_date ON plans(plan_date);
    CREATE INDEX IF NOT EXISTS idx_plans_status ON plans(status);
    CREATE INDEX IF NOT EXISTS idx_plan_blocks_plan_id ON plan_blocks(plan_id);
    CREATE INDEX IF NOT EXISTS idx_focus_saves_created_at ON focus_saves(created_at);
    CREATE INDEX IF NOT EXISTS idx_constraints_source ON constraints(source);
    CREATE INDEX IF NOT EXISTS idx_constraints_event_date ON constraints(event_date);
  `);
}

function initDatabase(customPath = null) {
  if (dbInstance) return dbInstance;
  currentDbPath = customPath || resolveDbPath();
  dbInstance = new DatabaseSync(currentDbPath);
  runMigrations(dbInstance);
  console.log(`Connected to LiveOS SQLite at ${currentDbPath}`);
  return dbInstance;
}

function getDb() {
  if (!dbInstance) {
    return initDatabase();
  }
  return dbInstance;
}

function getDbPath() {
  return currentDbPath || resolveDbPath();
}

function closeDatabase() {
  if (!dbInstance) return;
  try {
    dbInstance.close();
  } catch (err) {
    console.error("Failed to close SQLite database:", err.message);
  }
  dbInstance = null;
}

module.exports = {
  initDatabase,
  getDb,
  getDbPath,
  closeDatabase,
};
