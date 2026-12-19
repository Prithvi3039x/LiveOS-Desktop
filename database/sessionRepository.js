const { getDb } = require("./database");
const { buildActivitySignature } = require("../ai/redactor");
const activityCategoryRepository = require("./activityCategoryRepository");

const VALID_CATEGORIES = new Set([
  "development",
  "education",
  "research",
  "entertainment",
  "productivity",
  "communication",
  "other",
]);

const PRODUCTIVE_CATEGORIES = new Set(["development", "education", "research", "productivity"]);

function saveSession(session) {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO sessions (
      app, title, domain, category, confidence, rationale,
      classificationSource, startTime, endTime, duration, task_id, work_block_id
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const result = stmt.run(
    session.app || "Unknown",
    session.title || "",
    session.domain || null,
    session.category || "other",
    session.confidence ?? 1.0,
    session.rationale || null,
    session.classificationSource || "rule",
    session.startTime,
    session.endTime,
    Math.max(0, Number(session.duration || 0)),
    session.task_id ?? null,
    session.work_block_id ?? null
  );

  return {
    id: Number(result.lastInsertRowid),
    changes: result.changes,
  };
}

function updateSessionCheckpoint(
  sessionId,
  { endTime, duration, category, confidence, rationale, classificationSource }
) {
  const db = getDb();
  const stmt = db.prepare(`
    UPDATE sessions
    SET
      endTime = ?,
      duration = ?,
      category = COALESCE(?, category),
      confidence = COALESCE(?, confidence),
      rationale = COALESCE(?, rationale),
      classificationSource = COALESCE(?, classificationSource)
    WHERE id = ?
  `);

  return stmt.run(
    endTime,
    Math.max(0, Number(duration || 0)),
    category ?? null,
    confidence ?? null,
    rationale ?? null,
    classificationSource ?? null,
    sessionId
  );
}

function getSessions(limit = 500) {
  const db = getDb();
  return db.prepare(`SELECT * FROM sessions ORDER BY startTime DESC LIMIT ?`).all(limit);
}

function getSessionsSince(isoTimestamp) {
  const db = getDb();
  return db
    .prepare(
      `
      SELECT s.*, t.title AS task_title
      FROM sessions s
      LEFT JOIN tasks t ON s.task_id = t.id
      WHERE s.startTime >= ?
      ORDER BY s.startTime ASC
    `
    )
    .all(isoTimestamp);
}

function toLocalDateKey(isoOrDate) {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(d.getTime())) return "unknown";
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function parseSqlTimestampToDateKey(raw) {
  if (!raw) return "unknown";
  const text = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text)) {
    return toLocalDateKey(`${text.replace(" ", "T")}Z`);
  }
  return toLocalDateKey(text);
}

function isIsoDateKey(key) {
  return /^\d{4}-\d{2}-\d{2}$/.test(key);
}

