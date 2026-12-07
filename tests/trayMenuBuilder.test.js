const test = require("node:test");
const assert = require("node:assert/strict");

const {
  truncateLabel,
  formatZoneLabel,
  buildTrayPresentation,
} = require("../browser/trayMenuBuilder");

test("trayMenuBuilder formats tooltips, quick-start focus actions, and tray toggles", () => {
  assert.strictEqual(truncateLabel("Short", 10), "Short");
  assert.strictEqual(truncateLabel("Very Long Goal Title Here", 12), "Very Long G…");
  assert.strictEqual(formatZoneLabel("tier2_social"), "Distraction alert");
  assert.strictEqual(formatZoneLabel("tier1_warning"), "Communication check");

  let startedTaskId = null;
  let stopped = false;
  let toggledWidget = false;
  let toggledTracking = false;
  let quitCalled = false;

  const idleTray = buildTrayPresentation({
    focusState: { activeTask: null, zone: "inactive", savesToday: 4 },
    trackingActive: true,
    widgetVisible: true,
    mainWindowVisible: false,
    onboardingCompleted: true,
    tasks: [
      { id: 10, title: "Ship LiveOS Windows Installer" },
      { id: 11, title: "Sync Calendar" },
    ],
    handlers: {
      onStartFocus: (id) => {
        startedTaskId = id;
      },
      onToggleWidget: () => {
        toggledWidget = true;
      },
      onToggleTracking: () => {
        toggledTracking = true;
      },
      onQuit: () => {
        quitCalled = true;
      },
    },
  });

  assert.ok(idleTray.tooltip.includes("Tracking on"));
  assert.ok(idleTray.tooltip.includes("4 avoided today"));
  assert.strictEqual(idleTray.template[1].label, "Distractions avoided today: 4");
  assert.strictEqual(idleTray.template[3].label, "Open LiveOS Dashboard");

  const quickFocus = idleTray.template[4];
  assert.strictEqual(quickFocus.label, "Quick Start Focus");
  assert.strictEqual(quickFocus.submenu.length, 2);
  quickFocus.submenu[0].click();
  assert.strictEqual(startedTaskId, 10);

  idleTray.template[5].click();
  idleTray.template[6].click();
  idleTray.template[8].click();
  assert.strictEqual(toggledWidget, true);
  assert.strictEqual(toggledTracking, true);
  assert.strictEqual(quitCalled, true);

  const activeTray = buildTrayPresentation({
    focusState: {
      activeTask: { id: 10, title: "Ship LiveOS Windows Installer" },
      zone: "tier2_social",
      savesToday: 5,
    },
    trackingActive: true,
    widgetVisible: true,
    mainWindowVisible: true,
    onboardingCompleted: true,
    tasks: [],
    handlers: {
      onStopFocus: () => {
        stopped = true;
      },
    },
  });

  assert.ok(activeTray.template[0].label.includes("Distraction alert"));
  assert.strictEqual(activeTray.template[3].label, "Hide Dashboard Window");
  assert.ok(activeTray.template[4].label.startsWith("End Focus"));
  activeTray.template[4].click();
  assert.strictEqual(stopped, true);
  assert.notStrictEqual(idleTray.signature, activeTray.signature);
});
