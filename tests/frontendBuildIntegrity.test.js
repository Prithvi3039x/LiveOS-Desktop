const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("frontend Vite build config, CSS classes, and electron-builder rules are properly configured", () => {
  const rootDir = path.join(__dirname, "..");
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
  const viteCfg = fs.readFileSync(path.join(rootDir, "frontend", "vite.config.ts"), "utf8");
  const cssSrc = fs.readFileSync(path.join(rootDir, "frontend", "src", "index.css"), "utf8");

  assert.strictEqual(pkg.name, "liveos-desktop");
  assert.strictEqual(pkg.build.appId, "com.liveos.desktop");
  assert.ok(pkg.build.files.includes("!**/*.db"));
  assert.ok(pkg.build.files.includes("!.env"));
  assert.ok(pkg.build.files.includes("!.local-data/**"));
  assert.ok(pkg.build.files.includes("build/**/*"));
  assert.strictEqual(pkg.build.win.icon, "build/icon.ico");
  assert.ok(fs.existsSync(path.join(rootDir, "build", "icon.ico")));
  assert.ok(fs.existsSync(path.join(rootDir, "build", "icon.png")));
  assert.ok(fs.existsSync(path.join(rootDir, "build", "tray.png")));
  assert.ok(pkg.build.asarUnpack.includes("node_modules/get-windows/**"));

  // Relative asset base required for Electron file:// dist loading
  assert.ok(/base:\s*['"]\.\/['"]/.test(viteCfg));

  assert.ok(cssSrc.includes("html.liveos-widget-mode"));
  assert.ok(cssSrc.includes(".timeline-scroll"));
  assert.ok(cssSrc.includes(".liveos-switch"));
});
