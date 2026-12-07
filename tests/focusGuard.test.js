const test = require("node:test");
const assert = require("node:assert/strict");

const { FocusGuard } = require("../ai/focusGuard");

test("FocusGuard tracks 3-zone rules, drift notifications, snoozes, and auto-expand/collapse transitions", () => {
  const guard = new FocusGuard();

  // Inactive Focus Guard never interferes with Instagram or WhatsApp
  assert.strictEqual(
    guard.evaluate({
      category: "other",
      app: "Chrome",
      domain: "instagram.com",
      title: "Instagram",
    }).zone,
    "inactive"
  );

  const started = guard.startFocus({ id: 7, title: "DevFest Prototype", context: "Personal" }, 30, {
    planBlockId: 42,
    stepId: 5,
    stepTitle: "Build Focus Banner",
  });
  assert.strictEqual(started.activePlanBlock.id, 42);
  assert.strictEqual(started.zone, "allowed");

  // Zone 1 (Allowed silently): IDEs, Stack Overflow, localhost, unknown docs, and YouTube tutorials
  for (const allowedInput of [
    { category: "development", app: "Code", title: "FocusBanner.tsx" },
    { category: "development", app: "Chrome", domain: "stackoverflow.com", title: "Electron IPC" },
    { category: "development", app: "Chrome", domain: "localhost:5173", title: "LiveOS UI" },
    { category: "other", app: "Chrome", domain: "vitejs.dev", title: "Getting Started Guide" },
    { category: "education", app: "Chrome", domain: "youtube.com", title: "System Design Lecture" },
    {
      category: "other",
      app: "Chrome",
      domain: "developers.facebook.com",
      title: "Meta Graph API Docs",
    },
  ]) {
    guard.lastEvaluatedAt = Date.now() - 5_000;
    const res = guard.evaluate({ ...allowedInput, idle: false });
    assert.strictEqual(
      res.zone,
      "allowed",
      `Expected allowed for ${allowedInput.domain || allowedInput.app}`
    );
    assert.strictEqual(res.shouldAutoExpandOrb, false);
    assert.strictEqual(res.shouldNotify, false);
    assert.ok(res.onTaskDeltaSeconds >= 4);
  }

  // Idle pauses drift and focus accumulation cleanly
  guard.lastEvaluatedAt = Date.now() - 12_000;
  assert.strictEqual(guard.evaluate({ idle: true }).onTaskDeltaSeconds, 0);

  // Tier 1 (Communication): WhatsApp Web triggers warning & auto-expands Orb once
  guard.lastEvaluatedAt = Date.now() - 4_000;
  const whatsappWarn = guard.evaluate({
    category: "communication",
    app: "Google Chrome",
    domain: "web.whatsapp.com",
    title: "WhatsApp",
    idle: false,
  });
  assert.strictEqual(whatsappWarn.zone, "tier1_warning");
  assert.strictEqual(whatsappWarn.shouldAutoExpandOrb, true);
  assert.strictEqual(whatsappWarn.onTaskDeltaSeconds, 0);
  assert.strictEqual(whatsappWarn.state.targetKey, "domain:web.whatsapp.com");

  // Subsequent ticks on the same tab do not re-force Orb expansion if user minimized it
  guard.lastEvaluatedAt = Date.now() - 3_000;
  const whatsappRepeat = guard.evaluate({
    category: "communication",
    app: "Google Chrome",
    domain: "web.whatsapp.com",
    title: "WhatsApp",
    idle: false,
  });
  assert.strictEqual(whatsappRepeat.zone, "tier1_warning");
  assert.strictEqual(whatsappRepeat.shouldAutoExpandOrb, false);

  // Snooze (Ignore 5m) switches target to snoozed and clears alert
  const snoozedState = guard.snoozeTarget("domain:web.whatsapp.com", 5);
  assert.strictEqual(snoozedState.zone, "snoozed");
  assert.strictEqual(snoozedState.activeSnoozes.length, 1);

  guard.lastEvaluatedAt = Date.now() - 4_000;
  const whileSnoozed = guard.evaluate({
    category: "communication",
    app: "Google Chrome",
    domain: "web.whatsapp.com",
    title: "WhatsApp",
    idle: false,
  });
  assert.strictEqual(whileSnoozed.zone, "snoozed");
  assert.strictEqual(whileSnoozed.shouldAutoExpandOrb, false);

  // Clearing snooze restores warning when revisited
  guard.clearSnooze("domain:web.whatsapp.com");
  guard.lastEvaluatedAt = Date.now() - 3_000;
  assert.strictEqual(
    guard.evaluate({
      category: "communication",
      app: "Google Chrome",
      domain: "web.whatsapp.com",
      title: "WhatsApp",
      idle: false,
    }).zone,
    "tier1_warning"
  );

  // Tier 2 (Social / Distraction Feeds): Instagram triggers red tier2_social immediately with tabId
  guard.lastEvaluatedAt = Date.now() - 3_000;
  const instaFirst = guard.evaluate({
    category: "other",
    app: "Google Chrome",
    domain: "www.instagram.com",
    title: "Instagram Reels",
    tabId: 88,
    idle: false,
  });
  assert.strictEqual(instaFirst.zone, "tier2_social");
  assert.strictEqual(instaFirst.shouldAutoExpandOrb, true);
  assert.strictEqual(instaFirst.state.targetLabel, "Instagram Reels");
  assert.strictEqual(instaFirst.state.targetDomain, "instagram.com");
  assert.strictEqual(instaFirst.state.targetTabId, 88);
  assert.strictEqual(instaFirst.state.canCloseTab, true);

  // YouTube #shorts also classifies immediately into tier2_social with pure targetDomain
  guard.lastEvaluatedAt = Date.now() - 3_000;
  const shortsCheck = guard.evaluate({
    category: "other",
    app: "Google Chrome",
    domain: "youtube.com",
    title: "Comedy #shorts",
    tabId: 91,
    idle: false,
  });
  assert.strictEqual(shortsCheck.zone, "tier2_social");
  assert.strictEqual(shortsCheck.state.targetLabel, "YouTube Shorts");
  assert.strictEqual(shortsCheck.state.targetDomain, "youtube.com");
  assert.strictEqual(shortsCheck.state.canCloseTab, true);

  // Desktop distraction (non-browser) reports targetType desktop and canCloseTab false
  guard.lastEvaluatedAt = Date.now() - 3_000;
  const desktopDistraction = guard.evaluate({
    category: "entertainment",
    app: "Netflix",
    title: "Netflix Desktop",
    tabId: 91,
    idle: false,
  });
  assert.strictEqual(desktopDistraction.zone, "tier2_social");
  assert.strictEqual(desktopDistraction.state.targetType, "desktop");
  assert.strictEqual(desktopDistraction.state.targetTabId, null);
  assert.strictEqual(desktopDistraction.state.canCloseTab, false);

  // Reset drift via productive work before testing sustained 30s notification threshold
  guard.lastEvaluatedAt = Date.now() - 3_000;
  assert.strictEqual(
    guard.evaluate({ category: "development", app: "Code", title: "index.ts", idle: false }).zone,
    "allowed"
  );

  // Sustained entertainment crosses threshold and triggers notification once inside cooldown window
  let nudgeResult = null;
  for (let i = 0; i < 3; i++) {
    guard.lastEvaluatedAt = Date.now() - 12_000;
    nudgeResult = guard.evaluate({
      category: "entertainment",
      app: "YouTube",
      domain: "youtube.com",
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
    domain: "netflix.com",
    title: "Show",
    idle: false,
  });
  assert.strictEqual(suppressed.shouldNotify, false);

  // Returning to productive category resets drift and requests Orb auto-collapse
  guard.lastEvaluatedAt = Date.now() - 5_000;
  const recovered = guard.evaluate({
    category: "development",
    app: "Code",
    title: "main.js",
    idle: false,
  });
  assert.strictEqual(recovered.zone, "allowed");
  assert.strictEqual(recovered.shouldAutoCollapseOrb, true);
  assert.strictEqual(guard.getState().isDrifting, false);
  assert.strictEqual(guard.getState().driftSeconds, 0);

  const stopped = guard.stopFocus();
  assert.strictEqual(stopped.zone, "inactive");
  assert.strictEqual(stopped.activeTask, null);
  assert.strictEqual(stopped.activePlanBlock, null);
  assert.strictEqual(stopped.activeSnoozes.length, 0);
});

test("FocusGuard allows platforms explicitly named in active goal without false alarms", () => {
  const guard = new FocusGuard();
  guard.startFocus({
    id: 9,
    title: "Follow up on WhatsApp client onboarding",
    context: "Messaging clients",
  });

  guard.lastEvaluatedAt = Date.now() - 5_000;
  const res = guard.evaluate({
    category: "communication",
    app: "Google Chrome",
    domain: "web.whatsapp.com",
    title: "WhatsApp",
    idle: false,
  });
  assert.strictEqual(res.zone, "allowed");
  assert.strictEqual(res.shouldAutoExpandOrb, false);
});
