const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { initDatabase, closeDatabase } = require("../database/database");
const planningRepo = require("../database/planningRepository");
const taskRepo = require("../database/taskRepository");

test("planningRepository and taskRepository manage goals, steps, constraints, and energy", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-planning-repo-"));
  try {
    initDatabase(path.join(tmpDir, "test.db"));

    const created = planningRepo.createTask({
      title: "Build LiveOS Docs",
      deadline: "2026-12-10",
      expectedOutcome: "5 architecture docs published",
      estimatedHours: 4,
      priority: "High",
      difficulty: "Medium",
      canBeSplit: true,
      preferredWorkSession: 60,
      context: "Personal",
    });
    assert.strictEqual(created.title, "Build LiveOS Docs");
    assert.strictEqual(taskRepo.getTaskById(created.id).title, "Build LiveOS Docs");
    assert.strictEqual(taskRepo.getAllTasks().length, 1);

    const updated = planningRepo.updateTask(created.id, {
      ...created,
      priority: "Medium",
    });
    assert.strictEqual(updated.priority, "Medium");

    const s1 = planningRepo.createTaskStep(created.id, "Outline architecture (~30m)");
    const s2 = planningRepo.createTaskStep(created.id, "Draft redactor doc (~45m)");
    planningRepo.reorderTaskSteps(created.id, [s2.id, s1.id]);
    const reordered = planningRepo.getTaskSteps(created.id);
    assert.strictEqual(reordered[0].id, s2.id);

    planningRepo.updateTaskStep(s2.id, { completed: true });
    assert.strictEqual(planningRepo.getTaskSteps(created.id)[0].completed, true);

    const replaced = planningRepo.replaceTaskSteps(created.id, ["Step A (~30m)", "Step B (~45m)"]);
    assert.strictEqual(replaced.length, 2);

    const constraint = planningRepo.createConstraint({
      label: "Team Standup",
      startTime: "10:00",
      endTime: "10:30",
      notes: "Daily sync",
    });
    assert.strictEqual(planningRepo.getConstraints().length, 1);
    planningRepo.updateConstraint(constraint.id, { ...constraint, endTime: "10:45" });
    assert.strictEqual(planningRepo.getConstraints()[0].endTime, "10:45");
    planningRepo.deleteConstraint(constraint.id);
    assert.strictEqual(planningRepo.getConstraints().length, 0);

    // Synced calendar constraints reconcile without removing manual constraints and filter cleanly by local date
    const todayKey = planningRepo.getLocalDateKey();
    const futureDate = new Date();
    futureDate.setDate(futureDate.getDate() + 3);
    const futureKey = planningRepo.getLocalDateKey(futureDate);

    planningRepo.createConstraint({
      label: "Manual Gym",
      startTime: "18:00",
      endTime: "19:00",
    });
    planningRepo.replaceSyncedConstraints({
      source: "gcal_oauth",
      events: [
        {
          label: "Today Sync",
          startTime: "11:00",
          endTime: "11:30",
          eventDate: todayKey,
          externalId: "ev-today",
        },
        {
          label: "Next Week Sync",
          startTime: "09:00",
          endTime: "10:00",
          eventDate: futureKey,
          externalId: "ev-future",
        },
      ],
    });
    assert.strictEqual(planningRepo.getConstraints().length, 3);
    const activeToday = planningRepo.getActiveConstraintsForDate(todayKey);
    assert.strictEqual(activeToday.length, 2);
    assert.ok(activeToday.some((c) => c.label === "Manual Gym"));
    assert.ok(activeToday.some((c) => c.label === "Today Sync"));
    planningRepo.clearSyncedConstraints("gcal_oauth");
    assert.strictEqual(planningRepo.getConstraints().length, 1);

    assert.strictEqual(planningRepo.getEnergyPreferences().length, 3);
    const savedEnergy = planningRepo.saveEnergyPreferences([
      { timeOfDay: "Morning", energyLevel: "High focus" },
      { timeOfDay: "Afternoon", energyLevel: "Low" },
      { timeOfDay: "Night", energyLevel: "Creative" },
    ]);
    assert.strictEqual(savedEnergy.find((e) => e.timeOfDay === "Afternoon").energyLevel, "Low");

    planningRepo.deleteTask(created.id);
    assert.strictEqual(planningRepo.getTask(created.id), null);
    assert.strictEqual(planningRepo.getTaskSteps(created.id).length, 0);
  } finally {
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
