const { getDb } = require("./database");
const sessionRepository = require("./sessionRepository");
const workBlockRepository = require("./workBlockRepository");

function createProposalIfNew({
  workBlockId = null,
  sessionId = null,
  proposedTaskId,
  confidence,
  evidence,
  model,
}) {
  const db = getDb();
  if (workBlockId !== null) {
    const existing = db
      .prepare(
        `
        SELECT id FROM task_proposals
        WHERE work_block_id = ? AND proposed_task_id = ?
        LIMIT 1
      `
      )
      .get(workBlockId, proposedTaskId);
    if (existing) return existing;
  }

  const res = db
    .prepare(
      `
      INSERT INTO task_proposals (
        work_block_id, session_id, proposed_task_id, confidence, evidence, model, status
      )
      VALUES (?, ?, ?, ?, ?, ?, 'pending')
    `
    )
    .run(workBlockId, sessionId, proposedTaskId, confidence, evidence, model);

  return { id: Number(res.lastInsertRowid) };
}

function getProposals(status = null, limit = 50) {
  const db = getDb();
  const query = status
    ? `
      SELECT tp.*, t.title AS task_title, wb.start_time, wb.end_time, wb.total_duration, wb.apps_json, wb.summary
      FROM task_proposals tp
      JOIN tasks t ON tp.proposed_task_id = t.id
      LEFT JOIN work_blocks wb ON tp.work_block_id = wb.id
      WHERE tp.status = ?
      ORDER BY tp.created_at DESC
      LIMIT ?
    `
    : `
      SELECT tp.*, t.title AS task_title, wb.start_time, wb.end_time, wb.total_duration, wb.apps_json, wb.summary
      FROM task_proposals tp
      JOIN tasks t ON tp.proposed_task_id = t.id
      LEFT JOIN work_blocks wb ON tp.work_block_id = wb.id
      ORDER BY tp.created_at DESC
      LIMIT ?
    `;

  const rows = status ? db.prepare(query).all(status, limit) : db.prepare(query).all(limit);

  return rows.map((row) => ({
    id: row.id,
    workBlockId: row.work_block_id,
    sessionId: row.session_id,
    proposedTaskId: row.proposed_task_id,
    taskTitle: row.task_title,
    confidence: row.confidence,
    evidence: row.evidence,
    model: row.model,
    status: row.status,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
    blockSummary: row.summary || null,
    blockDuration: row.total_duration || null,
    blockApps: row.apps_json ? JSON.parse(row.apps_json) : [],
  }));
}

function resolveProposal(proposalId, decision) {
  if (decision !== "accepted" && decision !== "rejected") {
    throw new Error("Invalid proposal decision. Must be 'accepted' or 'rejected'.");
  }

  const db = getDb();
  const proposal = db.prepare(`SELECT * FROM task_proposals WHERE id = ?`).get(proposalId);

  if (!proposal) return null;

  db.exec("BEGIN");
  try {
    db.prepare(
      `
      UPDATE task_proposals
      SET status = ?, resolved_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `
    ).run(decision, proposalId);

    if (decision === "accepted") {
      if (proposal.work_block_id) {
        workBlockRepository.assignTaskToWorkBlock(
          proposal.work_block_id,
          proposal.proposed_task_id
        );
        sessionRepository.assignTaskToWorkBlockSessions(
          proposal.work_block_id,
          proposal.proposed_task_id
        );
      } else if (proposal.session_id) {
        sessionRepository.assignTask(proposal.session_id, proposal.proposed_task_id);
      }
    }

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return getProposals(null, 50).find((p) => p.id === proposalId) || null;
}

function hasProposalsForWorkBlock(workBlockId) {
  if (workBlockId === null || workBlockId === undefined) return false;
  const db = getDb();
  const row = db
    .prepare(`SELECT id FROM task_proposals WHERE work_block_id = ? LIMIT 1`)
    .get(workBlockId);
  return Boolean(row);
}

module.exports = {
  createProposalIfNew,
  hasProposalsForWorkBlock,
  getProposals,
  resolveProposal,
};
