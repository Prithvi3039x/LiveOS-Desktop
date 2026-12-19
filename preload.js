const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("liveOS", {
  getSessions: () => ipcRenderer.invoke("get-sessions"),
  getActivityAnalytics: (daysBack) => ipcRenderer.invoke("get-activity-analytics", daysBack),
  getTaskTrackedSeconds: () => ipcRenderer.invoke("get-task-tracked-seconds"),
  correctSessionCategory: (sessionId, newCategory) =>
    ipcRenderer.invoke("correct-session-category", sessionId, newCategory),

  onCurrentActivity: (callback) => {
    const handler = (_, data) => callback(data);
    ipcRenderer.on("current-activity", handler);
    return () => ipcRenderer.removeListener("current-activity", handler);
  },

  getFocusState: () => ipcRenderer.invoke("get-focus-state"),
  startFocus: (taskId, thresholdSeconds, options) =>
    ipcRenderer.invoke("start-focus", taskId, thresholdSeconds, options),
  stopFocus: () => ipcRenderer.invoke("stop-focus"),
  snoozeFocusTarget: (targetKey, durationMinutes) =>
    ipcRenderer.invoke("snooze-focus-target", targetKey, durationMinutes),
  clearFocusSnooze: (targetKey) => ipcRenderer.invoke("clear-focus-snooze", targetKey),
  getFocusRules: () => ipcRenderer.invoke("get-focus-rules"),
  addFocusRule: (payload) => ipcRenderer.invoke("add-focus-rule", payload),
  deleteFocusRule: (ruleId) => ipcRenderer.invoke("delete-focus-rule", ruleId),
  getFocusStats: () => ipcRenderer.invoke("get-focus-stats"),
  closeDistractionTab: () => ipcRenderer.invoke("close-distraction-tab"),
  returnToWork: () => ipcRenderer.invoke("return-to-work"),
  onFocusGuardUpdate: (callback) => {
    const handler = (_, data) => callback(data);
    ipcRenderer.on("focus-guard-update", handler);
    return () => ipcRenderer.removeListener("focus-guard-update", handler);
  },

  getTasks: () => ipcRenderer.invoke("get-tasks"),
  createTask: (task) => ipcRenderer.invoke("create-task", task),
  updateTask: (id, task) => ipcRenderer.invoke("update-task", id, task),
  deleteTask: (id) => ipcRenderer.invoke("delete-task", id),

  getTaskSteps: (taskId) => ipcRenderer.invoke("get-task-steps", taskId),
  createTaskStep: (taskId, title) => ipcRenderer.invoke("create-task-step", taskId, title),
  updateTaskStep: (id, updates) => ipcRenderer.invoke("update-task-step", id, updates),
  deleteTaskStep: (id) => ipcRenderer.invoke("delete-task-step", id),
  reorderTaskSteps: (taskId, orderedIds) =>
    ipcRenderer.invoke("reorder-task-steps", taskId, orderedIds),

  getConstraints: () => ipcRenderer.invoke("get-constraints"),
  createConstraint: (constraint) => ipcRenderer.invoke("create-constraint", constraint),
  updateConstraint: (id, constraint) => ipcRenderer.invoke("update-constraint", id, constraint),
  deleteConstraint: (id) => ipcRenderer.invoke("delete-constraint", id),

  getCalendarStatus: () => ipcRenderer.invoke("get-calendar-status"),
  saveGoogleCalendarClient: (payload) => ipcRenderer.invoke("save-google-calendar-client", payload),
  clearGoogleCalendarClient: () => ipcRenderer.invoke("clear-google-calendar-client"),
  connectGoogleCalendar: () => ipcRenderer.invoke("connect-google-calendar"),
  syncCalendarNow: () => ipcRenderer.invoke("sync-calendar-now"),
  setSelectedCalendars: (calendarIds) => ipcRenderer.invoke("set-selected-calendars", calendarIds),
  saveCalendarIcsUrl: (feedUrl) => ipcRenderer.invoke("save-calendar-ics-url", feedUrl),
  importCalendarIcsFile: () => ipcRenderer.invoke("import-calendar-ics-file"),
  setCalendarSyncPreferences: (prefs) => ipcRenderer.invoke("set-calendar-sync-preferences", prefs),
  disconnectCalendar: (opts) => ipcRenderer.invoke("disconnect-calendar", opts),
  onConstraintsUpdated: (callback) => {
    const handler = (_, data) => callback(data);
    ipcRenderer.on("constraints-updated", handler);
    return () => ipcRenderer.removeListener("constraints-updated", handler);
  },

  getEnergyPreferences: () => ipcRenderer.invoke("get-energy-preferences"),
  saveEnergyPreferences: (preferences) =>
    ipcRenderer.invoke("save-energy-preferences", preferences),

  getKeyStatus: () => ipcRenderer.invoke("get-key-status"),
  setApiKey: (apiKey) => ipcRenderer.invoke("set-api-key", apiKey),
  clearApiKey: () => ipcRenderer.invoke("clear-api-key"),
  saveAiSettings: (settings) => ipcRenderer.invoke("save-ai-settings", settings),
  completeOnboarding: (payload) => ipcRenderer.invoke("complete-onboarding", payload),

  getWorkBlocks: () => ipcRenderer.invoke("get-work-blocks"),
  rebuildWorkBlocks: () => ipcRenderer.invoke("rebuild-work-blocks"),

  getProposals: (status) => ipcRenderer.invoke("get-proposals", status),
  resolveProposal: (proposalId, decision) =>
    ipcRenderer.invoke("resolve-proposal", proposalId, decision),

  getPrivacyLedger: (limit) => ipcRenderer.invoke("get-privacy-ledger", limit),
  clearPrivacyLedger: () => ipcRenderer.invoke("clear-privacy-ledger"),

  getCacheStats: () => ipcRenderer.invoke("get-cache-stats"),
  decomposeGoal: (taskId) => ipcRenderer.invoke("decompose-goal", taskId),
  generateDayPlan: () => ipcRenderer.invoke("generate-day-plan"),
  generateWeeklyReview: () => ipcRenderer.invoke("generate-weekly-review"),

  clarifyGoal: (goalDraft) => ipcRenderer.invoke("clarify-goal", goalDraft),
  generateGuidedPlan: (payload) => ipcRenderer.invoke("generate-guided-plan", payload),
  getActivePlan: (planDate) => ipcRenderer.invoke("get-active-plan", planDate),
  savePlan: (payload) => ipcRenderer.invoke("save-plan", payload),
  updatePlanBlock: (blockId, updates) => ipcRenderer.invoke("update-plan-block", blockId, updates),
  replanRemaining: (payload) => ipcRenderer.invoke("replan-remaining", payload),
  getStepGuidance: (payload) => ipcRenderer.invoke("get-step-guidance", payload),
  getStepCheckIn: () => ipcRenderer.invoke("get-step-checkin"),
  completeStepCheckIn: (blockId) => ipcRenderer.invoke("complete-step-checkin", blockId),
  extendStepCheckIn: (blockId, extendMinutes) =>
    ipcRenderer.invoke("extend-step-checkin", blockId, extendMinutes),
  dismissStepCheckIn: (blockId) => ipcRenderer.invoke("dismiss-step-checkin", blockId),
  onStepCheckInPrompt: (callback) => {
    const handler = (_, data) => callback(data);
    ipcRenderer.on("step-checkin-prompt", handler);
    return () => ipcRenderer.removeListener("step-checkin-prompt", handler);
  },
  onActivePlanUpdate: (callback) => {
    const handler = (_, data) => callback(data);
    ipcRenderer.on("active-plan-updated", handler);
    return () => ipcRenderer.removeListener("active-plan-updated", handler);
  },

  moveWidget: (x, y) => ipcRenderer.send("move-widget", { x, y }),
  setWidgetExpanded: (expanded) => ipcRenderer.invoke("set-widget-expanded", Boolean(expanded)),
  onWidgetExpandedChanged: (callback) => {
    const handler = (_, expanded) => callback(Boolean(expanded));
    ipcRenderer.on("widget-expanded-changed", handler);
    return () => ipcRenderer.removeListener("widget-expanded-changed", handler);
  },
  openMainApp: () => ipcRenderer.invoke("open-main-app"),
  getExtensionStatus: () => ipcRenderer.invoke("get-extension-status"),
  openExtensionFolder: () => ipcRenderer.invoke("open-extension-folder"),
  getStartupSetting: () => ipcRenderer.invoke("get-startup-setting"),
  setStartupSetting: (openAtLogin) =>
    ipcRenderer.invoke("set-startup-setting", Boolean(openAtLogin)),
  getDatabaseInfo: () => ipcRenderer.invoke("get-database-info"),
  exportDatabaseBackup: () => ipcRenderer.invoke("export-database-backup"),
  restoreDatabaseBackup: () => ipcRenderer.invoke("restore-database-backup"),
  getUpdateStatus: () => ipcRenderer.invoke("get-update-status"),
  checkForUpdates: () => ipcRenderer.invoke("check-for-updates"),
  downloadUpdate: () => ipcRenderer.invoke("download-update"),
  installUpdate: () => ipcRenderer.invoke("install-update"),
  onUpdateStatusChanged: (callback) => {
    const handler = (_, data) => callback(data);
    ipcRenderer.on("update-status-changed", handler);
    return () => ipcRenderer.removeListener("update-status-changed", handler);
  },
  onKeyStatusUpdate: (callback) => {
    const handler = (_, data) => callback(data);
    ipcRenderer.on("key-status-updated", handler);
    return () => ipcRenderer.removeListener("key-status-updated", handler);
  },
});
