const { getDb } = require("./database");

const VALID_PLAN_SOURCES = new Set(["gemini", "local"]);
const VALID_PLAN_STATUSES = new Set(["draft", "active", "completed", "archived"]);
const VALID_BLOCK_STATUSES = new Set(["pending", "in_progress", "completed", "skipped"]);

function getLocalDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function normalizeSource(raw) {
  const s = String(raw || "local").toLowerCase();
  if (s.includes("gemini")) return "gemini";
  return VALID_PLAN_SOURCES.has(s) ? s : "local";
}

function normalizePlanStatus(raw) {
  const s = String(raw || "active").toLowerCase();
  return VALID_PLAN_STATUSES.has(s) ? s : "active";
}

function normalizeBlockStatus(raw) {
  const s = String(raw || "pending").toLowerCase();
  return VALID_BLOCK_STATUSES.has(s) ? s : "pending";
}

function parseTimeToMinutes(raw) {
  if (typeof raw !== "string") return null;
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function formatMinutesToHHMM(totalMinutes) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, "0");
  const mm = String(clamped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

function resolveBlockTimeWindow(startRaw, endRaw, prevEndMin = null) {
  let startMin = parseTimeToMinutes(startRaw);
  let endMin = parseTimeToMinutes(endRaw);

  if (startMin === null) {
    if (endMin !== null) {
      startMin = prevEndMin !== null && prevEndMin < endMin ? prevEndMin : Math.max(0, endMin - 30);
    } else {
      startMin = prevEndMin !== null ? Math.min(23 * 60 + 30, prevEndMin) : 9 * 60;
    }
  }

  if (endMin === null || endMin <= startMin) {
    endMin = Math.min(23 * 60 + 59, startMin + 30);
  }

  return {
    startTime: formatMinutesToHHMM(startMin),
    endTime: formatMinutesToHHMM(endMin),
    endMin,
  };
}

function resolveExistingTaskId(db, candidateId) {
  if (candidateId === null || candidateId === undefined || candidateId === "") {
    return null;
  }
  const id = Number(candidateId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const row = db.prepare(`SELECT id FROM tasks WHERE id = ?`).get(id);
  return row ? row.id : null;
}

function resolveExistingStepId(db, candidateId, taskId = null) {
  if (candidateId === null || candidateId === undefined || candidateId === "") {
    return null;
  }
  const id = Number(candidateId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const row = taskId
    ? db.prepare(`SELECT id FROM task_steps WHERE id = ? AND taskId = ?`).get(id, Number(taskId))
    : db.prepare(`SELECT id FROM task_steps WHERE id = ?`).get(id);
  return row ? row.id : null;
}

function mapPlanBlock(row) {
  if (!row) return null;
  return {
    id: row.id,
    planId: row.plan_id,
    taskId: row.task_id ?? null,
    taskTitle: row.task_title ?? null,
    stepId: row.step_id ?? null,
    stepTitle: row.step_title ?? null,
    stepCompleted:
      row.step_completed === null || row.step_completed === undefined
        ? null
        : Boolean(row.step_completed),
    title: row.title,
    startTime: row.start_time,
    endTime: row.end_time,
    energyMatch: row.energy_match ?? null,
    reason: row.reason ?? null,
    status: row.status,
    actualSeconds: Math.max(0, Number(row.actual_seconds || 0)),
    blockOrder: Number(row.block_order || 0),
  };
}

function getBlocksForPlan(db, planId) {
  const rows = db
    .prepare(
      `
      SELECT
        pb.*,
        t.title AS task_title,
        ts.title AS step_title,
        ts.completed AS step_completed
      FROM plan_blocks pb
      LEFT JOIN tasks t ON pb.task_id = t.id
      LEFT JOIN task_steps ts ON pb.step_id = ts.id
      WHERE pb.plan_id = ?
      ORDER BY pb.block_order ASC, pb.id ASC
    `
    )
    .all(planId);
  let prevEndMin = null;
  return rows.map((row) => {
    const mapped = mapPlanBlock(row);
    const resolved = resolveBlockTimeWindow(mapped.startTime, mapped.endTime, prevEndMin);
    prevEndMin = resolved.endMin;
    return {
      ...mapped,
      startTime: resolved.startTime,
      endTime: resolved.endTime,
    };
  });
}

function mapPlan(db, row) {
  if (!row) return null;
  return {
    id: row.id,
    planDate: row.plan_date,
    taskId: row.task_id ?? null,
    taskTitle: row.task_title ?? null,
    summary: row.summary ?? "",
    source: row.source,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    blocks: getBlocksForPlan(db, row.id),
  };
}

function getPlanById(planId) {
  const id = Number(planId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const db = getDb();
  const row = db
    .prepare(
      `
      SELECT p.*, t.title AS task_title
      FROM plans p
      LEFT JOIN tasks t ON p.task_id = t.id
      WHERE p.id = ?
    `
    )
    .get(id);
  return mapPlan(db, row);
}

function getActivePlan(planDate = null) {
  const db = getDb();
  const targetDate = planDate || getLocalDateString();

  let row = db
    .prepare(
      `
      SELECT p.*, t.title AS task_title
      FROM plans p
      LEFT JOIN tasks t ON p.task_id = t.id
      WHERE p.status = 'active' AND p.plan_date = ?
      ORDER BY p.updated_at DESC, p.id DESC
      LIMIT 1
    `
    )
    .get(targetDate);

  if (!row && !planDate) {
    row = db
      .prepare(
        `
        SELECT p.*, t.title AS task_title
        FROM plans p
        LEFT JOIN tasks t ON p.task_id = t.id
        WHERE p.status = 'active'
        ORDER BY p.updated_at DESC, p.id DESC
        LIMIT 1
      `
      )
      .get();
  }

  return mapPlan(db, row);
}

function getPlanBlock(blockId) {
  const id = Number(blockId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const db = getDb();
  const row = db
    .prepare(
      `
      SELECT
        pb.*,
        t.title AS task_title,
        ts.title AS step_title,
        ts.completed AS step_completed
      FROM plan_blocks pb
      LEFT JOIN tasks t ON pb.task_id = t.id
      LEFT JOIN task_steps ts ON pb.step_id = ts.id
      WHERE pb.id = ?
    `
    )
    .get(id);
  return mapPlanBlock(row);
}

function insertBlocks(db, planId, defaultTaskId, blocks = [], startOrder = 0) {
  const insertBlock = db.prepare(`
    INSERT INTO plan_blocks (
      plan_id, task_id, step_id, title, start_time, end_time,
      energy_match, reason, status, actual_seconds, block_order
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let prevEndMin = null;
  blocks.forEach((b, idx) => {
    const rawTaskId =
      b.taskId !== undefined ? b.taskId : b.task_id !== undefined ? b.task_id : defaultTaskId;
    const rawStepId = b.stepId !== undefined ? b.stepId : b.step_id;
    const validTaskId = resolveExistingTaskId(db, rawTaskId);
    const validStepId = resolveExistingStepId(db, rawStepId, validTaskId);
    const title =
      String(b.title || "Focus block")
        .trim()
        .slice(0, 180) || "Focus block";
    const resolvedWindow = resolveBlockTimeWindow(
      String(b.startTime ?? b.start_time ?? ""),
      String(b.endTime ?? b.end_time ?? ""),
      prevEndMin
    );
    prevEndMin = resolvedWindow.endMin;
    const energyMatch = b.energyMatch ?? b.energy_match ?? null;
    const reason = b.reason ?? null;
    const status = normalizeBlockStatus(b.status);
    const actualSeconds = Math.max(0, Math.round(Number(b.actualSeconds ?? b.actual_seconds ?? 0)));
    const order =
      b.blockOrder !== undefined || b.block_order !== undefined
        ? Number(b.blockOrder ?? b.block_order)
        : startOrder + idx;

    insertBlock.run(
      planId,
      validTaskId,
      validStepId,
      title,
      resolvedWindow.startTime,
      resolvedWindow.endTime,
      energyMatch ? String(energyMatch).slice(0, 120) : null,
      reason ? String(reason).slice(0, 240) : null,
      status,
      actualSeconds,
      order
    );
  });
}

function createPlan({
  planDate = null,
  taskId = null,
  summary = "",
  source = "local",
  status = "active",
  blocks = [],
} = {}) {
  const db = getDb();
  const safeDate = String(planDate || getLocalDateString()).trim();
  const safeSource = normalizeSource(source);
  const safeStatus = normalizePlanStatus(status);
  const validTaskId = resolveExistingTaskId(db, taskId);

  let createdPlanId;

  db.exec("BEGIN");
  try {
    if (safeStatus === "active") {
      db.prepare(
        `
        UPDATE plans
        SET status = 'archived', updated_at = CURRENT_TIMESTAMP
        WHERE status = 'active'
      `
      ).run();
    }

    const res = db
      .prepare(
        `
        INSERT INTO plans (plan_date, task_id, summary, source, status)
        VALUES (?, ?, ?, ?, ?)
      `
      )
      .run(safeDate, validTaskId, String(summary || "").slice(0, 320), safeSource, safeStatus);

    createdPlanId = Number(res.lastInsertRowid);
    insertBlocks(db, createdPlanId, validTaskId, blocks, 0);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return getPlanById(createdPlanId);
}

function savePlan(payload = {}) {
  const db = getDb();
  const existingId = Number(payload.id || 0);
  if (Number.isInteger(existingId) && existingId > 0) {
    const existing = db.prepare(`SELECT * FROM plans WHERE id = ?`).get(existingId);
    if (existing) {
      const nextStatus = payload.status ? normalizePlanStatus(payload.status) : existing.status;
      const nextSource = payload.source ? normalizeSource(payload.source) : existing.source;
      const nextDate = payload.planDate || payload.plan_date || existing.plan_date;
      const nextTaskId =
        payload.taskId !== undefined || payload.task_id !== undefined
          ? resolveExistingTaskId(db, payload.taskId ?? payload.task_id)
          : existing.task_id;
      const nextSummary =
        payload.summary !== undefined
          ? String(payload.summary || "").slice(0, 320)
          : existing.summary;

      db.exec("BEGIN");
      try {
        if (nextStatus === "active") {
          db.prepare(
            `
            UPDATE plans
            SET status = 'archived', updated_at = CURRENT_TIMESTAMP
            WHERE status = 'active' AND id != ?
          `
          ).run(existingId);
        }

        db.prepare(
          `
          UPDATE plans
          SET plan_date = ?,
              task_id = ?,
              summary = ?,
              source = ?,
              status = ?,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `
        ).run(nextDate, nextTaskId, nextSummary, nextSource, nextStatus, existingId);

        if (Array.isArray(payload.blocks)) {
          db.prepare(`DELETE FROM plan_blocks WHERE plan_id = ?`).run(existingId);
          insertBlocks(db, existingId, nextTaskId, payload.blocks, 0);
        }
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }

      return getPlanById(existingId);
    }
  }

  return createPlan({
    planDate: payload.planDate || payload.plan_date || null,
    taskId: payload.taskId ?? payload.task_id ?? null,
    summary: payload.summary ?? "",
    source: payload.source ?? "local",
    status: payload.status ?? "active",
    blocks: Array.isArray(payload.blocks) ? payload.blocks : [],
  });
}

function updatePlanBlock(blockId, updates = {}) {
  const id = Number(blockId);
  if (!Number.isInteger(id) || id <= 0) return null;

  const db = getDb();
  const existing = db.prepare(`SELECT * FROM plan_blocks WHERE id = ?`).get(id);
  if (!existing) return null;

  const nextStatus =
    updates.status !== undefined ? normalizeBlockStatus(updates.status) : existing.status;
  const nextTitle =
    updates.title !== undefined
      ? String(updates.title || existing.title)
          .trim()
          .slice(0, 180)
      : existing.title;
  const candidateStart =
    updates.startTime !== undefined || updates.start_time !== undefined
      ? String(updates.startTime ?? updates.start_time ?? "").trim()
      : existing.start_time;
  const candidateEnd =
    updates.endTime !== undefined || updates.end_time !== undefined
      ? String(updates.endTime ?? updates.end_time ?? "").trim()
      : existing.end_time;
  const prevRow = db
    .prepare(
      `
      SELECT end_time FROM plan_blocks
      WHERE plan_id = ?
        AND (block_order < ? OR (block_order = ? AND id < ?))
      ORDER BY block_order DESC, id DESC
      LIMIT 1
    `
    )
    .get(existing.plan_id, existing.block_order, existing.block_order, id);
  const prevEndMin = prevRow ? parseTimeToMinutes(prevRow.end_time) : null;
  const resolvedWindow = resolveBlockTimeWindow(
    parseTimeToMinutes(candidateStart) !== null ? candidateStart : existing.start_time,
    parseTimeToMinutes(candidateEnd) !== null ? candidateEnd : existing.end_time,
    prevEndMin
  );
  const nextStart = resolvedWindow.startTime;
  const nextEnd = resolvedWindow.endTime;
  const nextEnergy =
    updates.energyMatch !== undefined || updates.energy_match !== undefined
      ? (updates.energyMatch ?? updates.energy_match ?? null)
      : existing.energy_match;
  const nextReason = updates.reason !== undefined ? (updates.reason ?? null) : existing.reason;
  const nextActualSeconds =
    updates.actualSeconds !== undefined || updates.actual_seconds !== undefined
      ? Math.max(0, Math.round(Number(updates.actualSeconds ?? updates.actual_seconds ?? 0)))
      : existing.actual_seconds;

  db.exec("BEGIN");
  try {
    if (nextStatus === "in_progress") {
      db.prepare(
        `
        UPDATE plan_blocks
        SET status = 'pending'
        WHERE plan_id = ? AND status = 'in_progress' AND id != ?
      `
      ).run(existing.plan_id, id);
    }

    db.prepare(
      `
      UPDATE plan_blocks
      SET title = ?,
          start_time = ?,
          end_time = ?,
          energy_match = ?,
          reason = ?,
          status = ?,
          actual_seconds = ?
      WHERE id = ?
    `
    ).run(nextTitle, nextStart, nextEnd, nextEnergy, nextReason, nextStatus, nextActualSeconds, id);

    if (existing.step_id && updates.syncStep !== false) {
      if (nextStatus === "completed") {
        db.prepare(`UPDATE task_steps SET completed = 1 WHERE id = ?`).run(existing.step_id);
      } else if (nextStatus === "pending" && existing.status === "completed") {
        db.prepare(`UPDATE task_steps SET completed = 0 WHERE id = ?`).run(existing.step_id);
      }
    }

    db.prepare(
      `
      UPDATE plans SET updated_at = CURRENT_TIMESTAMP WHERE id = ?
    `
    ).run(existing.plan_id);

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return getPlanById(existing.plan_id);
}

function incrementBlockSeconds(blockId, deltaSeconds = 0) {
  const id = Number(blockId);
  const delta = Math.max(0, Math.round(Number(deltaSeconds || 0)));
  if (!Number.isInteger(id) || id <= 0 || delta <= 0) return null;

  const db = getDb();
  const existing = db.prepare(`SELECT id, plan_id FROM plan_blocks WHERE id = ?`).get(id);
  if (!existing) return null;

  db.prepare(
    `
    UPDATE plan_blocks
    SET actual_seconds = COALESCE(actual_seconds, 0) + ?
    WHERE id = ?
  `
  ).run(delta, id);

  db.prepare(
    `
    UPDATE plans SET updated_at = CURRENT_TIMESTAMP WHERE id = ?
  `
  ).run(existing.plan_id);

  return getPlanBlock(id);
}

function replacePendingBlocks(planId, newBlocks = [], { summary = null, source = null } = {}) {
  const id = Number(planId);
  if (!Number.isInteger(id) || id <= 0) return null;

  const db = getDb();
  const plan = db.prepare(`SELECT * FROM plans WHERE id = ?`).get(id);
  if (!plan) return null;

  db.exec("BEGIN");
  try {
    const priorPending = db
      .prepare(
        `
        SELECT id, step_id, title, status, actual_seconds
        FROM plan_blocks
        WHERE plan_id = ? AND status IN ('pending', 'in_progress')
      `
      )
      .all(id);
    const consumedPriorIds = new Set();

    const findPriorRow = (b) => {
      const sid = Number(b.stepId ?? b.step_id ?? 0);
      if (Number.isInteger(sid) && sid > 0) {
        const match = priorPending.find(
          (row) => !consumedPriorIds.has(row.id) && Number(row.step_id || 0) === sid
        );
        if (match) {
          consumedPriorIds.add(match.id);
          return match;
        }
      }
      const tKey = String(b.title || "")
        .trim()
        .toLowerCase();
      if (tKey) {
        const match = priorPending.find(
          (row) =>
            !consumedPriorIds.has(row.id) &&
            String(row.title || "")
              .trim()
              .toLowerCase() === tKey
        );
        if (match) {
          consumedPriorIds.add(match.id);
          return match;
        }
      }
      return null;
    };

    const enrichedBlocks = (newBlocks || []).map((b) => {
      const prior = findPriorRow(b);
      if (!prior) return b;
      const existingSecs = Math.max(0, Number(b.actualSeconds ?? b.actual_seconds ?? 0));
      const priorSecs = Math.max(0, Number(prior.actual_seconds || 0));
      const preservedStatus =
        b.status === "completed" || b.status === "skipped" || b.status === "in_progress"
          ? b.status
          : prior.status === "in_progress"
            ? "in_progress"
            : b.status || "pending";
      return {
        ...b,
        status: preservedStatus,
        actualSeconds: Math.max(existingSecs, priorSecs),
      };
    });

    db.prepare(
      `
      DELETE FROM plan_blocks
      WHERE plan_id = ? AND status IN ('pending', 'in_progress')
    `
    ).run(id);

    const maxOrderRow = db
      .prepare(
        `
        SELECT COALESCE(MAX(block_order), -1) AS maxOrder
        FROM plan_blocks
        WHERE plan_id = ?
      `
      )
      .get(id);
    const startOrder = Number(maxOrderRow?.maxOrder ?? -1) + 1;

    insertBlocks(db, id, plan.task_id, enrichedBlocks, startOrder);

    const nextSummary =
      summary !== null && summary !== undefined ? String(summary).slice(0, 320) : plan.summary;
    const nextSource = source ? normalizeSource(source) : plan.source;

    db.prepare(
      `
      UPDATE plans
      SET summary = ?,
          source = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `
    ).run(nextSummary, nextSource, id);

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return getPlanById(id);
}

function applyBlockScheduleUpdates(planId, updates = []) {
  const id = Number(planId);
  if (!Number.isInteger(id) || id <= 0) return null;

  const db = getDb();
  const plan = db.prepare(`SELECT id FROM plans WHERE id = ?`).get(id);
  if (!plan) return null;

  const updateStmt = db.prepare(`
    UPDATE plan_blocks
    SET start_time = ?,
        end_time = ?
    WHERE id = ? AND plan_id = ?
  `);

  db.exec("BEGIN");
  try {
    for (const item of updates || []) {
      const blockId = Number(item?.id);
      if (!Number.isInteger(blockId) || blockId <= 0) continue;
      const existing = db
        .prepare(`SELECT start_time, end_time FROM plan_blocks WHERE id = ? AND plan_id = ?`)
        .get(blockId, id);
      if (!existing) continue;
      const resolved = resolveBlockTimeWindow(
        parseTimeToMinutes(item.startTime) !== null ? item.startTime : existing.start_time,
        parseTimeToMinutes(item.endTime) !== null ? item.endTime : existing.end_time,
        null
      );
      updateStmt.run(resolved.startTime, resolved.endTime, blockId, id);
    }

    db.prepare(`UPDATE plans SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(id);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return getPlanById(id);
}

function archivePlan(planId) {
  const id = Number(planId);
  if (!Number.isInteger(id) || id <= 0) return false;
  const db = getDb();
  const res = db
    .prepare(
      `
      UPDATE plans
      SET status = 'archived', updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `
    )
    .run(id);
  return res.changes > 0;
}

module.exports = {
  getLocalDateString,
  getPlanById,
  getActivePlan,
  getPlanBlock,
  createPlan,
  savePlan,
  updatePlanBlock,
  incrementBlockSeconds,
  replacePendingBlocks,
  applyBlockScheduleUpdates,
  archivePlan,
};
