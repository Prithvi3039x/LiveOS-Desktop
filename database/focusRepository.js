const { getDb } = require("./database");

const VALID_RULE_TYPES = new Set(["allow", "block"]);

function normalizeRulePattern(raw = "") {
  let cleaned = String(raw || "")
    .trim()
    .toLowerCase();

  if (!cleaned) return "";

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(cleaned)) {
    try {
      cleaned = new URL(cleaned).hostname.toLowerCase();
    } catch {
      cleaned = cleaned.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
    }
  }

  cleaned = cleaned
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/^www\./, "")
    .replace(/\.exe$/i, "")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length < 2) return "";
  return cleaned.slice(0, 120);
}

function mapRuleRow(row) {
  return {
    id: row.id,
    pattern: row.pattern,
    ruleType: row.rule_type,
    label: row.label || row.pattern,
    createdAt: row.created_at,
  };
}

function getFocusRules() {
  const db = getDb();
  const rows = db
    .prepare(
      `
      SELECT id, pattern, rule_type, label, created_at
      FROM focus_rules
      ORDER BY id DESC
    `
    )
    .all();

  const mapped = rows.map(mapRuleRow);
  return {
    allow: mapped.filter((r) => r.ruleType === "allow"),
    block: mapped.filter((r) => r.ruleType === "block"),
  };
}

function upsertFocusRule({ pattern, ruleType, label = null } = {}) {
  const normalized = normalizeRulePattern(pattern);
  if (!normalized) {
    throw new Error("Enter a valid domain or app name (e.g., reddit.com or spotify).");
  }
  const type = String(ruleType || "")
    .trim()
    .toLowerCase();
  if (!VALID_RULE_TYPES.has(type)) {
    throw new Error("Invalid focus rule type. Expected 'allow' or 'block'.");
  }

  const cleanLabel = label ? String(label).trim().slice(0, 80) : normalized;
  const db = getDb();
  db.prepare(
    `
    INSERT INTO focus_rules (pattern, rule_type, label)
    VALUES (?, ?, ?)
    ON CONFLICT(pattern) DO UPDATE SET
      rule_type = excluded.rule_type,
      label = excluded.label
  `
  ).run(normalized, type, cleanLabel);

  return getFocusRules();
}

function deleteFocusRule(id) {
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    return getFocusRules();
  }
  const db = getDb();
  db.prepare(`DELETE FROM focus_rules WHERE id = ?`).run(numericId);
  return getFocusRules();
}

function recordFocusSave({
  taskId = null,
  targetKey,
  targetLabel = null,
  actionType = "self_corrected",
  createdAt = null,
} = {}) {
  const cleanKey = String(targetKey || "").trim();
  if (!cleanKey) return null;

  const db = getDb();
  const timestamp = createdAt || new Date().toISOString();
  const safeTaskId = Number.isInteger(Number(taskId)) && Number(taskId) > 0 ? Number(taskId) : null;
  const result = db
    .prepare(
      `
      INSERT INTO focus_saves (task_id, target_key, target_label, action_type, created_at)
      VALUES (?, ?, ?, ?, ?)
    `
    )
    .run(
      safeTaskId,
      cleanKey.slice(0, 160),
      targetLabel ? String(targetLabel).slice(0, 120) : null,
      String(actionType || "self_corrected").slice(0, 40),
      timestamp
    );

  return {
    id: Number(result.lastInsertRowid),
    createdAt: timestamp,
  };
}

function getFocusSaveStats() {
  const db = getDb();
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startIso = startOfToday.toISOString();

  const row = db
    .prepare(
      `
      SELECT
        COUNT(*) AS savesTotal,
        COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS savesToday
      FROM focus_saves
    `
    )
    .get(startIso);

  return {
    savesToday: Number(row?.savesToday || 0),
    savesTotal: Number(row?.savesTotal || 0),
  };
}

module.exports = {
  normalizeRulePattern,
  getFocusRules,
  upsertFocusRule,
  deleteFocusRule,
  recordFocusSave,
  getFocusSaveStats,
};
