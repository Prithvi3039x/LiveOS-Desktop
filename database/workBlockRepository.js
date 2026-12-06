const { getDb } = require("./database");

function mapBlock(row) {
  if (!row) return null;
  let apps;
  try {
    apps = JSON.parse(row.apps_json || "[]");
  } catch {
    apps = [];
  }
  return {
    id: row.id,
    dominantCategory: row.dominant_category,
    apps,
    startTime: row.start_time,
    endTime: row.end_time,
    totalDuration: row.total_duration,
    interruptionCount: row.interruption_count,
    summary: row.summary,
    taskId: row.task_id,
    taskTitle: row.task_title || null,
    createdAt: row.created_at,
  };
}

function upsertWorkBlock({
  dominantCategory,
  apps = [],
  startTime,
  endTime,
  totalDuration,
  interruptionCount = 0,
}) {
  const db = getDb();
  const appsJson = JSON.stringify(apps);
  const safeDuration = Math.max(0, Number(totalDuration || 0));

  const exactMatch = db
    .prepare(`SELECT id FROM work_blocks WHERE start_time = ? AND end_time = ? LIMIT 1`)
    .get(startTime, endTime);

  if (exactMatch) {
    db.prepare(
      `
      UPDATE work_blocks
      SET dominant_category = ?,
          apps_json = ?,
          total_duration = ?,
          interruption_count = ?
      WHERE id = ?
    `
    ).run(dominantCategory, appsJson, safeDuration, interruptionCount, exactMatch.id);

    return mapBlock(db.prepare(`SELECT * FROM work_blocks WHERE id = ?`).get(exactMatch.id));
  }

  // Reuse the same work block when continuing sessions extend its endTime
  const rollingMatch = db
    .prepare(`SELECT id FROM work_blocks WHERE start_time = ? ORDER BY id DESC LIMIT 1`)
    .get(startTime);

  if (rollingMatch) {
    db.prepare(
      `
      UPDATE work_blocks
      SET dominant_category = ?,
          apps_json = ?,
          end_time = ?,
          total_duration = ?,
          interruption_count = ?
      WHERE id = ?
    `
    ).run(dominantCategory, appsJson, endTime, safeDuration, interruptionCount, rollingMatch.id);

    return mapBlock(db.prepare(`SELECT * FROM work_blocks WHERE id = ?`).get(rollingMatch.id));
  }

  const inserted = db
    .prepare(
      `
      INSERT INTO work_blocks (
        dominant_category, apps_json, start_time, end_time,
        total_duration, interruption_count
      )
      VALUES (?, ?, ?, ?, ?, ?)
    `
    )
    .run(dominantCategory, appsJson, startTime, endTime, safeDuration, interruptionCount);

  return mapBlock(
    db.prepare(`SELECT * FROM work_blocks WHERE id = ?`).get(Number(inserted.lastInsertRowid))
  );
}

function updateWorkBlockSummary(id, summary) {
  const db = getDb();
  db.prepare(`UPDATE work_blocks SET summary = ? WHERE id = ?`).run(summary, id);
}

function assignTaskToWorkBlock(id, taskId) {
  const db = getDb();
  db.prepare(`UPDATE work_blocks SET task_id = ? WHERE id = ?`).run(taskId, id);
}

function getWorkBlocks(limit = 50) {
  const db = getDb();
  const rows = db
    .prepare(
      `
      SELECT wb.*, t.title AS task_title
      FROM work_blocks wb
      LEFT JOIN tasks t ON wb.task_id = t.id
      ORDER BY wb.start_time DESC
      LIMIT ?
    `
    )
    .all(limit);
  return rows.map(mapBlock);
}

module.exports = {
  upsertWorkBlock,
  updateWorkBlockSummary,
  assignTaskToWorkBlock,
  getWorkBlocks,
};