function getTaskTrackedSeconds() {
  const db = getDb();
  const sessionRows = db
    .prepare(
      `
      SELECT task_id AS taskId, startTime, duration
      FROM sessions
      WHERE task_id IS NOT NULL AND task_id > 0 AND COALESCE(duration, 0) > 0
    `
    )
    .all();

  const planRows = db
    .prepare(
      `
      SELECT
        COALESCE(pb.task_id, p.task_id) AS taskId,
        COALESCE(p.plan_date, 'unknown') AS planDate,
        p.updated_at AS updatedAt,
        COALESCE(SUM(pb.actual_seconds), 0) AS totalSeconds
      FROM plan_blocks pb
      LEFT JOIN plans p ON pb.plan_id = p.id
      WHERE COALESCE(pb.task_id, p.task_id) IS NOT NULL
        AND COALESCE(pb.task_id, p.task_id) > 0
        AND COALESCE(pb.actual_seconds, 0) > 0
      GROUP BY COALESCE(pb.task_id, p.task_id), p.id
    `
    )
    .all();

  const taskData = new Map();
  const ensureTask = (taskId) => {
    let entry = taskData.get(taskId);
    if (!entry) {
      entry = {
        sessionsByDate: new Map(),
        windows: [],
        unknownPlanSecs: 0,
      };
      taskData.set(taskId, entry);
    }
    return entry;
  };

  for (const row of sessionRows) {
    const taskId = Number(row.taskId);
    const dateKey = toLocalDateKey(row.startTime);
    const entry = ensureTask(taskId);
    entry.sessionsByDate.set(
      dateKey,
      (entry.sessionsByDate.get(dateKey) || 0) + Math.max(0, Number(row.duration || 0))
    );
  }

  for (const row of planRows) {
    const taskId = Number(row.taskId);
    const secs = Math.max(0, Number(row.totalSeconds || 0));
    if (secs <= 0) continue;
    const entry = ensureTask(taskId);
    const startKey = String(row.planDate || "unknown");
    const updatedKey = parseSqlTimestampToDateKey(row.updatedAt);

    if (!isIsoDateKey(startKey)) {
      entry.unknownPlanSecs += secs;
      continue;
    }

    const endKey = isIsoDateKey(updatedKey) && updatedKey >= startKey ? updatedKey : startKey;
    entry.windows.push({ start: startKey, end: endKey, planSecs: secs });
  }

  const map = {};
  for (const [taskId, entry] of taskData.entries()) {
    const mergedWindows = [];
    const sorted = entry.windows.sort((a, b) =>
      a.start !== b.start ? a.start.localeCompare(b.start) : a.end.localeCompare(b.end)
    );
    for (const win of sorted) {
      const last = mergedWindows[mergedWindows.length - 1];
      if (last && win.start <= last.end) {
        if (win.end > last.end) last.end = win.end;
        last.planSecs += win.planSecs;
      } else {
        mergedWindows.push({ start: win.start, end: win.end, planSecs: win.planSecs });
      }
    }

    const consumedSessionDates = new Set();
    let total = 0;

    for (const win of mergedWindows) {
      let windowSessionSecs = 0;
      for (const [dateKey, secs] of entry.sessionsByDate.entries()) {
        if (isIsoDateKey(dateKey) && dateKey >= win.start && dateKey <= win.end) {
          windowSessionSecs += secs;
          consumedSessionDates.add(dateKey);
        }
      }
      total += Math.max(windowSessionSecs, win.planSecs);
    }

    let unknownSessionSecs = 0;
    for (const [dateKey, secs] of entry.sessionsByDate.entries()) {
      if (consumedSessionDates.has(dateKey)) continue;
      if (!isIsoDateKey(dateKey)) {
        unknownSessionSecs += secs;
      } else {
        total += secs;
      }
    }
    total += Math.max(unknownSessionSecs, entry.unknownPlanSecs);

    map[taskId] = Math.round(total);
  }
  return map;
}

function getActivityAnalytics(daysBack = 1) {
  const startOfWindow = new Date();
  startOfWindow.setHours(0, 0, 0, 0);
  if (daysBack > 1) {
    startOfWindow.setDate(startOfWindow.getDate() - (daysBack - 1));
  }

  const sessions = getSessionsSince(startOfWindow.toISOString());

  let totalTrackedSeconds = 0;
  let productiveSeconds = 0;
  let communicationSeconds = 0;
  let distractionSeconds = 0;
  let otherSeconds = 0;
  let contextSwitches = 0;
  let interruptionCount = 0;
  let longestFocusStreakSeconds = 0;
  let currentStreakSeconds = 0;
  let prevSession = null;

  const hourlyBreakdown = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    productiveSeconds: 0,
    distractionSeconds: 0,
    totalSeconds: 0,
  }));

  for (const s of sessions) {
    const dur = Math.max(0, Number(s.duration || 0));
    const cat = String(s.category || "other").toLowerCase();
    const hour = new Date(s.startTime).getHours();

    totalTrackedSeconds += dur;
    if (hourlyBreakdown[hour]) {
      hourlyBreakdown[hour].totalSeconds += dur;
    }

    if (PRODUCTIVE_CATEGORIES.has(cat)) {
      productiveSeconds += dur;
      if (hourlyBreakdown[hour]) hourlyBreakdown[hour].productiveSeconds += dur;

      const smallGap =
        prevSession && (new Date(s.startTime) - new Date(prevSession.endTime)) / 1000 <= 120;

      if (
        prevSession &&
        PRODUCTIVE_CATEGORIES.has(String(prevSession.category || "other").toLowerCase()) &&
        smallGap
      ) {
        currentStreakSeconds += dur;
      } else {
        currentStreakSeconds = dur;
      }
      if (currentStreakSeconds > longestFocusStreakSeconds) {
        longestFocusStreakSeconds = currentStreakSeconds;
      }
    } else if (cat === "entertainment") {
      distractionSeconds += dur;
      if (hourlyBreakdown[hour]) hourlyBreakdown[hour].distractionSeconds += dur;
      if (dur <= 300) interruptionCount += 1;
      currentStreakSeconds = 0;
    } else if (cat === "communication") {
      communicationSeconds += dur;
      if (dur <= 300) interruptionCount += 1;
      currentStreakSeconds = 0;
    } else {
      otherSeconds += dur;
      currentStreakSeconds = 0;
    }

    if (
      prevSession &&
      (prevSession.app !== s.app || String(prevSession.category || "other").toLowerCase() !== cat)
    ) {
      contextSwitches += 1;
    }

    prevSession = s;
  }

  return {
    windowStart: startOfWindow.toISOString(),
    timeline: sessions,
    totals: {
      totalTrackedSeconds,
      productiveSeconds,
      communicationSeconds,
      distractionSeconds,
      otherSeconds,
      contextSwitches,
      interruptionCount,
      longestFocusStreakSeconds,
    },
    hourlyBreakdown,
  };
}

