const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("repository includes 5+ KB README, MIT LICENSE, .env.example, .gitignore secrets guard, and 5 docs", () => {
  const rootDir = path.join(__dirname, "..");
  const readme = fs.readFileSync(path.join(rootDir, "README.md"), "utf8");
  const gitignore = fs.readFileSync(path.join(rootDir, ".gitignore"), "utf8");
  const license = fs.readFileSync(path.join(rootDir, "LICENSE"), "utf8");
  const envExample = fs.readFileSync(path.join(rootDir, ".env.example"), "utf8");

  assert.ok(Buffer.byteLength(readme, "utf8") >= 5000, "README.md should be at least 5 KB");
  assert.ok(license.includes("MIT License"));
  assert.ok(envExample.includes("GEMINI_API_KEY="));

  for (const ignored of ["node_modules/", "dist/", ".env", "*.db"]) {
    assert.ok(gitignore.includes(ignored), `Missing .gitignore rule: ${ignored}`);
  }

  const expectedDocs = [
    "ARCHITECTURE.md",
    "HYBRID_AI_PIPELINE.md",
    "PRIVACY_AND_REDACTION.md",
    "FIGMA_FLOWS_AND_UI.md",
    "IPC_AND_BROWSER_BRIDGE.md",
  ];
  for (const docFile of expectedDocs) {
    const full = path.join(rootDir, "docs", docFile);
    assert.ok(fs.existsSync(full), `Missing doc: docs/${docFile}`);
    assert.ok(readme.includes(`./docs/${docFile}`), `README missing link to docs/${docFile}`);
  }
});
