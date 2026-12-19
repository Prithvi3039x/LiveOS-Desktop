const fs = require("fs");
const http = require("http");
const path = require("path");
const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  powerMonitor,
  screen,
  shell,
  Tray,
} = require("electron");

const {
  startBrowserBridge,
  getBrowserContext,
  getBridgeStatus,
  closeBrowserTab,
  closeBrowserBridge,
} = require("./browser/browserBridge");
const { switchBackToWorkWindow } = require("./browser/desktopWindowHelper");
const { buildTrayPresentation } = require("./browser/trayMenuBuilder");
const { initDatabase, closeDatabase } = require("./database/database");
const backupService = require("./database/backupService");
const { createUpdateService } = require("./updater/updateService");
const sessionRepository = require("./database/sessionRepository");
const planningRepository = require("./database/planningRepository");
const planRepository = require("./database/planRepository");
const workBlockRepository = require("./database/workBlockRepository");
const proposalRepository = require("./database/proposalRepository");
const privacyLedgerRepository = require("./database/privacyLedgerRepository");
const activityCategoryRepository = require("./database/activityCategoryRepository");
const focusRepository = require("./database/focusRepository");
const { classifyWithCaching } = require("./ai/categoryService");
const { enqueueSession, rebuildWorkBlocksAndPropose } = require("./ai/taskMatcher");
const { isSensitiveActivity } = require("./ai/redactor");
const { classifyByRules } = require("./ai/rulesEngine");
const focusGuard = require("./ai/focusGuard");
const keyStore = require("./ai/keyStore");
const geminiGateway = require("./ai/geminiGateway");
const planningCoach = require("./ai/planningCoach");
const stepCheckInService = require("./ai/stepCheckInService");
const calendarSyncService = require("./ai/calendarSyncService");

const POLL_INTERVAL_MS = 3000;
const CHECKPOINT_INTERVAL_MS = 60000;
const IDLE_THRESHOLD_SECONDS = 300;
const MIN_SESSION_DURATION_SECONDS = 3;
const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL || "http://localhost:5173";
const ORB_SIZE = 68;
const WIDGET_EXPANDED_WIDTH = 364;
const WIDGET_EXPANDED_HEIGHT = 348;

let win = null;
let widgetWin = null;
let tray = null;
let lastTraySignature = "";
let isQuitting = false;
let trayNoticeShown = false;
let widgetOrbBounds = null;
let widgetExpanded = false;
let widgetAutoExpandedByGuard = false;
let lastEmittedActivity = null;
let currentSession = null;
let trackingTimer = null;
let calendarSyncTimer = null;
let isPolling = false;
let isIdle = false;
let isScreenLocked = false;
let activeWindowFn = null;
let lastWorkWindowId = null;
let lastDistractingWindowId = null;

if (process.platform === "win32") {
  app.setAppUserModelId("com.liveos.desktop");
}

const gotSingleInstanceLock =
  typeof app.requestSingleInstanceLock === "function" ? app.requestSingleInstanceLock() : true;

if (!gotSingleInstanceLock) {
  app.quit();
} else if (typeof app.on === "function") {
  app.on("second-instance", () => {
    showMainWindow().catch((err) => console.warn("Failed to restore main window:", err.message));
  });
}

async function getActiveWindowInfo() {
  if (!activeWindowFn) {
    const mod = await import("get-windows");
    activeWindowFn = mod.activeWindow;
  }
  return activeWindowFn();
}

