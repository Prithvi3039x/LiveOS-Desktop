const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { initDatabase, closeDatabase } = require("../database/database");
const signatureRepo = require("../database/activityCategoryRepository");
const ledgerRepo = require("../database/privacyLedgerRepository");

test("activityCategoryRepository caches, updates, expires, and counts signatures", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-cache-repo-"));
  try {
    initDatabase(path.join(tmpDir, "test.db"));

    const futureIso = new Date(Date.now() + 60_000).toISOString();
    signatureRepo.saveSignature({
      signatureHash: "hash-active",
      app: "Chrome",
      domain: "youtube.com",
      pattern: "system design lecture",
      category: "education",
      confidence: 0.92,
      rationale: "Technical lecture",
      source: "gemini:gemini-3.5-flash-lite",
      expiresAt: futureIso,
    });

    const hit = signatureRepo.findSignature("hash-active");
    assert.strictEqual(hit.category, "education");
    assert.strictEqual(signatureRepo.getSignatureCount(), 1);

    signatureRepo.touchSignature("hash-active");

    const pastIso = new Date(Date.now() - 60_000).toISOString();
    signatureRepo.saveSignature({
      signatureHash: "hash-expired",
      app: "Chrome",
      domain: "reddit.com",
      pattern: "memes",
      category: "entertainment",
      confidence: 0.8,
      rationale: "Expired test entry",
      source: "rule",
      expiresAt: pastIso,
    });
    assert.strictEqual(signatureRepo.findSignature("hash-expired"), null);

    signatureRepo.saveCategory("Code", "main.js", "development");
    assert.strictEqual(signatureRepo.findCategory("Code", "main.js"), "development");
  } finally {
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("privacyLedgerRepository logs, orders, and clears audit events", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "liveos-ledger-repo-"));
  try {
    initDatabase(path.join(tmpDir, "test.db"));

    const id1 = ledgerRepo.logPrivacyEvent({
      timestamp: "2026-12-06T09:00:00.000Z",
      provider: "Google Gemini API",
      model: "gemini-3.5-flash-lite",
      reason: "Ambiguous activity classification",
      payloadSent: JSON.stringify({ app: "Chrome" }),
      withheldFields: JSON.stringify(["full URLs"]),
      status: "success",
      latencyMs: 240,
    });
    assert.ok(id1 > 0);

    const id2 = ledgerRepo.logPrivacyEvent({
      timestamp: "2026-12-06T09:05:00.000Z",
      provider: "Google Gemini API",
      model: "gemini-4-hydrogen",
      reason: "Smart daily schedule generation",
      payloadSent: JSON.stringify({ tasks: [] }),
      withheldFields: JSON.stringify(["window titles"]),
      status: "success",
      latencyMs: 410,
    });
    assert.ok(id2 > id1);

    const rows = ledgerRepo.getPrivacyLedger(10);
    assert.strictEqual(rows.length, 2);
    assert.strictEqual(rows[0].reason, "Smart daily schedule generation");

    ledgerRepo.clearPrivacyLedger();
    assert.strictEqual(ledgerRepo.getPrivacyLedger(10).length, 0);
  } finally {
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
