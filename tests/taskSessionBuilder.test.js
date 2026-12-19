const test = require("node:test");
const assert = require("node:assert/strict");

const builder = require("../ai/taskSessionBuilder");

test("taskSessionBuilder groups contiguous study/dev activity and absorbs brief interruptions", () => {
  const now = Date.now();
  const blocks = builder.buildSessions([
    {
      id: 1,
      app: "YouTube",
      title: "CS229 Lecture 3",
      category: "education",
      startTime: new Date(now).toISOString(),
      endTime: new Date(now + 1_200_000).toISOString(),
      duration: 1200,
    },
    {
      id: 2,
      app: "YouTube",
      title: "Good Riddance Green Day",
      category: "entertainment",
      startTime: new Date(now + 1_205_000).toISOString(),
      endTime: new Date(now + 1_445_000).toISOString(),
      duration: 240,
    },
    {
      id: 3,
      app: "YouTube",
      title: "CS229 Lecture 4",
      category: "education",
      startTime: new Date(now + 1_450_000).toISOString(),
      endTime: new Date(now + 2_950_000).toISOString(),
      duration: 1500,
    },
  ]);

  assert.strictEqual(blocks.length, 1);
  assert.strictEqual(blocks[0].dominantCategory, "education");
  assert.strictEqual(blocks[0].interruptions.length, 1);
  assert.strictEqual(blocks[0].totalDuration, 2700);
  assert.deepStrictEqual(blocks[0].sessionIds, [1, 3]);
});

test("taskSessionBuilder splits blocks after long unrelated diversions", () => {
  const now = Date.now();
  const blocks = builder.buildSessions([
    {
      id: 10,
      app: "Visual Studio Code",
      title: "LiveOS main.js",
      category: "development",
      startTime: new Date(now).toISOString(),
      endTime: new Date(now + 900_000).toISOString(),
      duration: 900,
    },
    {
      id: 11,
      app: "Netflix",
      title: "Movie Night",
      category: "entertainment",
      startTime: new Date(now + 910_000).toISOString(),
      endTime: new Date(now + 2_710_000).toISOString(),
      duration: 1800,
    },
  ]);

  assert.strictEqual(blocks.length, 2);
  assert.strictEqual(blocks[0].dominantCategory, "development");
  assert.strictEqual(blocks[1].dominantCategory, "entertainment");
});

test("taskSessionBuilder does not merge unrelated browser sessions across large gaps or mixed categories", () => {
  const now = Date.now();
  const blocks = builder.buildSessions([
    {
      id: 20,
      app: "Google Chrome",
      title: "React Docs Hooks",
      category: "development",
      startTime: new Date(now).toISOString(),
      endTime: new Date(now + 1_200_000).toISOString(),
      duration: 1200,
    },
    {
      id: 21,
      app: "Google Chrome",
      title: "Terraform State Backend",
      category: "development",
      startTime: new Date(now + 1_200_000 + 2 * 3_600_000).toISOString(),
      endTime: new Date(now + 2_400_000 + 2 * 3_600_000).toISOString(),
      duration: 1200,
    },
    {
      id: 22,
      app: "Brave",
      title: "World Cup Highlights",
      category: "entertainment",
      startTime: new Date(now + 2_430_000 + 2 * 3_600_000).toISOString(),
      endTime: new Date(now + 3_600_000 + 2 * 3_600_000).toISOString(),
      duration: 1170,
    },
  ]);

  assert.strictEqual(blocks.length, 3);
});