function isDevServerReachable(urlString) {
  return new Promise((resolve) => {
    const req = http.get(urlString, { timeout: 800 }, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on("error", () => resolve(false));
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function loadFrontend(targetWin, hash = "") {
  const distIndex = path.join(__dirname, "frontend", "dist", "index.html");
  const shouldCheckDev = !app.isPackaged;
  const suffix = hash ? `#${hash}` : "";

  if (shouldCheckDev && (await isDevServerReachable(DEV_SERVER_URL))) {
    await targetWin.loadURL(`${DEV_SERVER_URL}${suffix}`);
  } else if (fs.existsSync(distIndex)) {
    await targetWin.loadFile(distIndex, hash ? { hash } : undefined);
  } else {
    await targetWin.loadURL(`${DEV_SERVER_URL}${suffix}`);
  }
}

function clampBoundsToWorkArea(x, y, width, height) {
  const display = screen.getDisplayNearestPoint({
    x: Math.round(x + width / 2),
    y: Math.round(y + height / 2),
  });
  const area = display.workArea;
  const clampedX = Math.max(area.x, Math.min(area.x + area.width - width, Math.round(x)));
  const clampedY = Math.max(area.y, Math.min(area.y + area.height - height, Math.round(y)));
  return { x: clampedX, y: clampedY, width, height };
}

function getDefaultOrbBounds() {
  const area = screen.getPrimaryDisplay().workArea;
  return {
    x: area.x + area.width - ORB_SIZE - 24,
    y: area.y + area.height - ORB_SIZE - 24,
  };
}

function setWidgetExpandedState(expanded) {
  if (!widgetWin || widgetWin.isDestroyed()) return false;
  const currentBounds = widgetWin.getBounds();

  if (expanded) {
    if (!widgetExpanded) {
      widgetOrbBounds = { x: currentBounds.x, y: currentBounds.y };
    }
    const anchor = widgetOrbBounds || currentBounds;
    const area = screen.getDisplayNearestPoint(anchor).workArea;

    // Open toward center of screen relative to the orb corner so it never clips
    const openLeft = anchor.x + WIDGET_EXPANDED_WIDTH > area.x + area.width;
    const openUp = anchor.y + WIDGET_EXPANDED_HEIGHT > area.y + area.height;
    const targetX = openLeft ? anchor.x + ORB_SIZE - WIDGET_EXPANDED_WIDTH : anchor.x;
    const targetY = openUp ? anchor.y + ORB_SIZE - WIDGET_EXPANDED_HEIGHT : anchor.y;

    const clamped = clampBoundsToWorkArea(
      targetX,
      targetY,
      WIDGET_EXPANDED_WIDTH,
      WIDGET_EXPANDED_HEIGHT
    );
    widgetExpanded = true;
    widgetWin.setBounds(clamped);
    widgetWin.webContents.send("widget-expanded-changed", true);
    return true;
  }

  const restore = widgetOrbBounds || getDefaultOrbBounds();
  const clamped = clampBoundsToWorkArea(restore.x, restore.y, ORB_SIZE, ORB_SIZE);
  widgetExpanded = false;
  widgetOrbBounds = { x: clamped.x, y: clamped.y };
  widgetWin.setBounds(clamped);
  widgetWin.webContents.send("widget-expanded-changed", false);
  return false;
}

async function createWidgetWindow() {
  if (widgetWin && !widgetWin.isDestroyed()) {
    return widgetWin;
  }

  const startPos = widgetOrbBounds || getDefaultOrbBounds();
  const clamped = clampBoundsToWorkArea(startPos.x, startPos.y, ORB_SIZE, ORB_SIZE);
  widgetOrbBounds = { x: clamped.x, y: clamped.y };
  widgetExpanded = false;

  widgetWin = new BrowserWindow({
    x: clamped.x,
    y: clamped.y,
    width: ORB_SIZE,
    height: ORB_SIZE,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  widgetWin.setAlwaysOnTop(true, "floating");
  widgetWin.on("closed", () => {
    widgetWin = null;
    widgetExpanded = false;
    widgetAutoExpandedByGuard = false;
    refreshTrayMenu();
  });

  await loadFrontend(widgetWin, "widget");
  refreshTrayMenu();

  if (widgetWin && !widgetWin.isDestroyed()) {
    if (lastEmittedActivity) {
      widgetWin.webContents.send("current-activity", lastEmittedActivity);
    }
    widgetWin.webContents.send("focus-guard-update", focusGuard.getState());
    widgetWin.webContents.send("widget-expanded-changed", widgetExpanded);
  }

  return widgetWin;
}

function closeWidgetWindow() {
  if (!widgetWin || widgetWin.isDestroyed()) {
    widgetWin = null;
    widgetExpanded = false;
    widgetAutoExpandedByGuard = false;
    return;
  }
  widgetWin.close();
  widgetWin = null;
  widgetExpanded = false;
  widgetAutoExpandedByGuard = false;
  refreshTrayMenu();
}

function getAppIconPath(filename = "icon.png") {
  return path.join(__dirname, "build", filename);
}

function loadNativeAsset(filename) {
  const iconPath = getAppIconPath(filename);
  if (!fs.existsSync(iconPath)) {
    return nativeImage.createEmpty();
  }
  return nativeImage.createFromPath(iconPath);
}

async function showMainWindow() {
  if (!win || win.isDestroyed()) {
    await createWindow();
  } else if (win.isMinimized()) {
    win.restore();
  }
  win.show();
  win.focus();
  refreshTrayMenu();
}

function toggleMainWindowVisibility() {
  if (win && !win.isDestroyed() && win.isVisible() && !win.isMinimized()) {
    win.hide();
    refreshTrayMenu();
    return;
  }
  showMainWindow().catch((err) => console.warn("Failed to open main window:", err.message));
}

function startFocusSessionForTask(taskId, thresholdSeconds, options) {
  const task = planningRepository.getTask(Number(taskId));
  if (!task) throw new Error("Task not found.");
  let resolvedOptions = options && typeof options === "object" ? { ...options } : undefined;
  if (resolvedOptions?.planBlockId) {
    const updatedPlan = planRepository.updatePlanBlock(Number(resolvedOptions.planBlockId), {
      status: "in_progress",
    });
    if (updatedPlan) {
      const matchingBlock = updatedPlan.blocks.find(
        (b) => b.id === Number(resolvedOptions.planBlockId)
      );
      if (matchingBlock) {
        if (!resolvedOptions.stepTitle) {
          resolvedOptions.stepTitle = matchingBlock.stepTitle || matchingBlock.title;
        }
        stepCheckInService.armBlock(matchingBlock);
      }
      emitToRenderer("active-plan-updated", updatedPlan);
      emitToRenderer("step-checkin-prompt", null);
    }
  } else {
    stepCheckInService.reset();
    emitToRenderer("step-checkin-prompt", null);
  }
  lastDistractingWindowId = null;
  const state = focusGuard.startFocus(task, thresholdSeconds, resolvedOptions);
  emitToRenderer("focus-guard-update", state);
  return state;
}

function stopActiveFocusSession() {
  const prevBlockId = focusGuard.getState().activePlanBlock?.id;
  lastDistractingWindowId = null;
  stepCheckInService.reset();
  emitToRenderer("step-checkin-prompt", null);
  const state = focusGuard.stopFocus();
  if (prevBlockId) {
    const existingBlock = planRepository.getPlanBlock(prevBlockId);
    if (existingBlock && existingBlock.status === "in_progress") {
      const updatedPlan = planRepository.updatePlanBlock(prevBlockId, {
        status: "pending",
      });
      if (updatedPlan) emitToRenderer("active-plan-updated", updatedPlan);
    }
  }
  if (widgetAutoExpandedByGuard && widgetExpanded) {
    setWidgetExpandedState(false);
    widgetAutoExpandedByGuard = false;
  }
  emitToRenderer("focus-guard-update", state);
  return state;
}

function toggleTrayPermission(permissionKey) {
  const settings = keyStore.loadSettings();
  const current = settings.permissions?.[permissionKey] !== false;
  keyStore.saveSettings({
    permissions: {
      [permissionKey]: !current,
    },
  });
  syncTrackingStateFromSettings();
}

function refreshTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  let tasks;
  try {
    tasks = planningRepository.getTasks();
  } catch {
    tasks = [];
  }

  const settings = keyStore.loadSettings();
  const presentation = buildTrayPresentation({
    focusState: focusGuard.getState(),
    trackingActive: Boolean(trackingTimer),
    widgetVisible: Boolean(widgetWin && !widgetWin.isDestroyed()),
    mainWindowVisible: Boolean(win && !win.isDestroyed() && win.isVisible()),
    onboardingCompleted: Boolean(settings.onboardingCompleted),
    tasks,
    handlers: {
      onShowMainWindow: () => {
        showMainWindow().catch((err) => console.warn("Tray show failed:", err.message));
      },
      onToggleMainWindow: toggleMainWindowVisibility,
      onStartFocus: (taskId) => {
        try {
          startFocusSessionForTask(taskId, 90);
        } catch (err) {
          console.warn("Tray start focus failed:", err.message);
        }
      },
      onStopFocus: () => {
        stopActiveFocusSession();
      },
      onToggleWidget: () => toggleTrayPermission("floatingWidget"),
      onToggleTracking: () => toggleTrayPermission("activityTracking"),
      onQuit: () => {
        isQuitting = true;
        app.quit();
      },
    },
  });

  tray.setToolTip(presentation.tooltip);
  if (presentation.signature !== lastTraySignature) {
    lastTraySignature = presentation.signature;
    tray.setContextMenu(Menu.buildFromTemplate(presentation.template));
  }
}

function initTray() {
  if (tray && !tray.isDestroyed()) return tray;
  const trayIcon = loadNativeAsset(process.platform === "win32" ? "tray.png" : "icon.png");
  tray = new Tray(trayIcon);
  tray.on("click", () => {
    showMainWindow().catch((err) => console.warn("Tray click failed:", err.message));
  });
  tray.on("double-click", () => {
    showMainWindow().catch((err) => console.warn("Tray double-click failed:", err.message));
  });
  refreshTrayMenu();
  return tray;
}

async function createWindow() {
  if (win && !win.isDestroyed()) {
    return win;
  }

  const iconFile = process.platform === "win32" ? "icon.ico" : "icon.png";
  const windowIconPath = getAppIconPath(iconFile);

  win = new BrowserWindow({
    width: 1220,
    height: 800,
    minWidth: 960,
    minHeight: 620,
    icon: fs.existsSync(windowIconPath) ? windowIconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.on("close", (event) => {
    if (!isQuitting && tray && !tray.isDestroyed()) {
      event.preventDefault();
      win.hide();
      refreshTrayMenu();
      if (!trayNoticeShown) {
        trayNoticeShown = true;
        if (process.platform === "win32" && typeof tray.displayBalloon === "function") {
          try {
            tray.displayBalloon({
              iconType: "info",
              title: "LiveOS is running in the tray",
              content:
                "Activity tracking and your Floating Status Orb continue running quietly in the background.",
            });
          } catch {
            // Ignore balloon error on restricted shells
          }
        }
      }
    }
  });

  win.on("show", refreshTrayMenu);
  win.on("hide", refreshTrayMenu);

  win.on("closed", () => {
    win = null;
    if (isQuitting || !tray) {
      closeWidgetWindow();
    }
    refreshTrayMenu();
  });

  await loadFrontend(win);
  refreshTrayMenu();
  return win;
}

function getBrowserFamily(name = "") {
  const lower = String(name || "").toLowerCase();
  if (lower.includes("chrome")) return "chrome";
  if (lower.includes("brave")) return "brave";
  if (lower.includes("edge") || lower.includes("msedge")) return "edge";
  return null;
}

function isBrowserApp(appName = "") {
  return getBrowserFamily(appName) !== null;
}

function extractCurrentActivity(activeWin) {
  const appName = activeWin?.owner?.name || "Unknown";
  const browserContext = getBrowserContext();
  const appBrowser = getBrowserFamily(appName);
  const ctxBrowser = browserContext ? getBrowserFamily(browserContext.browser) : null;
  const freshContext =
    browserContext && Date.now() - Number(browserContext.timestamp || 0) <= 2 * 60 * 60 * 1000;

  if (appBrowser && browserContext && appBrowser === ctxBrowser && freshContext) {
    const domain = browserContext.domain || "";
    const title = browserContext.incognito
      ? "Private browsing"
      : domain
        ? `${domain} - ${browserContext.title}`
        : browserContext.title || activeWin.title;

    return {
      app: appName,
      domain,
      title,
      tabId: Number.isInteger(browserContext.tabId) ? browserContext.tabId : null,
      incognito: Boolean(browserContext.incognito),
      nanoClassification: browserContext.nanoClassification || null,
    };
  }

  return {
    app: appName,
    domain: "",
    title: activeWin.title || appName,
    tabId: null,
    incognito: false,
    nanoClassification: null,
  };
}

function isSelfWindow(activity, activeWin) {
  if (activeWin?.owner?.processId && activeWin.owner.processId === process.pid) {
    return true;
  }
  const appLower = String(activity.app || "").toLowerCase();
  const titleLower = String(activity.title || "").toLowerCase();
  if (appLower.includes("liveos")) return true;
  return (
    appLower.includes("electron") &&
    (titleLower === "frontend" || titleLower.includes("liveos") || titleLower.includes("presence"))
  );
}

function emitToRenderer(channel, payload) {
  if (channel === "current-activity") {
    lastEmittedActivity = payload;
  }
  if (win && !win.isDestroyed()) {
    win.webContents.send(channel, payload);
  }
  if (widgetWin && !widgetWin.isDestroyed()) {
    widgetWin.webContents.send(channel, payload);
  }
  if (channel === "focus-guard-update" || channel === "key-status-updated") {
    refreshTrayMenu();
  }
}

function assertTrustedIpcSender(event) {
  const rawUrl = event?.senderFrame?.url || event?.sender?.getURL?.() || "";
  if (!rawUrl) {
    throw new Error("Untrusted IPC sender.");
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Untrusted IPC sender.");
  }

  if (parsed.protocol === "file:") {
    return;
  }

  let devOrigin;
  try {
    devOrigin = new URL(DEV_SERVER_URL).origin;
  } catch {
    devOrigin = "http://localhost:5173";
  }

  if (
    parsed.origin === devOrigin ||
    (parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1"))
  ) {
    return;
  }
  throw new Error("Untrusted IPC sender.");
}

function recordAndSyncFocusSave({ taskId = null, targetKey, targetLabel = null, actionType }) {
  if (!targetKey) return;
  try {
    focusRepository.recordFocusSave({ taskId, targetKey, targetLabel, actionType });
    focusGuard.setSaveStats(focusRepository.getFocusSaveStats());
  } catch (err) {
    console.warn("Failed to record Focus Guard save:", err.message);
  }
}

function applyFocusGuardEvaluation({
  category,
  app: appName,
  domain = "",
  title,
  tabId = null,
  windowId = null,
  idle,
}) {
  const evaluation = focusGuard.evaluate({
    category,
    app: appName,
    domain,
    title,
    tabId,
    idle,
  });
  if (!idle && Number.isSafeInteger(windowId) && windowId > 0) {
    if (evaluation.zone === "allowed" || evaluation.zone === "snoozed") {
      lastWorkWindowId = windowId;
      if (lastDistractingWindowId === windowId) {
        lastDistractingWindowId = null;
      }
    } else if (evaluation.zone === "tier1_warning" || evaluation.zone === "tier2_social") {
      lastDistractingWindowId = windowId;
    }
  }
  if (
    evaluation.onTaskDeltaSeconds > 0 &&
    evaluation.state.activeTask?.id &&
    !evaluation.state.activePlanBlock?.id
  ) {
    if (currentSession && !currentSession.sensitive && !currentSession.task_id) {
      currentSession.task_id = evaluation.state.activeTask.id;
      if (currentSession.dbId) {
        try {
          sessionRepository.assignTask(currentSession.dbId, currentSession.task_id);
        } catch (err) {
          console.warn("Failed to link session to active goal:", err.message);
        }
      }
    }
  }
  if (evaluation.onTaskDeltaSeconds > 0 && evaluation.state.activePlanBlock?.id) {
    try {
      planRepository.incrementBlockSeconds(
        evaluation.state.activePlanBlock.id,
        evaluation.onTaskDeltaSeconds
      );
    } catch (err) {
      console.warn("Failed to accumulate guided block focus time:", err.message);
    }
  }
  if (evaluation.recordedSave) {
    recordAndSyncFocusSave({
      taskId: evaluation.state.activeTask?.id ?? null,
      ...evaluation.recordedSave,
    });
  }

  const settings = keyStore.loadSettings();
  const widgetAllowed =
    Boolean(settings.onboardingCompleted) && settings.permissions?.floatingWidget !== false;

  if (!idle && evaluation.shouldAutoExpandOrb && widgetAllowed) {
    if (widgetWin && !widgetWin.isDestroyed()) {
      if (!widgetExpanded) {
        setWidgetExpandedState(true);
        widgetAutoExpandedByGuard = true;
      }
    } else {
      createWidgetWindow()
        .then(() => {
          const latestZone = focusGuard.getState().zone;
          if (
            !widgetExpanded &&
            (latestZone === "tier1_warning" || latestZone === "tier2_social")
          ) {
            setWidgetExpandedState(true);
            widgetAutoExpandedByGuard = true;
          }
        })
        .catch((err) => console.warn("Floating widget auto-expand skipped:", err.message));
    }
  } else if (
    !idle &&
    evaluation.shouldAutoCollapseOrb &&
    widgetAutoExpandedByGuard &&
    widgetExpanded
  ) {
    setWidgetExpandedState(false);
    widgetAutoExpandedByGuard = false;
  }

  emitToRenderer("focus-guard-update", focusGuard.getState());

  const notificationsAllowed = settings.permissions?.focusNotifications !== false;
  if (evaluation.shouldNotify && notificationsAllowed && Notification.isSupported()) {
    try {
      const toast = new Notification({
        title: evaluation.notificationTitle,
        body: evaluation.notificationBody,
      });
      toast.show();
    } catch (err) {
      console.warn("Desktop notification skipped:", err.message);
    }
  }

  evaluateAndNotifyStepCheckIn(settings);
}

function evaluateAndNotifyStepCheckIn(settings = keyStore.loadSettings()) {
  const activeBlockId = focusGuard.getState().activePlanBlock?.id;
  if (!activeBlockId) {
    const idleResult = stepCheckInService.evaluate({ block: null });
    if (idleResult.changed) emitToRenderer("step-checkin-prompt", null);
    return;
  }

  const block = planRepository.getPlanBlock(activeBlockId);
  const checkInResult = stepCheckInService.evaluate({ block });
  if (checkInResult.changed) {
    emitToRenderer("step-checkin-prompt", checkInResult.checkIn);
  }

  if (checkInResult.shouldNotify && checkInResult.checkIn) {
    const widgetAllowed =
      Boolean(settings.onboardingCompleted) && settings.permissions?.floatingWidget !== false;
    if (widgetAllowed) {
      if (widgetWin && !widgetWin.isDestroyed()) {
        if (!widgetExpanded) {
          setWidgetExpandedState(true);
          widgetAutoExpandedByGuard = true;
        }
      } else {
        createWidgetWindow()
          .then(() => {
            if (stepCheckInService.getActiveCheckIn() && !widgetExpanded) {
              setWidgetExpandedState(true);
              widgetAutoExpandedByGuard = true;
            }
          })
          .catch((err) => console.warn("Floating widget step alert skipped:", err.message));
      }
    }

    const notificationsAllowed = settings.permissions?.focusNotifications !== false;
    if (notificationsAllowed && Notification.isSupported()) {
      try {
        const prompt = checkInResult.checkIn;
        const toast = new Notification({
          title: "Step time reached — Have you completed this?",
          body: `"${prompt.stepTitle}" (${prompt.startTime} – ${prompt.endTime})`,
        });
        toast.on("click", () => {
          showMainWindow()
            .then(() => {
              emitToRenderer("step-checkin-prompt", stepCheckInService.getActiveCheckIn());
            })
            .catch((err) => console.warn("Notification click open failed:", err.message));
        });
        toast.show();
      } catch (err) {
        console.warn("Step check-in notification skipped:", err.message);
      }
    }
  }
}

function flushSession(reason = "switch") {
  if (!currentSession) return;
  const sessionToClose = currentSession;
  currentSession = null;

  const end = new Date();
  const duration = Math.max(0, Math.floor((end - new Date(sessionToClose.startTime)) / 1000));

  if (duration < MIN_SESSION_DURATION_SECONDS && !sessionToClose.dbId) {
    return;
  }

  const endTime = end.toISOString();

  try {
    let savedId = sessionToClose.dbId;
    if (savedId) {
      sessionRepository.updateSessionCheckpoint(savedId, {
        endTime,
        duration,
        category: sessionToClose.category,
        confidence: sessionToClose.confidence,
        rationale: sessionToClose.rationale,
        classificationSource: sessionToClose.classificationSource,
      });
    } else {
      const saved = sessionRepository.saveSession({
        ...sessionToClose,
        endTime,
        duration,
      });
      savedId = saved.id;
    }

    if (duration >= 15 && !sessionToClose.sensitive) {
      enqueueSession({
        ...sessionToClose,
        id: savedId,
        endTime,
        duration,
      });
    }
  } catch (err) {
    console.error(`Failed to flush session (${reason}):`, err.message);
  }
}

function checkpointActiveSession() {
  if (!currentSession) return;
  const now = new Date();
  const elapsedMs = now - new Date(currentSession.lastCheckpointAt || currentSession.startTime);
  if (elapsedMs < CHECKPOINT_INTERVAL_MS) return;

  const duration = Math.max(0, Math.floor((now - new Date(currentSession.startTime)) / 1000));
  const endTime = now.toISOString();

  try {
    if (currentSession.dbId) {
      sessionRepository.updateSessionCheckpoint(currentSession.dbId, {
        endTime,
        duration,
        category: currentSession.category,
        confidence: currentSession.confidence,
        rationale: currentSession.rationale,
        classificationSource: currentSession.classificationSource,
      });
    } else {
      const saved = sessionRepository.saveSession({
        ...currentSession,
        endTime,
        duration,
      });
      currentSession.dbId = saved.id;
    }
    currentSession.lastCheckpointAt = now.toISOString();
  } catch (err) {
    console.error("Session checkpoint failed:", err.message);
  }
}

function handleBrowserContextUpdate(ctx) {
  if (!ctx) return;

  const nextTabId = Number.isInteger(ctx.tabId) ? ctx.tabId : null;

  // Trigger quick re-evaluation when user switches active browser tab/domain
  if (
    trackingTimer &&
    !isPolling &&
    currentSession &&
    isBrowserApp(currentSession.app) &&
    (currentSession.domain !== (ctx.domain || "") || (currentSession.tabId ?? null) !== nextTabId)
  ) {
    pollOnce();
    return;
  }

  if (!currentSession || !ctx.nanoClassification) return;
  if (!isBrowserApp(currentSession.app)) return;
  if (currentSession.domain !== (ctx.domain || "")) return;

  // Upgrade fallback classification if Chrome Gemini Nano finishes asynchronously
  if (
    currentSession.classificationSource === "fallback:local" ||
    currentSession.classificationSource === "pending"
  ) {
    const nano = ctx.nanoClassification;
    if (nano.confidence >= 0.75) {
      currentSession.category = nano.category;
      currentSession.confidence = nano.confidence;
      currentSession.rationale = nano.rationale;
      currentSession.classificationSource = "chrome:gemini-nano";

      if (currentSession.dbId) {
        sessionRepository.updateSessionCheckpoint(currentSession.dbId, {
          endTime: new Date().toISOString(),
          duration: Math.floor((Date.now() - new Date(currentSession.startTime)) / 1000),
          category: nano.category,
          confidence: nano.confidence,
          rationale: nano.rationale,
          classificationSource: "chrome:gemini-nano",
        });
      }

      emitToRenderer("current-activity", {
        app: currentSession.app,
        domain: currentSession.domain,
        title: currentSession.title,
        category: nano.category,
        rationale: nano.rationale,
        source: "chrome:gemini-nano",
        idle: false,
      });

      applyFocusGuardEvaluation({
        category: nano.category,
        app: currentSession.app,
        domain: currentSession.domain,
        title: currentSession.title,
        tabId: currentSession.tabId ?? null,
        windowId: currentSession.windowId ?? null,
        idle: false,
      });
    }
  }
}

async function pollOnce() {
  if (isPolling || isQuitting || isScreenLocked) return;
  isPolling = true;

  try {
    const idleSeconds = powerMonitor.getSystemIdleTime();
    if (idleSeconds >= IDLE_THRESHOLD_SECONDS) {
      if (!isIdle) {
        isIdle = true;
        flushSession("idle");
        emitToRenderer("current-activity", {
          app: "System",
          title: `Idle (${Math.floor(idleSeconds / 60)}m) — tracking paused`,
          category: "other",
          source: "powerMonitor",
          idle: true,
        });
      }
      applyFocusGuardEvaluation({ idle: true });
      return;
    }

    if (isIdle) {
      isIdle = false;
    }

    const activeWin = await getActiveWindowInfo();
    if (!trackingTimer || isQuitting || isScreenLocked || !activeWin) return;

    const activity = extractCurrentActivity(activeWin);
    if (isSelfWindow(activity, activeWin)) {
      flushSession("self-window");
      return;
    }

    const activeWinHandle =
      Number.isSafeInteger(activeWin?.id) && activeWin.id > 0 ? activeWin.id : null;
    const sensitive = isSensitiveActivity(activity);
    const displayActivity = sensitive
      ? {
          app: activity.app,
          domain: "",
          title: "Private activity (masked)",
          tabId: null,
          incognito: true,
          nanoClassification: null,
        }
      : activity;

    const changed =
      !currentSession ||
      currentSession.app !== displayActivity.app ||
      currentSession.title !== displayActivity.title ||
      currentSession.domain !== displayActivity.domain;

    if (changed) {
      flushSession("switch");

      const startedAt = new Date().toISOString();
      const initialSyncRule = sensitive ? null : classifyByRules(displayActivity);
      const sessionDraft = {
        app: displayActivity.app,
        domain: displayActivity.domain,
        title: displayActivity.title,
        tabId: displayActivity.tabId ?? null,
        windowId: activeWinHandle,
        category: initialSyncRule?.category || "other",
        confidence: initialSyncRule?.confidence || 0.5,
        rationale: sensitive
          ? "Masked locally by privacy blocklist"
          : initialSyncRule?.rationale || "Classifying...",
        classificationSource: sensitive ? "privacy-filter" : initialSyncRule ? "rule" : "pending",
        sensitive,
        startTime: startedAt,
        lastCheckpointAt: startedAt,
        dbId: null,
      };
      currentSession = sessionDraft;

      emitToRenderer("current-activity", {
        app: sessionDraft.app,
        domain: sessionDraft.domain,
        title: sessionDraft.title,
        category: sessionDraft.category,
        rationale: sessionDraft.rationale,
        source: sessionDraft.classificationSource,
        idle: false,
      });

      applyFocusGuardEvaluation({
        category: sessionDraft.category,
        app: sessionDraft.app,
        domain: sessionDraft.domain,
        title: sessionDraft.title,
        tabId: sessionDraft.tabId,
        windowId: sessionDraft.windowId,
        idle: false,
      });

      classifyWithCaching(displayActivity)
        .then((cls) => {
          if (
            currentSession === sessionDraft &&
            sessionDraft.classificationSource !== "chrome:gemini-nano" &&
            sessionDraft.classificationSource !== "user-correction"
          ) {
            sessionDraft.category = cls.category;
            sessionDraft.confidence = cls.confidence;
            sessionDraft.rationale = cls.rationale;
            sessionDraft.classificationSource = cls.source;

            if (sessionDraft.dbId) {
              sessionRepository.updateSessionCheckpoint(sessionDraft.dbId, {
                endTime: new Date().toISOString(),
                duration: Math.floor((Date.now() - new Date(sessionDraft.startTime)) / 1000),
                category: cls.category,
                confidence: cls.confidence,
                rationale: cls.rationale,
                classificationSource: cls.source,
              });
            }

            emitToRenderer("current-activity", {
              app: sessionDraft.app,
              domain: sessionDraft.domain,
              title: sessionDraft.title,
              category: cls.category,
              rationale: cls.rationale,
              source: cls.source,
              idle: false,
            });

            applyFocusGuardEvaluation({
              category: cls.category,
              app: sessionDraft.app,
              domain: sessionDraft.domain,
              title: sessionDraft.title,
              tabId: sessionDraft.tabId,
              windowId: sessionDraft.windowId,
              idle: false,
            });
          }
        })
        .catch((err) => {
          console.error("Async classification error:", err.message);
        });
    } else {
      currentSession.tabId = displayActivity.tabId ?? null;
      currentSession.windowId = activeWinHandle;
      checkpointActiveSession();
      applyFocusGuardEvaluation({
        category: currentSession.category,
        app: currentSession.app,
        domain: currentSession.domain,
        title: currentSession.title,
        tabId: currentSession.tabId,
        windowId: currentSession.windowId,
        idle: false,
      });
    }
  } catch (err) {
    console.error("Activity polling error:", err.message);
  } finally {
    isPolling = false;
  }
}

function startTrackingLoop() {
  if (trackingTimer) return;
  pollOnce();
  trackingTimer = setInterval(pollOnce, POLL_INTERVAL_MS);
}

function stopTrackingLoop() {
  if (trackingTimer) {
    clearInterval(trackingTimer);
    trackingTimer = null;
  }
  flushSession("paused");
}

function syncTrackingStateFromSettings() {
  const settings = keyStore.loadSettings();
  const perms = settings.permissions || {};
  const shouldBridge = Boolean(settings.onboardingCompleted) && perms.browserBridge !== false;
  const shouldTrack = Boolean(settings.onboardingCompleted) && perms.activityTracking !== false;
  const shouldWidget = Boolean(settings.onboardingCompleted) && perms.floatingWidget !== false;

  if (shouldBridge) {
    startBrowserBridge(handleBrowserContextUpdate);
  } else {
    closeBrowserBridge();
  }

  if (shouldTrack) {
    startTrackingLoop();
  } else {
    stopTrackingLoop();
    emitToRenderer("current-activity", {
      app: "LiveOS",
      title: settings.onboardingCompleted
        ? "Desktop tracking paused by privacy permission"
        : "Waiting for setup permissions",
      category: "other",
      source: "privacy-filter",
      idle: true,
    });
  }

  if (shouldWidget) {
    createWidgetWindow().catch((err) =>
      console.warn("Floating widget failed to launch:", err.message)
    );
  } else {
    closeWidgetWindow();
  }

  syncCalendarAutoLoop();
  emitToRenderer("key-status-updated", getExtendedKeyStatus());
}

function stopCalendarAutoLoop() {
  if (calendarSyncTimer) {
    clearInterval(calendarSyncTimer);
    calendarSyncTimer = null;
  }
}

function syncCalendarAutoLoop() {
  stopCalendarAutoLoop();
  const settings = keyStore.loadSettings();
  const status = calendarSyncService.getCalendarStatus();
  const canAutoSync =
    Boolean(settings.onboardingCompleted) &&
    status.remoteSyncAllowed &&
    status.autoSyncEnabled &&
    (status.provider === "google_oauth" || status.provider === "ics_url");

  if (!canAutoSync) return;

  const intervalMs = Math.max(5, Number(status.syncIntervalMinutes || 15)) * 60_000;
  calendarSyncTimer = setInterval(async () => {
    const res = await calendarSyncService.syncActiveCalendar();
    emitToRenderer("constraints-updated", res);
  }, intervalMs);
}

function reevaluateCurrentSessionFocus() {
  if (currentSession && !isIdle) {
    applyFocusGuardEvaluation({
      category: currentSession.category,
      app: currentSession.app,
      domain: currentSession.domain,
      title: currentSession.title,
      tabId: currentSession.tabId ?? null,
      windowId: currentSession.windowId ?? null,
      idle: false,
    });
    return focusGuard.getState();
  }
  const state = focusGuard.getState();
  emitToRenderer("focus-guard-update", state);
  return state;
}

function getExtendedKeyStatus() {
  return {
    ...keyStore.getKeyStatus(),
    trackingActive: Boolean(trackingTimer),
  };
}

function registerIpcHandlers() {
  ipcMain.handle("get-sessions", () => sessionRepository.getSessions(500));
  ipcMain.handle("get-activity-analytics", (_, daysBack) =>
    sessionRepository.getActivityAnalytics(daysBack || 1)
  );
  ipcMain.handle("get-task-tracked-seconds", () => sessionRepository.getTaskTrackedSeconds());
  ipcMain.handle("correct-session-category", (_, sessionId, newCategory) => {
    const updated = sessionRepository.correctSessionCategory(sessionId, newCategory);
    if (updated && currentSession && currentSession.dbId === sessionId) {
      currentSession.category = updated.category;
      currentSession.classificationSource = updated.classificationSource;
      applyFocusGuardEvaluation({
        category: updated.category,
        app: currentSession.app,
        domain: currentSession.domain,
        title: currentSession.title,
        tabId: currentSession.tabId ?? null,
        windowId: currentSession.windowId ?? null,
        idle: isIdle,
      });
    }
    return updated;
  });

  ipcMain.handle("get-tasks", () => planningRepository.getTasks());
  ipcMain.handle("create-task", async (_, task) => {
    const createdTask = planningRepository.createTask(task);
    refreshTrayMenu();
    rebuildWorkBlocksAndPropose().catch((err) =>
      console.error("Background proposal check failed:", err.message)
    );
    return createdTask;
  });
  ipcMain.handle("update-task", (_, id, task) => {
    const updated = planningRepository.updateTask(id, task);
    refreshTrayMenu();
    return updated;
  });
  ipcMain.handle("delete-task", (event, id) => {
    assertTrustedIpcSender(event);
    const activeState = focusGuard.getState();
    if (Number(activeState.activeTask?.id) === Number(id)) {
      stopActiveFocusSession();
    }
    const res = planningRepository.deleteTask(id);
    const activePlan = planRepository.getActivePlan();
    if (activePlan) {
      emitToRenderer("active-plan-updated", activePlan);
    }
    refreshTrayMenu();
    return res;
  });

  ipcMain.handle("get-task-steps", (_, taskId) => planningRepository.getTaskSteps(taskId));
  ipcMain.handle("create-task-step", (_, taskId, title) =>
    planningRepository.createTaskStep(taskId, title)
  );
  ipcMain.handle("update-task-step", (_, id, updates) =>
    planningRepository.updateTaskStep(id, updates)
  );
  ipcMain.handle("delete-task-step", (_, id) => planningRepository.deleteTaskStep(id));
  ipcMain.handle("reorder-task-steps", (_, taskId, orderedIds) =>
    planningRepository.reorderTaskSteps(taskId, orderedIds)
  );

  ipcMain.handle("get-constraints", () => planningRepository.getConstraints());
  ipcMain.handle("create-constraint", (_, constraint) =>
    planningRepository.createConstraint(constraint)
  );
  ipcMain.handle("update-constraint", (_, id, constraint) =>
    planningRepository.updateConstraint(id, constraint)
  );
  ipcMain.handle("delete-constraint", (_, id) => planningRepository.deleteConstraint(id));

  // Read-only Calendar Sync (OAuth 2.0 PKCE & .ics)
  ipcMain.handle("get-calendar-status", () => calendarSyncService.getCalendarStatus());
  ipcMain.handle("save-google-calendar-client", (event, payload = {}) => {
    assertTrustedIpcSender(event);
    return calendarSyncService.saveGoogleOAuthClient(payload);
  });
  ipcMain.handle("clear-google-calendar-client", (event) => {
    assertTrustedIpcSender(event);
    return calendarSyncService.clearGoogleOAuthClient();
  });
  ipcMain.handle("connect-google-calendar", async (event) => {
    assertTrustedIpcSender(event);
    const res = await calendarSyncService.connectGoogleOAuth();
    syncCalendarAutoLoop();
    emitToRenderer("constraints-updated", res);
    return res;
  });
  ipcMain.handle("sync-calendar-now", async (event) => {
    assertTrustedIpcSender(event);
    const res = await calendarSyncService.syncActiveCalendar();
    emitToRenderer("constraints-updated", res);
    return res;
  });
  ipcMain.handle("set-selected-calendars", async (event, calendarIds) => {
    assertTrustedIpcSender(event);
    calendarSyncService.setSelectedCalendars(calendarIds);
    const res = await calendarSyncService.syncActiveCalendar();
    emitToRenderer("constraints-updated", res);
    return res;
  });
  ipcMain.handle("save-calendar-ics-url", async (event, feedUrl) => {
    assertTrustedIpcSender(event);
    const res = await calendarSyncService.saveAndSyncIcsFeed(feedUrl);
    syncCalendarAutoLoop();
    emitToRenderer("constraints-updated", res);
    return res;
  });
  ipcMain.handle("import-calendar-ics-file", async (event) => {
    assertTrustedIpcSender(event);
    const dialogOpts = {
      title: "Import Calendar (.ics) File",
      properties: ["openFile"],
      filters: [{ name: "iCalendar Files", extensions: ["ics"] }],
    };
    const picked =
      win && !win.isDestroyed()
        ? await dialog.showOpenDialog(win, dialogOpts)
        : await dialog.showOpenDialog(dialogOpts);
    if (picked.canceled || !picked.filePaths?.length) {
      return {
        ok: false,
        canceled: true,
        status: calendarSyncService.getCalendarStatus(),
        constraints: planningRepository.getConstraints(),
      };
    }
    const filePath = picked.filePaths[0];
    const stat = fs.statSync(filePath);
    if (stat.size > 5 * 1024 * 1024) {
      throw new Error("Selected .ics file exceeds 5 MB limit.");
    }
    const rawText = fs.readFileSync(filePath, "utf8");
    const res = calendarSyncService.importIcsContent(rawText, {
      fileName: path.basename(filePath),
    });
    emitToRenderer("constraints-updated", res);
    return res;
  });
  ipcMain.handle("set-calendar-sync-preferences", (event, prefs = {}) => {
    assertTrustedIpcSender(event);
    const status = calendarSyncService.updateCalendarSyncPreferences(prefs);
    syncCalendarAutoLoop();
    return status;
  });
  ipcMain.handle("disconnect-calendar", async (event, opts = {}) => {
    assertTrustedIpcSender(event);
    const res = await calendarSyncService.disconnectCalendar(opts);
    syncCalendarAutoLoop();
    emitToRenderer("constraints-updated", res);
    return res;
  });

  ipcMain.handle("get-energy-preferences", () => planningRepository.getEnergyPreferences());
  ipcMain.handle("save-energy-preferences", (_, preferences) =>
    planningRepository.saveEnergyPreferences(preferences)
  );

  // Focus Guard
  ipcMain.handle("get-focus-state", () => focusGuard.getState());
  ipcMain.handle("start-focus", (event, taskId, thresholdSeconds, options) => {
    assertTrustedIpcSender(event);
    return startFocusSessionForTask(taskId, thresholdSeconds, options);
  });
  ipcMain.handle("stop-focus", (event) => {
    assertTrustedIpcSender(event);
    return stopActiveFocusSession();
  });
  ipcMain.handle("snooze-focus-target", (event, targetKey, durationMinutes) => {
    assertTrustedIpcSender(event);
    const state = focusGuard.snoozeTarget(targetKey, durationMinutes);
    emitToRenderer("focus-guard-update", state);
    if (widgetAutoExpandedByGuard && widgetExpanded) {
      setWidgetExpandedState(false);
      widgetAutoExpandedByGuard = false;
    }
    return state;
  });
  ipcMain.handle("clear-focus-snooze", (event, targetKey) => {
    assertTrustedIpcSender(event);
    focusGuard.clearSnooze(targetKey);
    return reevaluateCurrentSessionFocus();
  });
  ipcMain.handle("get-focus-rules", () => focusRepository.getFocusRules());
  ipcMain.handle("add-focus-rule", (event, payload = {}) => {
    assertTrustedIpcSender(event);
    const rules = focusRepository.upsertFocusRule(payload);
    focusGuard.setCustomRules(rules);
    const state = reevaluateCurrentSessionFocus();
    return { rules, state };
  });
  ipcMain.handle("delete-focus-rule", (event, ruleId) => {
    assertTrustedIpcSender(event);
    const rules = focusRepository.deleteFocusRule(ruleId);
    focusGuard.setCustomRules(rules);
    const state = reevaluateCurrentSessionFocus();
    return { rules, state };
  });
  ipcMain.handle("get-focus-stats", () => focusRepository.getFocusSaveStats());
  ipcMain.handle("close-distraction-tab", async (event) => {
    assertTrustedIpcSender(event);
    const state = focusGuard.getState();
    if (!state.activeTask) {
      return { ok: false, error: "Focus Guard is not active.", state };
    }
    if (state.targetType !== "browser" || state.targetTabId === null) {
      return {
        ok: false,
        error: "Browser tab control requires the connected LiveOS Chrome/Edge extension.",
        state,
      };
    }

    const result = await closeBrowserTab({
      tabId: state.targetTabId,
      expectedDomain: state.targetDomain || "",
    });
    if (result.ok) {
      focusGuard.resolveActiveDistraction();
      if (state.zone === "tier2_social" || state.zone === "tier1_warning") {
        recordAndSyncFocusSave({
          taskId: state.activeTask?.id ?? null,
          targetKey: state.targetKey,
          targetLabel: state.targetLabel,
          actionType: "close_tab",
        });
      }
      if (widgetAutoExpandedByGuard && widgetExpanded) {
        setWidgetExpandedState(false);
        widgetAutoExpandedByGuard = false;
      }
      emitToRenderer("focus-guard-update", focusGuard.getState());
      setTimeout(() => {
        if (trackingTimer && !isPolling) {
          pollOnce();
        }
      }, 250);
    }
    return { ...result, state: focusGuard.getState() };
  });
  ipcMain.handle("return-to-work", async (event) => {
    assertTrustedIpcSender(event);
    const beforeState = focusGuard.getState();
    const switchResult = await switchBackToWorkWindow({
      distractHwnd: lastDistractingWindowId,
      workHwnd: lastWorkWindowId,
    });
    lastDistractingWindowId = null;

    if (
      beforeState.activeTask &&
      (beforeState.zone === "tier2_social" || beforeState.zone === "tier1_warning")
    ) {
      focusGuard.resolveActiveDistraction();
      recordAndSyncFocusSave({
        taskId: beforeState.activeTask?.id ?? null,
        targetKey: beforeState.targetKey,
        targetLabel: beforeState.targetLabel,
        actionType: "return_to_work",
      });
      emitToRenderer("focus-guard-update", focusGuard.getState());
    }

    let focusedTarget = switchResult.focusedWorkWindow ? "previous-work-window" : "liveos-app";
    if (!switchResult.focusedWorkWindow) {
      if (!win || win.isDestroyed()) {
        await createWindow();
      } else if (win.isMinimized()) {
        win.restore();
      }
      win.show();
      win.focus();
      focusedTarget = "liveos-app";
    }

    widgetAutoExpandedByGuard = false;
    setWidgetExpandedState(false);

    setTimeout(() => {
      if (trackingTimer && !isPolling) {
        pollOnce();
      }
    }, 250);

    return {
      ok: true,
      minimizedDistraction: Boolean(switchResult.minimizedDistraction),
      focusedTarget,
    };
  });

  // Google AI, Security & Privacy IPCs
  ipcMain.handle("get-key-status", () => getExtendedKeyStatus());
  ipcMain.handle("set-api-key", (event, apiKey) => {
    assertTrustedIpcSender(event);
    keyStore.setApiKey(apiKey);
    const nextStatus = getExtendedKeyStatus();
    emitToRenderer("key-status-updated", nextStatus);
    return nextStatus;
  });
  ipcMain.handle("clear-api-key", (event) => {
    assertTrustedIpcSender(event);
    keyStore.clearApiKey();
    const nextStatus = getExtendedKeyStatus();
    emitToRenderer("key-status-updated", nextStatus);
    return nextStatus;
  });
  ipcMain.handle("save-ai-settings", (event, settings) => {
    assertTrustedIpcSender(event);
    keyStore.saveSettings(settings);
    syncTrackingStateFromSettings();
    return getExtendedKeyStatus();
  });
  ipcMain.handle("complete-onboarding", (event, payload = {}) => {
    assertTrustedIpcSender(event);
    keyStore.saveSettings({
      aiMode: payload.aiMode || "hybrid",
      permissions: payload.permissions || {},
      onboardingCompleted: true,
    });
    syncTrackingStateFromSettings();
    return getExtendedKeyStatus();
  });

  ipcMain.on("move-widget", (event, pos) => {
    assertTrustedIpcSender(event);
    if (!widgetWin || widgetWin.isDestroyed()) return;
    if (!pos || typeof pos !== "object") return;
    const rawX = Number(pos.x);
    const rawY = Number(pos.y);
    if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return;
    const width = widgetExpanded ? WIDGET_EXPANDED_WIDTH : ORB_SIZE;
    const height = widgetExpanded ? WIDGET_EXPANDED_HEIGHT : ORB_SIZE;
    const clamped = clampBoundsToWorkArea(rawX, rawY, width, height);
    if (!widgetExpanded) {
      widgetOrbBounds = { x: clamped.x, y: clamped.y };
    }
    widgetWin.setBounds(clamped);
  });

  ipcMain.handle("set-widget-expanded", (event, expanded) => {
    assertTrustedIpcSender(event);
    const next = Boolean(expanded);
    if (!next) {
      widgetAutoExpandedByGuard = false;
    }
    return setWidgetExpandedState(next);
  });

  ipcMain.handle("open-main-app", async (event) => {
    assertTrustedIpcSender(event);
    await showMainWindow();
    widgetAutoExpandedByGuard = false;
    setWidgetExpandedState(false);
  });

  function resolveBrowserExtensionPath() {
    const packagedPath = process.resourcesPath
      ? path.join(process.resourcesPath, "browser-extension")
      : null;
    if (packagedPath && fs.existsSync(packagedPath)) return packagedPath;
    return path.join(__dirname, "browser-extension");
  }

  ipcMain.handle("get-extension-status", (event) => {
    assertTrustedIpcSender(event);
    const extPath = resolveBrowserExtensionPath();
    return {
      path: extPath,
      exists: fs.existsSync(extPath),
      ...getBridgeStatus(),
    };
  });

  ipcMain.handle("open-extension-folder", async (event) => {
    assertTrustedIpcSender(event);
    const extPath = resolveBrowserExtensionPath();
    if (!fs.existsSync(extPath)) {
      return { ok: false, error: "Extension folder not found.", path: extPath };
    }
    const openError = await shell.openPath(extPath);
    return {
      ok: !openError,
      error: openError || null,
      path: extPath,
    };
  });

  function readStartupSetting() {
    const supported = process.platform === "win32" || process.platform === "darwin";
    const packaged = Boolean(app.isPackaged);
    if (supported && packaged) {
      try {
        const login = app.getLoginItemSettings({ path: process.execPath });
        return {
          openAtLogin: Boolean(login?.openAtLogin),
          supported,
          packaged,
        };
      } catch {
        // Fallback to stored preference if OS query fails
      }
    }
    const settings = keyStore.loadSettings();
    return {
      openAtLogin: Boolean(settings.launchAtLogin),
      supported,
      packaged,
    };
  }

  ipcMain.handle("get-startup-setting", (event) => {
    assertTrustedIpcSender(event);
    return readStartupSetting();
  });

  ipcMain.handle("set-startup-setting", (event, enabled) => {
    assertTrustedIpcSender(event);
    const openAtLogin = Boolean(enabled);
    const supported = process.platform === "win32" || process.platform === "darwin";
    const packaged = Boolean(app.isPackaged);
    if (supported && packaged) {
      app.setLoginItemSettings({
        openAtLogin,
        path: process.execPath,
        args: [],
      });
    }
    keyStore.saveSettings({ launchAtLogin: openAtLogin });
    return readStartupSetting();
  });

  ipcMain.handle("get-database-info", (event) => {
    assertTrustedIpcSender(event);
    return backupService.getDatabaseInfo();
  });

  ipcMain.handle("export-database-backup", async (event) => {
    assertTrustedIpcSender(event);
    const stamp = new Date().toISOString().slice(0, 10);
    const dialogOpts = {
      title: "Export LiveOS Database Backup",
      defaultPath: `liveos-backup-${stamp}.db`,
      filters: [{ name: "SQLite Database", extensions: ["db", "sqlite"] }],
    };
    const result =
      win && !win.isDestroyed()
        ? await dialog.showSaveDialog(win, dialogOpts)
        : await dialog.showSaveDialog(dialogOpts);
    if (result.canceled || !result.filePath) {
      return { ok: false, canceled: true };
    }
    try {
      return backupService.exportBackup(result.filePath);
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle("restore-database-backup", async (event) => {
    assertTrustedIpcSender(event);
    const dialogOpts = {
      title: "Restore LiveOS Database Backup",
      properties: ["openFile"],
      filters: [{ name: "SQLite Database", extensions: ["db", "sqlite"] }],
    };
    const result =
      win && !win.isDestroyed()
        ? await dialog.showOpenDialog(win, dialogOpts)
        : await dialog.showOpenDialog(dialogOpts);
    if (result.canceled || !result.filePaths?.[0]) {
      return { ok: false, canceled: true };
    }
    try {
      stopActiveFocusSession();
      const restored = backupService.restoreBackup(result.filePaths[0]);
      focusGuard.setCustomRules(focusRepository.getFocusRules());
      focusGuard.setSaveStats(focusRepository.getFocusSaveStats());
      emitToRenderer("active-plan-updated", planRepository.getActivePlan());
      emitToRenderer("constraints-updated", {
        ok: true,
        status: calendarSyncService.getCalendarStatus(),
        constraints: planningRepository.getConstraints(),
      });
      emitToRenderer("focus-guard-update", focusGuard.getState());
      refreshTrayMenu();
      return restored;
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  const updateService = createUpdateService({
    currentVersion: app.getVersion(),
    isPackaged: Boolean(app.isPackaged),
    onStatusChange: (nextStatus) => emitToRenderer("update-status-changed", nextStatus),
  });

  ipcMain.handle("get-update-status", (event) => {
    assertTrustedIpcSender(event);
    return updateService.getStatus();
  });

  ipcMain.handle("check-for-updates", (event) => {
    assertTrustedIpcSender(event);
    return updateService.checkForUpdates();
  });

  ipcMain.handle("download-update", (event) => {
    assertTrustedIpcSender(event);
    return updateService.downloadUpdate();
  });

  ipcMain.handle("install-update", (event) => {
    assertTrustedIpcSender(event);
    return updateService.installUpdate();
  });

  ipcMain.handle("get-work-blocks", () => workBlockRepository.getWorkBlocks(50));
  ipcMain.handle("rebuild-work-blocks", () => rebuildWorkBlocksAndPropose());

  ipcMain.handle("get-proposals", (_, status) =>
    proposalRepository.getProposals(status || null, 50)
  );
  ipcMain.handle("resolve-proposal", (_, proposalId, decision) =>
    proposalRepository.resolveProposal(proposalId, decision)
  );

  ipcMain.handle("get-privacy-ledger", (event, limit) => {
    assertTrustedIpcSender(event);
    return privacyLedgerRepository.getPrivacyLedger(limit || 100);
  });
  ipcMain.handle("clear-privacy-ledger", (event) => {
    assertTrustedIpcSender(event);
    privacyLedgerRepository.clearPrivacyLedger();
    return [];
  });

  ipcMain.handle("get-cache-stats", () => ({
    signaturesCached: activityCategoryRepository.getSignatureCount(),
  }));

  ipcMain.handle("decompose-goal", async (_, taskId) => {
    const task = planningRepository.getTask(taskId);
    if (!task) throw new Error("Task not found.");
    const steps = await geminiGateway.decomposeGoalWithGemini(task);
    const titles = steps.map((s) => `${s.title} (~${s.estimated_minutes}m)`);
    return planningRepository.replaceTaskSteps(taskId, titles);
  });

  ipcMain.handle("generate-day-plan", async () => {
    const tasks = planningRepository.getTasks();
    const constraints = planningRepository.getActiveConstraintsForDate();
    const energyPreferences = planningRepository.getEnergyPreferences();
    return geminiGateway.generateDayPlanWithGemini({
      tasks,
      constraints,
      energyPreferences,
      currentHour: new Date().getHours(),
    });
  });

  ipcMain.handle("generate-weekly-review", async () => {
    const tasks = planningRepository.getTasks();
    const energyPreferences = planningRepository.getEnergyPreferences();
    const trackedSecondsByTask = sessionRepository.getTaskTrackedSeconds();
    const weeklyAnalytics = sessionRepository.getActivityAnalytics(7);
    return geminiGateway.generateWeeklyReviewWithGemini({
      tasks,
      trackedSecondsByTask,
      energyPreferences,
      weeklyAnalytics,
    });
  });

  // Guided Planning Coach IPCs (additive)
  ipcMain.handle("clarify-goal", async (event, goalDraft = {}) => {
    assertTrustedIpcSender(event);
    if (!goalDraft || typeof goalDraft !== "object") {
      throw new Error("Invalid goal draft payload.");
    }
    return planningCoach.clarifyGoal(goalDraft);
  });

  ipcMain.handle("generate-guided-plan", async (event, payload = {}) => {
    assertTrustedIpcSender(event);
    if (!payload || typeof payload !== "object") {
      throw new Error("Invalid guided plan request.");
    }
    return planningCoach.buildGuidedPlan(payload);
  });

  ipcMain.handle("get-active-plan", (event, planDate = null) => {
    assertTrustedIpcSender(event);
    const safeDate =
      typeof planDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(planDate) ? planDate : null;
    return planRepository.getActivePlan(safeDate);
  });

  ipcMain.handle("save-plan", (event, payload = {}) => {
    assertTrustedIpcSender(event);
    if (!payload || typeof payload !== "object") {
      throw new Error("Invalid plan payload.");
    }

    let resolvedTaskId = payload.taskId ?? payload.task_id ?? null;
    let persistedSteps = [];

    // Support atomic wizard commit when goalDraft and/or stepsDraft are supplied
    if (payload.goalDraft && typeof payload.goalDraft === "object") {
      const g = payload.goalDraft;
      const cleanTitle = String(g.title || "").trim();
      if (!cleanTitle) {
        throw new Error("Goal title is required.");
      }
      const taskInput = {
        title: cleanTitle,
        deadline: g.deadline || null,
        expectedOutcome: g.expectedOutcome || null,
        estimatedHours:
          g.estimatedHours !== null && g.estimatedHours !== undefined && g.estimatedHours !== ""
            ? Number(g.estimatedHours)
            : null,
        priority: g.priority || "Medium",
        difficulty: g.difficulty || "Medium",
        canBeSplit: g.canBeSplit !== false,
        preferredWorkSession: Number(g.preferredWorkSession || 60),
        context: g.context || "Personal",
      };

      if (g.id && planningRepository.getTask(Number(g.id))) {
        const updated = planningRepository.updateTask(Number(g.id), taskInput);
        resolvedTaskId = updated.id;
      } else {
        const created = planningRepository.createTask(taskInput);
        resolvedTaskId = created.id;
      }
    }

    let stepIdMap = new Map();
    if (resolvedTaskId && Array.isArray(payload.stepsDraft)) {
      const normalizedDrafts = payload.stepsDraft
        .map((s) => {
          const base = String(s.title || "")
            .replace(/\s*\(~?\d+\s*m(?:in)?\)\s*$/i, "")
            .trim();
          if (!base) return null;
          const mins = Math.max(
            10,
            Math.min(240, Math.round(Number(s.estimated_minutes ?? s.estimatedMinutes ?? 45)))
          );
          return {
            id: s.id ?? s.stepId ?? null,
            completed: s.completed,
            title: `${base} (~${mins}m)`,
          };
        })
        .filter(Boolean);

      if (normalizedDrafts.length > 0) {
        const reconciled = planningRepository.reconcileTaskSteps(
          Number(resolvedTaskId),
          normalizedDrafts
        );
        persistedSteps = reconciled.steps;
        stepIdMap = reconciled.idMap;
      }
    }

    const rawBlocks = Array.isArray(payload.blocks) ? payload.blocks : [];
    const mappedBlocks = rawBlocks.map((b, idx) => {
      const rawStepId = b.stepId ?? b.step_id ?? null;
      let stepId =
        rawStepId && stepIdMap.has(Number(rawStepId))
          ? stepIdMap.get(Number(rawStepId))
          : rawStepId;

      if (stepId && persistedSteps.length > 0) {
        const stillExists = persistedSteps.some((ps) => Number(ps.id) === Number(stepId));
        if (!stillExists) stepId = null;
      }

      if (
        !stepId &&
        persistedSteps.length > 0 &&
        typeof b.stepIndex === "number" &&
        persistedSteps[b.stepIndex]
      ) {
        stepId = persistedSteps[b.stepIndex].id;
      } else if (!stepId && persistedSteps.length > 0) {
        const cleanBlockTitle = String(b.title || "")
          .trim()
          .toLowerCase();
        const byTitle = persistedSteps.find((ps) =>
          ps.title.toLowerCase().startsWith(cleanBlockTitle)
        );
        if (byTitle) {
          stepId = byTitle.id;
        } else if (persistedSteps[idx]) {
          stepId = persistedSteps[idx].id;
        }
      }
      return {
        ...b,
        taskId: b.taskId ?? b.task_id ?? resolvedTaskId,
        stepId,
      };
    });

    const saved = planRepository.savePlan({
      ...payload,
      taskId: resolvedTaskId,
      blocks: mappedBlocks,
    });
    refreshTrayMenu();
    emitToRenderer("active-plan-updated", saved);
    return saved;
  });

  ipcMain.handle("update-plan-block", (event, blockId, updates = {}) => {
    assertTrustedIpcSender(event);
    const numericId = Number(blockId);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      throw new Error("Valid plan block ID is required.");
    }
    if (!updates || typeof updates !== "object") {
      throw new Error("Invalid block update payload.");
    }

    const updatedPlan = planRepository.updatePlanBlock(numericId, updates);
    if (
      (updates.status === "completed" || updates.status === "skipped") &&
      (focusGuard.getState().activePlanBlock?.id === numericId ||
        stepCheckInService.getActiveCheckIn()?.blockId === numericId)
    ) {
      stepCheckInService.reset();
      emitToRenderer("step-checkin-prompt", null);
      if (focusGuard.getState().activePlanBlock?.id === numericId) {
        emitToRenderer("focus-guard-update", focusGuard.stopFocus());
      }
    }
    if (updatedPlan) {
      emitToRenderer("active-plan-updated", updatedPlan);
    }
    return updatedPlan;
  });

  ipcMain.handle("replan-remaining", async (event, payload = {}) => {
    assertTrustedIpcSender(event);
    const updatedPlan = await planningCoach.replanRemaining(
      payload && typeof payload === "object" ? payload : {}
    );
    if (focusGuard.getState().activePlanBlock || stepCheckInService.getActiveCheckIn()) {
      stepCheckInService.reset();
      emitToRenderer("step-checkin-prompt", null);
      if (focusGuard.getState().activePlanBlock) {
        emitToRenderer("focus-guard-update", focusGuard.stopFocus());
      }
    }
    if (updatedPlan) {
      emitToRenderer("active-plan-updated", updatedPlan);
    }
    return updatedPlan;
  });

  ipcMain.handle("get-step-guidance", async (event, payload = {}) => {
    assertTrustedIpcSender(event);
    if (!payload || typeof payload !== "object") {
      throw new Error("Invalid step guidance request.");
    }
    return planningCoach.getStepGuidance(payload);
  });

  ipcMain.handle("get-step-checkin", (event) => {
    assertTrustedIpcSender(event);
    return stepCheckInService.getActiveCheckIn();
  });

  ipcMain.handle("complete-step-checkin", (event, blockId) => {
    assertTrustedIpcSender(event);
    const numericId = Number(blockId);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      throw new Error("Valid plan block ID is required.");
    }

    const prevState = focusGuard.getState();
    const threshold = Math.max(15, Number(prevState.thresholdSeconds || 90));
    stepCheckInService.reset();
    emitToRenderer("step-checkin-prompt", null);

    const updatedPlan = planRepository.updatePlanBlock(numericId, { status: "completed" });
    if (!updatedPlan) {
      throw new Error("Plan block not found.");
    }

    const nextBlock = (updatedPlan.blocks || []).find((b) => b.status === "pending") || null;
    const nextTaskId = nextBlock?.taskId ?? updatedPlan.taskId ?? prevState.activeTask?.id ?? null;

    if (nextBlock && nextTaskId) {
      startFocusSessionForTask(nextTaskId, threshold, {
        planBlockId: nextBlock.id,
        stepId: nextBlock.stepId,
        stepTitle: nextBlock.stepTitle || nextBlock.title,
      });
    } else if (prevState.activeTask) {
      stopActiveFocusSession();
    }

    emitToRenderer(
      "active-plan-updated",
      planRepository.getPlanById(updatedPlan.id) || updatedPlan
    );
    return {
      ok: true,
      completedBlockId: numericId,
      nextBlock,
      plan: planRepository.getPlanById(updatedPlan.id) || updatedPlan,
      focusState: focusGuard.getState(),
    };
  });

  ipcMain.handle("extend-step-checkin", (event, blockId, extendMinutes = 10) => {
    assertTrustedIpcSender(event);
    const numericId = Number(blockId);
    const mins = Math.round(Number(extendMinutes || 0));
    if (!Number.isInteger(numericId) || numericId <= 0) {
      throw new Error("Valid plan block ID is required.");
    }
    if (!Number.isFinite(mins) || mins < 1 || mins > 240) {
      throw new Error("Extend duration must be between 1 and 240 minutes.");
    }

    const result = planningCoach.extendBlockAndReschedule({
      blockId: numericId,
      extendMinutes: mins,
    });
    if (result.extendedBlock) {
      stepCheckInService.armBlock(result.extendedBlock, { extendMinutes: mins });
    } else {
      stepCheckInService.dismiss(numericId);
    }

    emitToRenderer("step-checkin-prompt", null);
    if (result.plan) {
      emitToRenderer("active-plan-updated", result.plan);
    }
    if (widgetAutoExpandedByGuard && widgetExpanded) {
      setWidgetExpandedState(false);
      widgetAutoExpandedByGuard = false;
    }

    return {
      ok: true,
      ...result,
    };
  });

  ipcMain.handle("dismiss-step-checkin", (event, blockId = null) => {
    assertTrustedIpcSender(event);
    stepCheckInService.dismiss(blockId);
    emitToRenderer("step-checkin-prompt", null);
    return { ok: true };
  });
}

if (gotSingleInstanceLock) {
  app.whenReady().then(async () => {
    initDatabase();
    focusGuard.setCustomRules(focusRepository.getFocusRules());
    focusGuard.setSaveStats(focusRepository.getFocusSaveStats());
    geminiGateway.setLedgerLogger(privacyLedgerRepository.logPrivacyEvent);
    registerIpcHandlers();

    powerMonitor.on("suspend", () => flushSession("suspend"));
    powerMonitor.on("lock-screen", () => {
      isScreenLocked = true;
      flushSession("lock-screen");
    });
    powerMonitor.on("unlock-screen", () => {
      isScreenLocked = false;
      isIdle = false;
    });

    initTray();
    await createWindow();
    syncTrackingStateFromSettings();

    // Non-blocking startup sync if user already connected a remote calendar
    setTimeout(() => {
      const status = calendarSyncService.getCalendarStatus();
      if (
        keyStore.loadSettings().onboardingCompleted &&
        status.remoteSyncAllowed &&
        status.autoSyncEnabled &&
        (status.provider === "google_oauth" || status.provider === "ics_url")
      ) {
        calendarSyncService
          .syncActiveCalendar()
          .then((res) => emitToRenderer("constraints-updated", res))
          .catch((err) => console.warn("Startup calendar sync skipped:", err.message));
      }
    }, 3000);
  });
}

app.on("before-quit", () => {
  isQuitting = true;
  stopCalendarAutoLoop();
  if (trackingTimer) {
    clearInterval(trackingTimer);
    trackingTimer = null;
  }
  flushSession("quit");
  closeBrowserBridge();
  closeWidgetWindow();
  if (tray && !tray.isDestroyed()) {
    tray.destroy();
    tray = null;
  }
});

app.on("will-quit", () => {
  closeDatabase();
});

app.on("window-all-closed", () => {
  if (isQuitting || (!tray && process.platform !== "darwin")) {
    app.quit();
  }
});