function getRecentUnlinkedSessions(limit = 30) {
  const db = getDb();
  return db
    .prepare(
      `
      SELECT * FROM sessions
      WHERE work_block_id IS NULL
      ORDER BY startTime ASC
      LIMIT ?
    `
    )
    .all(limit);
}

function getUnassignedSessions() {
  const db = getDb();
  return db.prepare(`SELECT * FROM sessions WHERE task_id IS NULL ORDER BY startTime ASC`).all();
}

function getUnmatchedSessions() {
  const db = getDb();
  return db
    .prepare(`SELECT * FROM sessions WHERE task_id IS NULL OR task_id = -1 ORDER BY startTime ASC`)
    .all();
}

function assignTask(sessionId, taskId) {
  const db = getDb();
  const res = db.prepare(`UPDATE sessions SET task_id = ? WHERE id = ?`).run(taskId, sessionId);
  return res.changes;
}

function linkSessionsToWorkBlock(sessionIds = [], workBlockId) {
  if (!sessionIds.length) return;
  const db = getDb();
  const stmt = db.prepare(`UPDATE sessions SET work_block_id = ? WHERE id = ?`);
  db.exec("BEGIN");
  try {
    for (const id of sessionIds) {
      stmt.run(workBlockId, id);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

function assignTaskToWorkBlockSessions(workBlockId, taskId) {
  const db = getDb();
  const res = db
    .prepare(`UPDATE sessions SET task_id = ? WHERE work_block_id = ?`)
    .run(taskId, workBlockId);
  return res.changes;
}

function clearSessions() {
  const db = getDb();
  db.exec(`DELETE FROM sessions`);
}

function correctSessionCategory(sessionId, newCategory) {
  const normalized = String(newCategory || "")
    .trim()
    .toLowerCase();
  if (!VALID_CATEGORIES.has(normalized)) {
    throw new Error(`Invalid category: ${newCategory}`);
  }

  const db = getDb();
  const session = db.prepare(`SELECT * FROM sessions WHERE id = ?`).get(sessionId);
  if (!session) return null;

  const signature = buildActivitySignature({
    app: session.app,
    domain: session.domain || "",
    title: session.title || "",
  });

  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

  db.exec("BEGIN");
  try {
    db.prepare(
      `
      UPDATE sessions
      SET category = ?,
          confidence = 1.0,
          rationale = 'Corrected manually by user',
          classificationSource = 'user-correction'
      WHERE id = ?
    `
    ).run(normalized, sessionId);

    db.prepare(
      `
      INSERT INTO corrections (session_id, signature_hash, old_category, new_category)
      VALUES (?, ?, ?, ?)
    `
    ).run(sessionId, signature.hash, session.category || null, normalized);

    activityCategoryRepository.saveSignature({
      signatureHash: signature.hash,
      app: signature.app,
      domain: signature.domain,
      pattern: signature.pattern,
      category: normalized,
      confidence: 1.0,
      rationale: "Learned from your manual correction",
      source: "user",
      expiresAt,
    });

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return db
    .prepare(
      `
      SELECT s.*, t.title AS task_title
      FROM sessions s
      LEFT JOIN tasks t ON s.task_id = t.id
      WHERE s.id = ?
    `
    )
    .get(sessionId);
}

module.exports = {
  saveSession,
  updateSessionCheckpoint,
  getSessions,
  getSessionsSince,
  getTaskTrackedSeconds,
  getActivityAnalytics,
  getRecentUnlinkedSessions,
  getUnassignedSessions,
  getUnmatchedSessions,
  assignTask,
  linkSessionsToWorkBlock,
  assignTaskToWorkBlockSessions,
  correctSessionCategory,
  clearSessions,
};
