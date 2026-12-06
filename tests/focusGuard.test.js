const test = require("node:test");
const assert = require("node:assert/strict");

const { FocusGuard } = require("../ai/focusGuard");

test("FocusGuard tracks drift, fires cooldown-gated nudges, resets on task, and logs guided block time", () => {
  const guard = new FocusGuard();
  assert.strictEqual(
    guard.evaluate({ category: "entertainment", app: "Netflix" }).shouldNotify,
    false
  );

  const started = guard.startFocus({ id: 7, title: "DevFest Prototype", context: "Personal" }, 30, {
    planBlockId: 42,
    stepId: 5,
    stepTitle: "Build Focus Banner",
  });
  assert.strictEqual(started.activePlanBlock.id, 42);

  // On-task work returns onTaskDeltaSeconds and keeps drift at 0
  guard.lastEvaluatedAt = Date.now() - 10_000;
  const onTask = guard.evaluate({
    category: "development",
    app: "Code",
    title: "FocusBanner.tsx",
    idle: false,
  });
  assert.strictEqual(onTask.shouldNotify, false);
  assert.ok(onTask.onTaskDeltaSeconds >= 9);

  // Idle pauses drift accumulation without notifying
  guard.lastEvaluatedAt = Date.now() - 12_000;
  assert.strictEqual(guard.evaluate({ idle: true }).onTaskDeltaSeconds, 0);

  // Sustained distraction crosses threshold and triggers notification once inside cooldown window
  let nudgeResult = null;
  for (let i = 0; i < 3; i++) {
    guard.lastEvaluatedAt = Date.now() - 12_000;
    nudgeResult = guard.evaluate({
      category: "entertainment",
      app: "YouTube",
      title: "Gaming Highlights",
      idle: false,
    });
  }
  assert.strictEqual(nudgeResult.shouldNotify, true);
  assert.strictEqual(guard.getState().isDrifting, true);
  assert.ok(nudgeResult.notificationTitle.includes("Build Focus Banner"));

  // Immediate repeat distraction does not spam notifications inside 3-minute cooldown
  guard.lastEvaluatedAt = Date.now() - 10_000;
  const suppressed = guard.evaluate({
    category: "entertainment",
    app: "Netflix",
    title: "Show",
    idle: false,
  });
  assert.strictEqual(suppressed.shouldNotify, false);

  // Returning to productive category resets drift immediately
  guard.lastEvaluatedAt = Date.now() - 5_000;
  guard.evaluate({ category: "development", app: "Code", title: "main.js", idle: false });
  assert.strictEqual(guard.getState().isDrifting, false);
  assert.strictEqual(guard.getState().driftSeconds, 0);

  const stopped = guard.stopFocus();
  assert.strictEqual(stopped.activeTask, null);
  assert.strictEqual(stopped.activePlanBlock, null);
});
