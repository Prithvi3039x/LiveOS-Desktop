const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

function importFrontendModule(relPath) {
  const fullPath = path.join(__dirname, "..", "frontend", relPath);
  return import(pathToFileURL(fullPath).href);
}

test("formatDuration formats seconds into h m s labels cleanly", async () => {
  const { formatDuration } = await importFrontendModule("src/utils/formatTime.ts");
  assert.strictEqual(formatDuration(0), "0h 0m 0s");
  assert.strictEqual(formatDuration(95), "0h 1m 35s");
  assert.strictEqual(formatDuration(3665), "1h 1m 5s");
});

test("categoryTheme covers all 7 LiveOS productivity categories and falls back safely", async () => {
  const { CATEGORY_THEME, getCategoryTheme } = await importFrontendModule(
    "src/utils/categoryTheme.ts"
  );
  const expectedKeys = [
    "development",
    "productivity",
    "education",
    "research",
    "communication",
    "entertainment",
    "other",
  ];
  assert.deepStrictEqual(Object.keys(CATEGORY_THEME), expectedKeys);
  assert.strictEqual(getCategoryTheme("DEVELOPMENT").label, "Development");
  assert.strictEqual(getCategoryTheme("entertainment").label, "Off-task");
  assert.strictEqual(getCategoryTheme("unknown-cat").label, "Other");
  assert.strictEqual(getCategoryTheme(null).label, "Other");
});

test("planning constants match Figma task metadata enums", async () => {
  const planning = await importFrontendModule("src/types/planning.ts");
  assert.deepStrictEqual(planning.PRIORITIES, ["High", "Medium", "Low"]);
  assert.deepStrictEqual(planning.DIFFICULTIES, ["Easy", "Medium", "Hard"]);
  assert.deepStrictEqual(planning.CONTEXTS, ["College", "Personal", "Job", "Research", "Health"]);
  assert.deepStrictEqual(planning.TIME_OF_DAY, ["Morning", "Afternoon", "Night"]);
  assert.strictEqual(planning.ENERGY_LEVELS.length, 4);
});
