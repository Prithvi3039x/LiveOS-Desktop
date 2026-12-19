const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");

test("preload.js exposes complete liveOS bridge with invoke channels and cleanup listeners", () => {
  const invoked = [];
  const sent = [];
  const listeners = new Map();
  let exposedKey = null;
  let exposedApi = null;

  const mockElectron = {
    contextBridge: {
      exposeInMainWorld(key, api) {
        exposedKey = key;
        exposedApi = api;
      },
    },
    ipcRenderer: {
      invoke(channel, ...args) {
        invoked.push({ channel, args });
        return Promise.resolve({ ok: true });
      },
      send(channel, payload) {
        sent.push({ channel, payload });
      },
      on(channel, fn) {
        listeners.set(channel, fn);
      },
      removeListener(channel, fn) {
        if (listeners.get(channel) === fn) {
          listeners.delete(channel);
        }
      },
    },
  };

  const preloadPath = require.resolve("../preload");
  const originalLoad = Module._load;
  delete require.cache[preloadPath];
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === "electron") return mockElectron;
    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    require("../preload");
  } finally {
    Module._load = originalLoad;
    delete require.cache[preloadPath];
  }

  assert.strictEqual(exposedKey, "liveOS");
  assert.ok(exposedApi && typeof exposedApi === "object");

  const expectedMethods = [
    "getSessions",
    "getActivityAnalytics",
    "getTaskTrackedSeconds",
    "correctSessionCategory",
    "getFocusState",
    "startFocus",
    "stopFocus",
    "snoozeFocusTarget",
    "clearFocusSnooze",
    "getFocusRules",
    "addFocusRule",
    "deleteFocusRule",
    "getFocusStats",
    "closeDistractionTab",
    "returnToWork",
    "getConstraints",
    "getCalendarStatus",
    "connectGoogleCalendar",
    "syncCalendarNow",
    "saveCalendarIcsUrl",
    "importCalendarIcsFile",
    "disconnectCalendar",
    "getTasks",
    "createTask",
    "getKeyStatus",
    "saveAiSettings",
    "completeOnboarding",
    "getWorkBlocks",
    "getProposals",
    "resolveProposal",
    "clarifyGoal",
    "generateGuidedPlan",
    "getActivePlan",
    "savePlan",
    "updatePlanBlock",
    "replanRemaining",
    "getStepGuidance",
    "getStepCheckIn",
    "completeStepCheckIn",
    "extendStepCheckIn",
    "dismissStepCheckIn",
    "onStepCheckInPrompt",
    "setWidgetExpanded",
    "onWidgetExpandedChanged",
    "openMainApp",
    "getExtensionStatus",
    "openExtensionFolder",
    "getStartupSetting",
    "setStartupSetting",
    "getDatabaseInfo",
    "exportDatabaseBackup",
    "restoreDatabaseBackup",
    "getUpdateStatus",
    "checkForUpdates",
    "downloadUpdate",
    "installUpdate",
    "onUpdateStatusChanged",
  ];
  for (const method of expectedMethods) {
    assert.strictEqual(typeof exposedApi[method], "function", `Missing preload method: ${method}`);
  }

  exposedApi.startFocus(7, 90, { planBlockId: 4 });
  assert.deepStrictEqual(invoked[0], {
    channel: "start-focus",
    args: [7, 90, { planBlockId: 4 }],
  });

  exposedApi.snoozeFocusTarget("domain:web.whatsapp.com", 5);
  assert.deepStrictEqual(invoked[1], {
    channel: "snooze-focus-target",
    args: ["domain:web.whatsapp.com", 5],
  });

  exposedApi.clearFocusSnooze("domain:web.whatsapp.com");
  assert.deepStrictEqual(invoked[2], {
    channel: "clear-focus-snooze",
    args: ["domain:web.whatsapp.com"],
  });

  exposedApi.closeDistractionTab();
  assert.deepStrictEqual(invoked[3], {
    channel: "close-distraction-tab",
    args: [],
  });

  exposedApi.returnToWork();
  assert.deepStrictEqual(invoked[4], {
    channel: "return-to-work",
    args: [],
  });

  exposedApi.addFocusRule({ pattern: "reddit.com", ruleType: "block" });
  assert.deepStrictEqual(invoked[5], {
    channel: "add-focus-rule",
    args: [{ pattern: "reddit.com", ruleType: "block" }],
  });

  exposedApi.deleteFocusRule(3);
  assert.deepStrictEqual(invoked[6], {
    channel: "delete-focus-rule",
    args: [3],
  });

  exposedApi.syncCalendarNow();
  assert.deepStrictEqual(invoked[7], {
    channel: "sync-calendar-now",
    args: [],
  });

  exposedApi.moveWidget(120, 240);
  assert.deepStrictEqual(sent[0], {
    channel: "move-widget",
    payload: { x: 120, y: 240 },
  });

  const events = [];
  const unsub = exposedApi.onFocusGuardUpdate((data) => events.push(data));
  listeners.get("focus-guard-update")({}, { isDrifting: true });
  assert.deepStrictEqual(events, [{ isDrifting: true }]);
  unsub();
  assert.strictEqual(listeners.has("focus-guard-update"), false);

  const expandedEvents = [];
  const unsubExpanded = exposedApi.onWidgetExpandedChanged((val) => expandedEvents.push(val));
  listeners.get("widget-expanded-changed")({}, true);
  listeners.get("widget-expanded-changed")({}, false);
  assert.deepStrictEqual(expandedEvents, [true, false]);
  unsubExpanded();
  assert.strictEqual(listeners.has("widget-expanded-changed"), false);
});

test("main.js enforces sandboxed webPreferences and trusted IPC sender checks", () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
  assert.ok(mainSrc.includes("contextIsolation: true"));
  assert.ok(mainSrc.includes("nodeIntegration: false"));
  assert.ok(mainSrc.includes("sandbox: true"));
  assert.ok(mainSrc.includes("function assertTrustedIpcSender"));
  assert.ok(mainSrc.includes("isSelfWindow"));
  assert.ok(mainSrc.includes("requestSingleInstanceLock"));
  assert.ok(mainSrc.includes("new Tray("));
  assert.ok(mainSrc.includes("isQuitting"));
});
