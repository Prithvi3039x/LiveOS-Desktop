const { getDb } = require("./database");

function mapTask(row) {
  if (!row) return null;
  return {
    ...row,
    canBeSplit: Boolean(row.canBeSplit),
  };
}

function mapStep(row) {
  if (!row) return null;
  return {
    ...row,
    completed: Boolean(row.completed),
  };
}

// ----------------------------
// Tasks
// ----------------------------

function getTasks() {
  const db = getDb();
  const rows = db.prepare(`SELECT * FROM tasks ORDER BY createdAt DESC`).all();
  return rows.map(mapTask);
}

function getTask(id) {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(id);
  return mapTask(row);
}

function createTask(task) {
  const db = getDb();
  const result = db
    .prepare(
      `
      INSERT INTO tasks (
        title, deadline, expectedOutcome, estimatedHours,
        priority, difficulty, canBeSplit, preferredWorkSession, context
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `
    )
    .run(
      task.title,
      task.deadline || null,
      task.expectedOutcome || null,
      task.estimatedHours ?? null,
      task.priority || null,
      task.difficulty || null,
      task.canBeSplit ? 1 : 0,
      task.preferredWorkSession ?? null,
      task.context || null
    );
  return getTask(Number(result.lastInsertRowid));
}

function updateTask(id, task) {
  const db = getDb();
  db.prepare(
    `
    UPDATE tasks SET
      title = ?,
      deadline = ?,
      expectedOutcome = ?,
      estimatedHours = ?,
      priority = ?,
      difficulty = ?,
      canBeSplit = ?,
      preferredWorkSession = ?,
      context = ?
    WHERE id = ?
  `
  ).run(
    task.title,
    task.deadline || null,
    task.expectedOutcome || null,
    task.estimatedHours ?? null,
    task.priority || null,
    task.difficulty || null,
    task.canBeSplit ? 1 : 0,
    task.preferredWorkSession ?? null,
    task.context || null,
    id
  );
  return getTask(id);
}

