const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("renderer respects Electron sandbox isolation and Figma section navigation routes", () => {
  const srcDir = path.join(__dirname, "..", "frontend", "src");
  const appSrc = fs.readFileSync(path.join(srcDir, "App.tsx"), "utf8");
  const sidebarSrc = fs.readFileSync(path.join(srcDir, "components", "Sidebar.tsx"), "utf8");
  const widgetSrc = fs.readFileSync(path.join(srcDir, "components", "FloatingWidget.tsx"), "utf8");
  const activitySrc = fs.readFileSync(path.join(srcDir, "components", "ActivityPanel.tsx"), "utf8");
  const focusRulesSrc = fs.readFileSync(
    path.join(srcDir, "components", "FocusRulesCard.tsx"),
    "utf8"
  );
  const constraintsSrc = fs.readFileSync(
    path.join(srcDir, "components", "ConstraintsSection.tsx"),
    "utf8"
  );
  const onboardingSrc = fs.readFileSync(
    path.join(srcDir, "components", "OnboardingFlow.tsx"),
    "utf8"
  );
  const checkInModalSrc = fs.readFileSync(
    path.join(srcDir, "components", "StepCheckInModal.tsx"),
    "utf8"
  );

  // Confirm widget hash route, onboarding gate, and Focus Guard metrics/lists
  assert.ok(appSrc.includes('window.location.hash === "#widget"'));
  assert.ok(appSrc.includes("OnboardingFlow"));
  assert.ok(widgetSrc.includes("LiveOS Floating Status Orb"));
  assert.ok(widgetSrc.includes("avoided today"));
  assert.ok(activitySrc.includes("Distractions Avoided"));
  assert.ok(focusRulesSrc.includes("Always Allow during Focus"));
  assert.ok(focusRulesSrc.includes("Strict Distractions"));
  assert.ok(constraintsSrc.includes("Read-Only Calendar Sync"));
  assert.ok(onboardingSrc.includes("floatingWidget"));
  assert.ok(appSrc.includes("StepCheckInModal"));
  assert.ok(widgetSrc.includes("STEP TIME REACHED"));
  assert.ok(checkInModalSrc.includes("completeStepCheckIn"));
  assert.ok(checkInModalSrc.includes("extendStepCheckIn"));
  const geminiSrc = fs.readFileSync(path.join(srcDir, "components", "GeminiSection.tsx"), "utf8");
  assert.ok(geminiSrc.includes("BrowserExtensionCard"));
  assert.ok(onboardingSrc.includes("BrowserExtensionCard"));

  // Confirm all 8 navigation sections exist in both Sidebar and App.tsx
  const expectedSections = [
    "activity",
    "planner",
    "gemini",
    "goals",
    "breakdown",
    "context",
    "constraints",
    "energy",
  ];
  for (const id of expectedSections) {
    assert.ok(sidebarSrc.includes(`"${id}"`), `Missing section in Sidebar: ${id}`);
    assert.ok(appSrc.includes(`case "${id}"`), `Missing route in App.tsx: ${id}`);
  }

  // Ensure renderer source files never directly import Node/Electron SDKs (IPC-only boundary)
  const stack = [srcDir];
  while (stack.length > 0) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        const content = fs.readFileSync(full, "utf8");
        assert.ok(!content.includes('from "electron"'), `Direct electron import in ${entry.name}`);
        assert.ok(
          !content.includes("@google/genai"),
          `Direct Gemini SDK import in renderer ${entry.name}`
        );
      }
    }
  }
});
