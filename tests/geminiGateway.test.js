const test = require("node:test");
const assert = require("node:assert/strict");

const keyStore = require("../ai/keyStore");
const geminiGateway = require("../ai/geminiGateway");

test("geminiGateway enforces Strict Local Mode & cloud permissions via deterministic fallbacks", async () => {
  const origLoadSettings = keyStore.loadSettings;
  const origGetApiKey = keyStore.getApiKey;

  let activeSettings = {
    aiMode: "local_only",
    fastModel: "gemini-3.5-flash-lite",
    reasoningModel: "gemini-4-hydrogen",
    permissions: {
      cloudTaskMatching: true,
      cloudPlanning: true,
      cloudWeeklySummary: true,
    },
  };

  keyStore.loadSettings = () => activeSettings;
  keyStore.getApiKey = () => null;

  try {
    const task = {
      id: 10,
      title: "Build Privacy Ledger Docs",
      context: "Job",
      estimatedHours: 2,
      preferredWorkSession: 45,
    };

    const steps = await geminiGateway.decomposeGoalWithGemini(task);
    assert.ok(Array.isArray(steps) && steps.length >= 3);

    const dayPlan = await geminiGateway.generateDayPlanWithGemini({
      tasks: [task],
      constraints: [{ label: "Lunch", startTime: "13:00", endTime: "14:00" }],
      energyPreferences: [{ timeOfDay: "Morning", energyLevel: "High focus" }],
      currentHour: 9,
    });
    assert.ok(dayPlan.blocks.length >= 1);

    const review = await geminiGateway.generateWeeklyReviewWithGemini({
      tasks: [task],
      trackedSecondsByTask: { 10: 1800 },
      energyPreferences: [{ timeOfDay: "Morning", energyLevel: "High focus" }],
      weeklyAnalytics: {
        totals: { productiveSeconds: 1800, distractionSeconds: 0 },
        hourlyBreakdown: [{ hour: 9, productiveSeconds: 1800, totalSeconds: 1800 }],
      },
    });
    assert.ok(review.headline.includes("Offline Weekly Summary"));

    const clarified = await geminiGateway.clarifyGoalWithGemini({ goalDraft: task });
    assert.strictEqual(clarified.source, "local");

    const guided = await geminiGateway.generateGuidedPlanWithGemini({
      task,
      steps,
      currentHour: 9,
    });
    assert.strictEqual(guided.source, "local");

    const guidance = await geminiGateway.generateStepGuidanceWithGemini({
      task,
      step: { title: "Draft schema notes" },
      blocker: "Overwhelmed / blank page",
    });
    assert.strictEqual(guidance.source, "local");
    assert.strictEqual(guidance.micro_steps.length, 3);

    // Hybrid mode with cloudTaskMatching disabled returns empty proposals safely
    activeSettings = {
      ...activeSettings,
      aiMode: "hybrid",
      permissions: { cloudTaskMatching: false, cloudPlanning: false, cloudWeeklySummary: false },
    };
    const skippedMatch = await geminiGateway.proposeTaskMatchWithGemini(
      { dominantCategory: "development", apps: ["Code"], totalDuration: 300, activities: [] },
      [task]
    );
    assert.deepStrictEqual(skippedMatch, []);
  } finally {
    keyStore.loadSettings = origLoadSettings;
    keyStore.getApiKey = origGetApiKey;
  }
});