function deleteTask(id) {
  const db = getDb();
  db.exec("BEGIN");
  try {
    db.prepare(`UPDATE sessions SET task_id = NULL WHERE task_id = ?`).run(id);
    db.prepare(`UPDATE work_blocks SET task_id = NULL WHERE task_id = ?`).run(id);
    db.prepare(`DELETE FROM task_proposals WHERE proposed_task_id = ?`).run(id);
    db.prepare(`DELETE FROM task_steps WHERE taskId = ?`).run(id);
    db.prepare(`DELETE FROM tasks WHERE id = ?`).run(id);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

// ----------------------------
// Task steps
// ----------------------------

function getTaskSteps(taskId) {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM task_steps WHERE taskId = ? ORDER BY stepOrder ASC`)
    .all(taskId);
  return rows.map(mapStep);
}

function createTaskStep(taskId, title) {
  const db = getDb();
  const maxOrder = db
    .prepare(`SELECT MAX(stepOrder) AS maxOrder FROM task_steps WHERE taskId = ?`)
    .get(taskId);
  const stepOrder = (maxOrder?.maxOrder ?? -1) + 1;

  const result = db
    .prepare(`INSERT INTO task_steps (taskId, title, stepOrder) VALUES (?, ?, ?)`)
    .run(taskId, title, stepOrder);

  const row = db
    .prepare(`SELECT * FROM task_steps WHERE id = ?`)
    .get(Number(result.lastInsertRowid));
  return mapStep(row);
}

function replaceTaskSteps(taskId, titles = []) {
  const db = getDb();
  db.exec("BEGIN");
  try {
    db.prepare(`DELETE FROM task_steps WHERE taskId = ?`).run(taskId);
    const insert = db.prepare(
      `INSERT INTO task_steps (taskId, title, stepOrder, completed) VALUES (?, ?, ?, 0)`
    );
    titles.forEach((title, idx) => {
      insert.run(taskId, title, idx);
    });
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return getTaskSteps(taskId);
}

function updateTaskStep(id, updates) {
  const db = getDb();
  const existing = db.prepare(`SELECT * FROM task_steps WHERE id = ?`).get(id);
  if (!existing) return null;

  db.prepare(
    `
    UPDATE task_steps SET
      title = ?,
      completed = ?
    WHERE id = ?
  `
  ).run(
    updates.title ?? existing.title,
    updates.completed !== undefined ? (updates.completed ? 1 : 0) : existing.completed,
    id
  );

  const row = db.prepare(`SELECT * FROM task_steps WHERE id = ?`).get(id);
  return mapStep(row);
}

function deleteTaskStep(id) {
  const db = getDb();
  db.prepare(`DELETE FROM task_steps WHERE id = ?`).run(id);
}

function reorderTaskSteps(taskId, orderedIds) {
  const db = getDb();
  const stmt = db.prepare(`UPDATE task_steps SET stepOrder = ? WHERE id = ? AND taskId = ?`);
  db.exec("BEGIN");
  try {
    orderedIds.forEach((stepId, idx) => {
      stmt.run(idx, stepId, taskId);
    });
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return getTaskSteps(taskId);
}

// ----------------------------
// Constraints
// ----------------------------

function getLocalDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function mapConstraint(row) {
  return {
    id: row.id,
    label: row.label,
    startTime: row.startTime || null,
    endTime: row.endTime || null,
    notes: row.notes || null,
    source: row.source || "manual",
    externalId: row.external_id || null,
    calendarId: row.calendar_id || null,
    eventDate: row.event_date || null,
    createdAt: row.createdAt,
  };
}

function getConstraints() {
  const db = getDb();
  const rows = db
    .prepare(
      `
      SELECT * FROM constraints
      ORDER BY
        CASE WHEN event_date IS NULL THEN 0 ELSE 1 END ASC,
        event_date ASC,
        startTime ASC,
        createdAt DESC
    `
    )
    .all();
  return rows.map(mapConstraint);
}

function getActiveConstraintsForDate(dateKey = getLocalDateKey()) {
  const db = getDb();
  const rows = db
    .prepare(
      `
      SELECT * FROM constraints
      WHERE event_date IS NULL OR event_date = '' OR event_date = ?
      ORDER BY startTime ASC, createdAt DESC
    `
    )
    .all(dateKey);
  return rows.map(mapConstraint);
}

function createConstraint(constraint) {
  const db = getDb();
  const result = db
    .prepare(
      `
      INSERT INTO constraints (label, startTime, endTime, notes, source, external_id, calendar_id, event_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `
    )
    .run(
      constraint.label,
      constraint.startTime || null,
      constraint.endTime || null,
      constraint.notes || null,
      constraint.source || "manual",
      constraint.externalId || null,
      constraint.calendarId || null,
      constraint.eventDate || null
    );
  const row = db
    .prepare(`SELECT * FROM constraints WHERE id = ?`)
    .get(Number(result.lastInsertRowid));
  return mapConstraint(row);
}

function updateConstraint(id, constraint) {
  const db = getDb();
  const existing = db.prepare(`SELECT * FROM constraints WHERE id = ?`).get(id);
  if (!existing) return null;
  db.prepare(
    `
    UPDATE constraints SET
      label = ?,
      startTime = ?,
      endTime = ?,
      notes = ?,
      event_date = ?
    WHERE id = ?
  `
  ).run(
    constraint.label,
    constraint.startTime || null,
    constraint.endTime || null,
    constraint.notes || null,
    constraint.eventDate !== undefined ? constraint.eventDate || null : existing.event_date || null,
    id
  );
  const row = db.prepare(`SELECT * FROM constraints WHERE id = ?`).get(id);
  return row ? mapConstraint(row) : null;
}

function deleteConstraint(id) {
  const db = getDb();
  db.prepare(`DELETE FROM constraints WHERE id = ?`).run(id);
}

function replaceSyncedConstraints({ source, events = [] } = {}) {
  const cleanSource = String(source || "").trim();
  if (!cleanSource || cleanSource === "manual") {
    throw new Error("A non-manual sync source is required.");
  }

  const db = getDb();
  db.exec("BEGIN");
  try {
    db.prepare(`DELETE FROM constraints WHERE source = ?`).run(cleanSource);
    const insert = db.prepare(`
      INSERT INTO constraints (label, startTime, endTime, notes, source, external_id, calendar_id, event_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const ev of events) {
      if (!ev || !ev.label || !ev.startTime || !ev.endTime) continue;
      insert.run(
        String(ev.label).trim().slice(0, 140),
        ev.startTime,
        ev.endTime,
        ev.notes ? String(ev.notes).trim().slice(0, 240) : null,
        cleanSource,
        ev.externalId ? String(ev.externalId).slice(0, 200) : null,
        ev.calendarId ? String(ev.calendarId).slice(0, 160) : null,
        ev.eventDate || null
      );
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return getConstraints();
}

function clearSyncedConstraints(source = null) {
  const db = getDb();
  if (source) {
    db.prepare(`DELETE FROM constraints WHERE source = ?`).run(String(source));
  } else {
    db.prepare(`DELETE FROM constraints WHERE COALESCE(source, 'manual') != 'manual'`).run();
  }
  return getConstraints();
}

// ----------------------------
// Energy preferences
// ----------------------------

const DEFAULT_ENERGY = [
  { timeOfDay: "Morning", energyLevel: "High focus" },
  { timeOfDay: "Afternoon", energyLevel: "Medium" },
  { timeOfDay: "Night", energyLevel: "Creative" },
];

function getEnergyPreferences() {
  const db = getDb();
  const rows = db.prepare(`SELECT * FROM energy_preferences ORDER BY id ASC`).all();
  return rows.length === 0 ? DEFAULT_ENERGY : rows;
}

function saveEnergyPreferences(preferences) {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO energy_preferences (timeOfDay, energyLevel, notes)
    VALUES (?, ?, ?)
    ON CONFLICT(timeOfDay) DO UPDATE SET
      energyLevel = excluded.energyLevel,
      notes = excluded.notes
  `);

  db.exec("BEGIN");
  try {
    for (const pref of preferences) {
      stmt.run(pref.timeOfDay, pref.energyLevel, pref.notes || null);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return getEnergyPreferences();
}

module.exports = {
  getTasks,
  createTask,
  getTask,
  updateTask,
  deleteTask,
  getTaskSteps,
  createTaskStep,
  replaceTaskSteps,
  updateTaskStep,
  deleteTaskStep,
  reorderTaskSteps,
  getLocalDateKey,
  getConstraints,
  getActiveConstraintsForDate,
  createConstraint,
  updateConstraint,
  deleteConstraint,
  replaceSyncedConstraints,
  clearSyncedConstraints,
  getEnergyPreferences,
  saveEnergyPreferences,
};
