const { getDb } = require("./database");

function logPrivacyEvent({
  timestamp,
  provider,
  model,
  reason,
  payloadSent,
  withheldFields,
  status,
  latencyMs = 0,
}) {
  const db = getDb();
  const res = db
    .prepare(
      `
      INSERT INTO ai_privacy_ledger (
        timestamp, provider, model, reason, payload_sent, withheld_fields, status, latency_ms
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `
    )
    .run(
      timestamp || new Date().toISOString(),
      provider,
      model,
      reason,
      payloadSent,
      withheldFields,
      status,
      latencyMs
    );
  return Number(res.lastInsertRowid);
}

function getPrivacyLedger(limit = 100) {
  const db = getDb();
  return db
    .prepare(
      `
      SELECT id, timestamp, provider, model, reason, payload_sent AS payloadSent,
             withheld_fields AS withheldFields, status, latency_ms AS latencyMs
      FROM ai_privacy_ledger
      ORDER BY timestamp DESC
      LIMIT ?
    `
    )
    .all(limit);
}

function clearPrivacyLedger() {
  const db = getDb();
  db.exec(`DELETE FROM ai_privacy_ledger`);
}

module.exports = {
  logPrivacyEvent,
  getPrivacyLedger,
  clearPrivacyLedger,
};
