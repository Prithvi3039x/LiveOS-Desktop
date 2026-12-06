const { getDb } = require("./database");

function findSignature(signatureHash) {
  const db = getDb();
  const row = db
    .prepare(
      `
      SELECT * FROM activity_signatures
      WHERE signature_hash = ?
      LIMIT 1
    `
    )
    .get(signatureHash);

  if (!row) return null;
  if (row.expires_at && new Date(row.expires_at) < new Date()) {
    return null;
  }
  return row;
}

function saveSignature({
  signatureHash,
  app,
  domain = "",
  pattern,
  category,
  confidence = 1.0,
  rationale = "",
  source = "gemini",
  expiresAt,
}) {
  const db = getDb();
  db.prepare(
    `
    INSERT INTO activity_signatures (
      signature_hash, app, domain, pattern, category,
      confidence, rationale, source, expires_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(signature_hash) DO UPDATE SET
      category = excluded.category,
      confidence = excluded.confidence,
      rationale = excluded.rationale,
      source = excluded.source,
      expires_at = excluded.expires_at,
      last_used = CURRENT_TIMESTAMP
  `
  ).run(signatureHash, app, domain, pattern, category, confidence, rationale, source, expiresAt);
}

function touchSignature(signatureHash) {
  const db = getDb();
  db.prepare(
    `
    UPDATE activity_signatures
    SET last_used = CURRENT_TIMESTAMP
    WHERE signature_hash = ?
  `
  ).run(signatureHash);
}

function getSignatureCount() {
  const db = getDb();
  const row = db.prepare(`SELECT COUNT(*) AS count FROM activity_signatures`).get();
  return Number(row?.count || 0);
}

// Legacy compatibility exports
function findCategory(identifier, title) {
  const db = getDb();
  const row = db
    .prepare(
      `
      SELECT category FROM activity_categories
      WHERE identifier = ? AND title = ?
      LIMIT 1
    `
    )
    .get(identifier, title);
  return row ? row.category : null;
}

function saveCategory(identifier, title, category) {
  const db = getDb();
  db.prepare(
    `
    INSERT OR IGNORE INTO activity_categories (identifier, title, category)
    VALUES (?, ?, ?)
  `
  ).run(identifier, title, category);
}

function updateLastUsed(identifier, title) {
  const db = getDb();
  db.prepare(
    `
    UPDATE activity_categories
    SET lastUsed = CURRENT_TIMESTAMP
    WHERE identifier = ? AND title = ?
  `
  ).run(identifier, title);
}

module.exports = {
  findSignature,
  saveSignature,
  touchSignature,
  getSignatureCount,
  findCategory,
  saveCategory,
  updateLastUsed,
};
