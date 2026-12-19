const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { initDatabase, closeDatabase } = require("../database/database");
const planningRepo = require("../database/planningRepository");
const backupService = require("../database/backupService");

test("backupService exports verified SQLite snapshots, rejects corrupt files, and restores safely", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-backup-"));
  const dbPath = path.join(tmpDir, "liveos.db");
  const backupPath = path.join(tmpDir, "snapshot.db");
  const badPath = path.join(tmpDir, "corrupt.db");

  try {
    initDatabase(dbPath);
    planningRepo.createTask({ title: "Original Goal Before Backup" });

    const info = backupService.getDatabaseInfo();
    assert.strictEqual(info.exists, true);
    assert.ok(info.sizeBytes > 0);

    const exported = backupService.exportBackup(backupPath);
    assert.strictEqual(exported.ok, true);
    assert.strictEqual(exported.counts.tasks, 1);
    assert.ok(fs.existsSync(backupPath));

    fs.writeFileSync(badPath, "not a sqlite database");
    assert.throws(() => backupService.validateBackupFile(badPath));
    assert.throws(() => backupService.restoreBackup(badPath));

    // Mutate live DB after backup, then restore from snapshot
    planningRepo.createTask({ title: "Post-Backup Ephemeral Goal" });
    assert.strictEqual(planningRepo.getTasks().length, 2);

    const restored = backupService.restoreBackup(backupPath);
    assert.strictEqual(restored.ok, true);
    assert.strictEqual(restored.counts.tasks, 1);
    assert.ok(restored.safetyBackupPath && fs.existsSync(restored.safetyBackupPath));

    const tasksAfterRestore = planningRepo.getTasks();
    assert.strictEqual(tasksAfterRestore.length, 1);
    assert.strictEqual(tasksAfterRestore[0].title, "Original Goal Before Backup");
  } finally {
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
