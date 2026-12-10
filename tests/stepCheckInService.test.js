const test = require("node:test");
const assert = require("node:assert/strict");

const { StepCheckInService } = require("../ai/stepCheckInService");

function makeLocalTime(hour, minute) {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return d;
}

test("StepCheckInService triggers on duration or endTime (whichever happens first) and re-arms on extend", () => {
  const svc = new StepCheckInService();
  const block = {
    id: 12,
    planId: 3,
    taskId: 7,
    stepId: 4,
    title: "Build UI popup",
    startTime: "19:20",
    endTime: "19:25", // 5 min = 300s
    status: "in_progress",
    actualSeconds: 0,
  };

  // Start at 19:20 -> not expired yet
  svc.armBlock(block, { now: makeLocalTime(19, 20) });
  let evalRes = svc.evaluate({
    block: { ...block, actualSeconds: 120 },
    now: makeLocalTime(19, 22),
  });
  assert.strictEqual(evalRes.shouldNotify, false);
  assert.strictEqual(evalRes.checkIn, null);

  // Clock reaches 19:25 before 300s tracked -> triggers on end_time_reached
  evalRes = svc.evaluate({ block: { ...block, actualSeconds: 180 }, now: makeLocalTime(19, 25) });
  assert.strictEqual(evalRes.shouldNotify, true);
  assert.strictEqual(evalRes.checkIn.triggerReason, "end_time_reached");

  // Re-evaluating same window does not spam duplicate notifications
  const repeat = svc.evaluate({
    block: { ...block, actualSeconds: 185 },
    now: makeLocalTime(19, 25),
  });
  assert.strictEqual(repeat.shouldNotify, false);

  // Extending by 10m updates endTime to 19:35 and re-arms for +10m
  const extended = { ...block, endTime: "19:35", actualSeconds: 185 };
  svc.armBlock(extended, { now: makeLocalTime(19, 25), extendMinutes: 10 });
  assert.strictEqual(svc.getActiveCheckIn(), null);

  // Before 19:35 and before 185 + 600 = 785s -> stays silent
  const midExtend = svc.evaluate({
    block: { ...extended, actualSeconds: 600 },
    now: makeLocalTime(19, 32),
  });
  assert.strictEqual(midExtend.shouldNotify, false);

  // Reaches extended duration (785s) at 19:33 before 19:35 -> triggers duration_reached
  const doneExtend = svc.evaluate({
    block: { ...extended, actualSeconds: 785 },
    now: makeLocalTime(19, 33),
  });
  assert.strictEqual(doneExtend.shouldNotify, true);
  assert.strictEqual(doneExtend.checkIn.triggerReason, "duration_reached");
});

test("StepCheckInService guards late starts and respects manual dismiss", () => {
  const svc = new StepCheckInService();
  const lateBlock = {
    id: 22,
    planId: 4,
    taskId: 8,
    stepId: null,
    title: "Evening verification",
    startTime: "19:20",
    endTime: "19:25", // Already in the past when started at 20:00
    status: "in_progress",
    actualSeconds: 60,
  };

  svc.armBlock(lateBlock, { now: makeLocalTime(20, 0) });

  // At t+60s (120s total, < 60 + 300 = 360s), should NOT trigger immediately
  const earlyCheck = svc.evaluate({
    block: { ...lateBlock, actualSeconds: 120 },
    now: makeLocalTime(20, 1),
  });
  assert.strictEqual(earlyCheck.shouldNotify, false);

  // Triggers once full 5m elapsed since late start (360s)
  const readyCheck = svc.evaluate({
    block: { ...lateBlock, actualSeconds: 360 },
    now: makeLocalTime(20, 6),
  });
  assert.strictEqual(readyCheck.shouldNotify, true);
  assert.strictEqual(readyCheck.checkIn.triggerReason, "duration_reached");

  // Dismissing clears active check-in and suppresses repeats for that signature
  assert.strictEqual(svc.dismiss(22), null);
  const afterDismiss = svc.evaluate({
    block: { ...lateBlock, actualSeconds: 400 },
    now: makeLocalTime(20, 7),
  });
  assert.strictEqual(afterDismiss.shouldNotify, false);
});
