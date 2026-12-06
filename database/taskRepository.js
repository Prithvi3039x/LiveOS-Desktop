const { getDb } = require("./database");

class TaskRepository {
  getAllTasks() {
    const db = getDb();
    return db
      .prepare(
        `
        SELECT id, title, deadline, expectedOutcome, estimatedHours, priority, difficulty, canBeSplit, preferredWorkSession, context, createdAt
        FROM tasks
        ORDER BY createdAt DESC
      `
      )
      .all();
  }

  getTaskById(id) {
    const db = getDb();
    return db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(id) || null;
  }
}

module.exports = new TaskRepository();
