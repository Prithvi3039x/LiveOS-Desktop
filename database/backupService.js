const { DatabaseSync } = require("node:sqlite");
const fs = require("fs");
const path = require("path");
const { getDb, getDbPath, initDatabase, closeDatabase } = require("./database");

const REQUIRED_TABLES = ["sessions", "tasks", "plans", "constraints"];

function escapeSqlStringLiteral(value) {
  return String(value).replace(/\0/g, "").replace(/'/g, "''");
}

function getDatabaseInfo() {
  const dbPath = getDbPath();
  if (!fs.existsSync(dbPath)) {
    return { path: dbPath, exists: false, sizeBytes: 0, updatedAt: null };
  }
  const stat = fs.statSync(dbPath);
  return {
    path: dbPath,
    exists: true,
    sizeBytes: stat.size,
    updatedAt: stat.mtime.toISOString(),
  };
}

function validateBackupFile(sourcePath) {
  const resolved = String(sourcePath || "").trim();
  if (!resolved || resolved.includes("\0")) {
    throw new Error("Backup file path is invalid.");
  }
  if (!fs.existsSync(resolved)) {
    throw new Error("Selected backup file does not exist.");
  }
  const stat = fs.statSync(resolved);
  if (!stat.isFile() || stat.size < 100) {
    throw new Error("Selected file is not a valid LiveOS SQLite backup.");
  }

  let testDb = null;
  try {
    testDb = new DatabaseSync(resolved, { readOnly: true });
    const integrity = testDb.prepare("PRAGMA integrity_check").get();
    if (!integrity || integrity.integrity_check !== "ok") {
      throw new Error("Backup failed SQLite integrity verification.");
    }

    const tables = new Set(
      testDb
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all()
        .map((row) => row.name)
    );
    const missing = REQUIRED_TABLES.filter((t) => !tables.has(t));
    if (missing.length > 0) {
      throw new Error(`Backup is missing LiveOS tables: ${missing.join(", ")}.`);
    }

    const counts = {
      tasks: Number(testDb.prepare("SELECT COUNT(*) AS c FROM tasks").get()?.c || 0),
      sessions: Number(testDb.prepare("SELECT COUNT(*) AS c FROM sessions").get()?.c || 0),
      plans: Number(testDb.prepare("SELECT COUNT(*) AS c FROM plans").get()?.c || 0),
      constraints: Number(testDb.prepare("SELECT COUNT(*) AS c FROM constraints").get()?.c || 0),
    };

    return { ok: true, path: resolved, sizeBytes: stat.size, counts };
  } finally {
    if (testDb) {
      try {
        testDb.close();
      } catch {
        // Ignore close errors on temp validation handle
      }
    }
  }
}

function exportBackup(destinationPath) {
  const rawDest = String(destinationPath || "").trim();
  if (!rawDest || rawDest.includes("\0")) {
    throw new Error("Backup destination path is invalid.");
  }
  const resolvedDest = path.resolve(rawDest);
  const parentDir = path.dirname(resolvedDest);
  if (!fs.existsSync(parentDir)) {
    fs.mkdirSync(parentDir, { recursive: true });
  }

  const tempPath = path.join(parentDir, `.liveos-backup-${process.pid}-${Date.now()}.db`);
  if (fs.existsSync(tempPath)) {
    fs.unlinkSync(tempPath);
  }

  try {
    const db = getDb();
    db.exec(`VACUUM INTO '${escapeSqlStringLiteral(tempPath)}'`);
    const validation = validateBackupFile(tempPath);

    try {
      fs.renameSync(tempPath, resolvedDest);
    } catch {
      fs.copyFileSync(tempPath, resolvedDest);
      fs.unlinkSync(tempPath);
    }

    return {
      ok: true,
      path: resolvedDest,
      sizeBytes: validation.sizeBytes,
      counts: validation.counts,
      createdAt: new Date().toISOString(),
    };
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      try {
        fs.unlinkSync(tempPath);
      } catch {
        // Ignore temp cleanup failure
      }
    }
    throw err;
  }
}

function restoreBackup(sourcePath) {
  const validated = validateBackupFile(sourcePath);
  const livePath = path.resolve(getDbPath());
  const resolvedSource = path.resolve(sourcePath);
  if (livePath === resolvedSource) {
    throw new Error("Cannot restore the active live database onto itself.");
  }

  const safetyBackupPath = `${livePath}.pre-restore.bak`;
  if (fs.existsSync(livePath)) {
    if (fs.existsSync(safetyBackupPath)) {
      fs.unlinkSync(safetyBackupPath);
    }
    const db = getDb();
    db.exec(`VACUUM INTO '${escapeSqlStringLiteral(safetyBackupPath)}'`);
  }

  closeDatabase();
  const walPath = `${livePath}-wal`;
  const shmPath = `${livePath}-shm`;

  try {
    if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
    if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
    fs.copyFileSync(resolvedSource, livePath);
    initDatabase(livePath);
  } catch (err) {
    closeDatabase();
    if (fs.existsSync(safetyBackupPath)) {
      if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
      if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
      fs.copyFileSync(safetyBackupPath, livePath);
      initDatabase(livePath);
    }
    throw err;
  }

  return {
    ok: true,
    restoredFrom: resolvedSource,
    safetyBackupPath: fs.existsSync(safetyBackupPath) ? safetyBackupPath : null,
    counts: validated.counts,
  };
}

module.exports = {
  getDatabaseInfo,
  validateBackupFile,
  exportBackup,
  restoreBackup,
};
