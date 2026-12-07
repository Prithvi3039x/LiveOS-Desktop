function truncateLabel(text = "", maxLen = 36) {
  const clean = String(text || "").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 1))}…`;
}

function formatZoneLabel(zone = "inactive") {
  switch (zone) {
    case "tier2_social":
      return "Distraction alert";
    case "tier1_warning":
      return "Communication check";
    case "snoozed":
      return "Snoozed";
    case "allowed":
      return "On-task";
    default:
      return "Inactive";
  }
}

function buildTrayPresentation({
  focusState = null,
  trackingActive = false,
  widgetVisible = false,
  mainWindowVisible = true,
  onboardingCompleted = false,
  tasks = [],
  handlers = {},
} = {}) {
  const savesToday = Number(focusState?.savesToday || 0);
  const activeTask = focusState?.activeTask || null;
  const zoneLabel = formatZoneLabel(focusState?.zone);

  const statusLine = !onboardingCompleted
    ? "LiveOS — Finish setup to start tracking"
    : activeTask
      ? `Focusing: ${truncateLabel(activeTask.title, 30)} (${zoneLabel})`
      : trackingActive
        ? "LiveOS — Tracking on"
        : "LiveOS — Tracking paused";

  const tooltip = activeTask
    ? truncateLabel(`LiveOS — Focusing: ${activeTask.title} (${savesToday} avoided)`, 120)
    : truncateLabel(
        `LiveOS — ${trackingActive ? "Tracking on" : "Tracking paused"} · ${savesToday} avoided today`,
        120
      );

  const taskList = Array.isArray(tasks) ? tasks.slice(0, 6) : [];

  const focusMenuItem = activeTask
    ? {
        label: `End Focus (${truncateLabel(activeTask.title, 24)})`,
        click: () => handlers.onStopFocus?.(),
      }
    : taskList.length > 0
      ? {
          label: "Quick Start Focus",
          submenu: taskList.map((task) => ({
            label: truncateLabel(task.title, 34),
            click: () => handlers.onStartFocus?.(task.id),
          })),
        }
      : {
          label: "Open LiveOS to Create a Goal",
          click: () => handlers.onShowMainWindow?.(),
        };

  const template = [
    { label: statusLine, enabled: false },
    { label: `Distractions avoided today: ${savesToday}`, enabled: false },
    { type: "separator" },
    {
      label: mainWindowVisible ? "Hide Dashboard Window" : "Open LiveOS Dashboard",
      click: () => handlers.onToggleMainWindow?.(),
    },
    focusMenuItem,
    {
      label: "Show Floating Status Orb",
      type: "checkbox",
      checked: Boolean(widgetVisible),
      enabled: Boolean(onboardingCompleted),
      click: () => handlers.onToggleWidget?.(),
    },
    {
      label: "Activity Tracking Enabled",
      type: "checkbox",
      checked: Boolean(trackingActive),
      enabled: Boolean(onboardingCompleted),
      click: () => handlers.onToggleTracking?.(),
    },
    { type: "separator" },
    {
      label: "Quit LiveOS",
      click: () => handlers.onQuit?.(),
    },
  ];

  const signature = JSON.stringify({
    statusLine,
    savesToday,
    mainWindowVisible: Boolean(mainWindowVisible),
    widgetVisible: Boolean(widgetVisible),
    trackingActive: Boolean(trackingActive),
    onboardingCompleted: Boolean(onboardingCompleted),
    activeTaskId: activeTask?.id ?? null,
    taskIds: taskList.map((t) => `${t.id}:${t.title}`),
  });

  return {
    tooltip,
    template,
    signature,
  };
}

module.exports = {
  truncateLabel,
  formatZoneLabel,
  buildTrayPresentation,
};
