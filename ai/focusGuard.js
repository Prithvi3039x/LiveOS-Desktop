const DEFAULT_THRESHOLD_SECONDS = 90;
const NUDGE_COOLDOWN_MS = 180000; // 3 minutes between OS notifications
const DEFAULT_SNOOZE_MINUTES = 5;

const DISTRACTION_CATEGORIES = new Set(["entertainment"]);
const COMMUNICATION_CATEGORIES = new Set(["communication"]);
const WORK_SAFE_CATEGORIES = new Set(["development", "education", "research", "productivity"]);

const DEVELOPER_SUBDOMAIN_EXCEPTIONS =
  /^(developers\.facebook\.com|developers\.instagram\.com|api\.whatsapp\.com|api\.slack\.com|discord\.com)$/i;

const TIER2_SOCIAL_DOMAINS = [
  "instagram.com",
  "facebook.com",
  "fb.com",
  "tiktok.com",
  "threads.net",
  "snapchat.com",
  "pinterest.com",
  "netflix.com",
  "twitch.tv",
  "primevideo.com",
  "hotstar.com",
  "9gag.com",
];

const TIER1_COMM_DOMAINS = [
  "web.whatsapp.com",
  "whatsapp.com",
  "slack.com",
  "discord.com",
  "teams.microsoft.com",
  "zoom.us",
  "meet.google.com",
  "chat.google.com",
  "mail.google.com",
  "web.telegram.org",
  "t.me",
];

const TIER2_SHORT_FEED_TITLE_PATTERN =
  /(#shorts\b|\byoutube shorts\b|\binstagram reels\b|\bfacebook watch\b|\breels\b|\btiktok\b)/i;

const TIER2_DESKTOP_PATTERN = /\b(instagram|facebook|netflix|steam|epic games|tiktok)\b/i;
const TIER1_DESKTOP_PATTERN =
  /\b(whatsapp|slack|discord|microsoft teams|zoom|telegram|outlook|thunderbird)\b/i;
const BROWSER_APP_PATTERN = /\b(chrome|brave|edge|msedge|firefox|arc|opera)\b/i;

const EXPLICIT_PLATFORM_KEYWORDS = [
  { key: "whatsapp", domains: ["web.whatsapp.com", "whatsapp.com"] },
  { key: "slack", domains: ["slack.com"] },
  { key: "discord", domains: ["discord.com"] },
  { key: "telegram", domains: ["web.telegram.org", "t.me"] },
  { key: "instagram", domains: ["instagram.com"] },
  { key: "facebook", domains: ["facebook.com", "fb.com"] },
  { key: "tiktok", domains: ["tiktok.com"] },
  { key: "twitch", domains: ["twitch.tv"] },
  { key: "netflix", domains: ["netflix.com"] },
  { key: "youtube", domains: ["youtube.com"] },
  { key: "gmail", domains: ["mail.google.com"] },
  { key: "zoom", domains: ["zoom.us"] },
  { key: "meet", domains: ["meet.google.com"] },
  { key: "teams", domains: ["teams.microsoft.com"] },
];

function normalizeDomain(rawDomain = "") {
  return String(rawDomain || "")
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, "")
    .replace(/^www\./, "");
}

function normalizeAppKey(rawApp = "") {
  return String(rawApp || "")
    .trim()
    .toLowerCase()
    .replace(/\.exe$/i, "")
    .replace(/\s+/g, " ");
}

function matchesDomainList(cleanDomain, list) {
  if (!cleanDomain) return null;
  for (const candidate of list) {
    if (cleanDomain === candidate || cleanDomain.endsWith(`.${candidate}`)) {
      return candidate;
    }
  }
  return null;
}

function buildGoalText(activeTask, activePlanBlock) {
  if (!activeTask) return "";
  return `${activeTask.title || ""} ${activeTask.context || ""} ${activePlanBlock?.stepTitle || ""}`.toLowerCase();
}

function isPlatformExplicitlyInGoal({ cleanDomain, appLower, titleLower, goalText }) {
  if (!goalText) return false;
  for (const item of EXPLICIT_PLATFORM_KEYWORDS) {
    if (!goalText.includes(item.key)) continue;
    if (cleanDomain && matchesDomainList(cleanDomain, item.domains)) return true;
    if (!cleanDomain && (appLower.includes(item.key) || titleLower.includes(item.key))) {
      return true;
    }
  }
  return false;
}

function isDeveloperSubdomainException(cleanDomain, titleLower) {
  if (!cleanDomain) return false;
  if (cleanDomain === "discord.com" && !titleLower.includes("developer")) {
    return false;
  }
  return DEVELOPER_SUBDOMAIN_EXCEPTIONS.test(cleanDomain);
}

function buildTargetDescriptor({ app = "", title = "", domain = "" }) {
  const cleanDomain = normalizeDomain(domain);
  const appName = String(app || "").trim();
  const titleText = String(title || "").trim();
  const isBrowser = Boolean(cleanDomain) || BROWSER_APP_PATTERN.test(appName);
  const targetType = isBrowser ? "browser" : "desktop";

  let targetKey = cleanDomain
    ? `domain:${cleanDomain}`
    : `app:${normalizeAppKey(appName || "unknown")}`;
  let targetLabel = cleanDomain || appName || "Window";

  if (TIER2_SHORT_FEED_TITLE_PATTERN.test(titleText)) {
    if (cleanDomain === "youtube.com" || cleanDomain === "m.youtube.com") {
      targetKey = "domain:youtube.com#shorts";
      targetLabel = "YouTube Shorts";
    } else if (cleanDomain === "instagram.com" || cleanDomain === "m.instagram.com") {
      targetLabel = "Instagram Reels";
    } else if (cleanDomain === "facebook.com" || cleanDomain === "m.facebook.com") {
      targetLabel = "Facebook Reels/Watch";
    }
  }

  return {
    cleanDomain,
    appName,
    appLower: appName.toLowerCase(),
    titleText,
    titleLower: titleText.toLowerCase(),
    isBrowser,
    targetType,
    targetKey,
    targetLabel,
  };
}

function matchCustomRule(descriptor, rules = [], { allowTitleMatch = false } = {}) {
  if (!Array.isArray(rules) || rules.length === 0) return null;
  const appKey = normalizeAppKey(descriptor.appName);
  const domainLabels = descriptor.cleanDomain ? descriptor.cleanDomain.split(".") : [];

  for (const rule of rules) {
    const pattern = String(rule?.pattern || "")
      .trim()
      .toLowerCase();
    if (!pattern) continue;

    if (descriptor.cleanDomain) {
      if (descriptor.cleanDomain === pattern || descriptor.cleanDomain.endsWith(`.${pattern}`)) {
        return rule;
      }
      if (!pattern.includes(".") && domainLabels.includes(pattern)) {
        return rule;
      }
    }

    if (!descriptor.isBrowser || !descriptor.cleanDomain) {
      if (
        appKey === pattern ||
        appKey.includes(pattern) ||
        (allowTitleMatch && descriptor.titleLower.includes(pattern)) ||
        (!descriptor.cleanDomain && descriptor.titleLower.includes(pattern))
      ) {
        return rule;
      }
    }
  }
  return null;
}

class FocusGuard {
  constructor() {
    this.activeTask = null;
    this.activePlanBlock = null;
    this.thresholdSeconds = DEFAULT_THRESHOLD_SECONDS;
    this.driftSeconds = 0;
    this.isDrifting = false;
    this.lastNudgeAt = 0;
    this.lastEvaluatedAt = null;
    this.lastReason = null;

    // 3-Zone Focus state
    this.zone = "inactive"; // "inactive" | "allowed" | "snoozed" | "tier1_warning" | "tier2_social"
    this.targetKey = null;
    this.targetLabel = null;
    this.targetType = null;
    this.targetDomain = null;
    this.targetTabId = null;
    this.canCloseTab = false;
    this.zoneReason = null;
    this.snoozedUntil = null;
    this.snoozes = new Map();
    this.lastPromptKey = null;
    this.lastZone = "inactive";

    // Custom Focus Guard lists & distraction-avoided counters
    this.customAllowRules = [];
    this.customBlockRules = [];
    this.savesToday = 0;
    this.savesTotal = 0;
    this.activeDistraction = null;
    this.lastSelfSaveAtByTarget = new Map();
  }

  startFocus(task, thresholdSeconds = DEFAULT_THRESHOLD_SECONDS, options = {}) {
    if (!task || !task.id) {
      throw new Error("Valid task is required to start Focus Guard.");
    }
    this.activeTask = {
      id: task.id,
      title: String(task.title || "Focused Task"),
      context: task.context || null,
    };
    if (options && options.planBlockId) {
      this.activePlanBlock = {
        id: Number(options.planBlockId),
        stepId: options.stepId ? Number(options.stepId) : null,
        stepTitle: options.stepTitle ? String(options.stepTitle).slice(0, 160) : null,
      };
    } else {
      this.activePlanBlock = null;
    }
    this.thresholdSeconds = Math.max(30, Number(thresholdSeconds || DEFAULT_THRESHOLD_SECONDS));
    this.driftSeconds = 0;
    this.isDrifting = false;
    this.lastNudgeAt = 0;
    this.lastEvaluatedAt = Date.now();
    this.lastReason = null;

    this.zone = "allowed";
    this.targetKey = null;
    this.targetLabel = null;
    this.targetType = null;
    this.targetDomain = null;
    this.targetTabId = null;
    this.canCloseTab = false;
    this.zoneReason = null;
    this.snoozedUntil = null;
    this.snoozes.clear();
    this.lastPromptKey = null;
    this.lastZone = "allowed";
    this.activeDistraction = null;
    this.lastSelfSaveAtByTarget.clear();

    return this.getState();
  }

  stopFocus() {
    this.activeTask = null;
    this.activePlanBlock = null;
    this.driftSeconds = 0;
    this.isDrifting = false;
    this.lastEvaluatedAt = null;
    this.lastReason = null;

    this.zone = "inactive";
    this.targetKey = null;
    this.targetLabel = null;
    this.targetType = null;
    this.targetDomain = null;
    this.targetTabId = null;
    this.canCloseTab = false;
    this.zoneReason = null;
    this.snoozedUntil = null;
    this.snoozes.clear();
    this.lastPromptKey = null;
    this.lastZone = "inactive";
    this.activeDistraction = null;
    this.lastSelfSaveAtByTarget.clear();

    return this.getState();
  }

  setCustomRules(rules = {}) {
    this.customAllowRules = Array.isArray(rules?.allow) ? rules.allow : [];
    this.customBlockRules = Array.isArray(rules?.block) ? rules.block : [];
    return this.getState();
  }

  setSaveStats(stats = {}) {
    this.savesToday = Math.max(0, Number(stats?.savesToday || 0));
    this.savesTotal = Math.max(0, Number(stats?.savesTotal || 0));
    return this.getState();
  }

  resolveActiveDistraction(now = Date.now()) {
    if (this.activeDistraction?.targetKey) {
      this.lastSelfSaveAtByTarget.set(this.activeDistraction.targetKey, now);
    }
    this.activeDistraction = null;
  }

  pruneExpiredSnoozes(now = Date.now()) {
    for (const [key, entry] of this.snoozes.entries()) {
      if (entry.expiresAt !== null && entry.expiresAt <= now) {
        this.snoozes.delete(key);
      }
    }
  }

  snoozeTarget(targetKey, durationMinutes = DEFAULT_SNOOZE_MINUTES, now = Date.now()) {
    if (!this.activeTask || !targetKey) {
      return this.getState();
    }
    const cleanKey = String(targetKey).trim();
    if (!cleanKey) return this.getState();

    const parsedMinutes = durationMinutes === null ? 0 : Number(durationMinutes);
    const expiresAt =
      Number.isFinite(parsedMinutes) && parsedMinutes > 0 ? now + parsedMinutes * 60_000 : null;

    const existingLabel =
      this.targetKey === cleanKey && this.targetLabel
        ? this.targetLabel
        : cleanKey.replace(/^(domain|app):/, "");

    this.snoozes.set(cleanKey, {
      targetKey: cleanKey,
      label: existingLabel,
      expiresAt,
      createdAt: now,
    });

    if (this.targetKey === cleanKey) {
      this.driftSeconds = 0;
      this.isDrifting = false;
      this.lastReason = null;
      this.activeDistraction = null;
      this.zone = "snoozed";
      this.lastZone = "snoozed";
      this.lastPromptKey = null;
      this.snoozedUntil = expiresAt;
      this.zoneReason = expiresAt
        ? `Snoozed for ${Math.round((expiresAt - now) / 60_000)}m`
        : "Allowed for this focus session";
    }

    return this.getState();
  }

  clearSnooze(targetKey) {
    if (!targetKey) return this.getState();
    const cleanKey = String(targetKey).trim();
    if (!cleanKey) return this.getState();
    this.snoozes.delete(cleanKey);
    if (this.targetKey === cleanKey && this.zone === "snoozed") {
      this.snoozedUntil = null;
    }
    return this.getState();
  }

  classifyZone({ category = "other", app = "", title = "", domain = "" }, now = Date.now()) {
    this.pruneExpiredSnoozes(now);

    const normalizedCat = String(category || "other").toLowerCase();
    const descriptor = buildTargetDescriptor({ app, title, domain });
    const goalText = buildGoalText(this.activeTask, this.activePlanBlock);

    const matchedAllowRule = matchCustomRule(descriptor, this.customAllowRules);
    if (matchedAllowRule) {
      return {
        zone: "allowed",
        ...descriptor,
        snoozedUntil: null,
        zoneReason: `Always Allow rule (${matchedAllowRule.pattern})`,
      };
    }

    // Active snooze takes precedence over Tier 1 warning (and any manually snoozed key)
    const activeSnooze = this.snoozes.get(descriptor.targetKey);
    if (activeSnooze) {
      return {
        zone: "snoozed",
        ...descriptor,
        snoozedUntil: activeSnooze.expiresAt,
        zoneReason: activeSnooze.expiresAt
          ? "Communication snoozed temporarily"
          : "Allowed for this focus session",
      };
    }

    const matchedBlockRule = matchCustomRule(descriptor, this.customBlockRules, {
      allowTitleMatch: !WORK_SAFE_CATEGORIES.has(normalizedCat),
    });
    if (matchedBlockRule) {
      return {
        zone: "tier2_social",
        ...descriptor,
        snoozedUntil: null,
        zoneReason: `Strict Distractions rule (${matchedBlockRule.pattern})`,
      };
    }

    if (isDeveloperSubdomainException(descriptor.cleanDomain, descriptor.titleLower)) {
      return {
        zone: "allowed",
        ...descriptor,
        snoozedUntil: null,
        zoneReason: "Developer docs/console exception",
      };
    }

    if (
      isPlatformExplicitlyInGoal({
        cleanDomain: descriptor.cleanDomain,
        appLower: descriptor.appLower,
        titleLower: descriptor.titleLower,
        goalText,
      })
    ) {
      return {
        zone: "allowed",
        ...descriptor,
        snoozedUntil: null,
        zoneReason: "Relevant to active goal",
      };
    }

    const matchedSocialDomain = matchesDomainList(descriptor.cleanDomain, TIER2_SOCIAL_DOMAINS);
    const hasShortFeedTitle =
      TIER2_SHORT_FEED_TITLE_PATTERN.test(descriptor.titleText) &&
      (descriptor.isBrowser || !WORK_SAFE_CATEGORIES.has(normalizedCat));
    const hasTier2DesktopApp =
      !descriptor.isBrowser &&
      !WORK_SAFE_CATEGORIES.has(normalizedCat) &&
      TIER2_DESKTOP_PATTERN.test(`${descriptor.appName} ${descriptor.titleText}`);

    if (
      matchedSocialDomain ||
      hasShortFeedTitle ||
      hasTier2DesktopApp ||
      DISTRACTION_CATEGORIES.has(normalizedCat)
    ) {
      return {
        zone: "tier2_social",
        ...descriptor,
        snoozedUntil: null,
        zoneReason: matchedSocialDomain
          ? `Social / distraction feed (${matchedSocialDomain})`
          : hasShortFeedTitle
            ? "Short-form distraction feed (Reels / Shorts)"
            : `${descriptor.targetLabel} classified as distraction`,
      };
    }

    const matchedCommDomain = matchesDomainList(descriptor.cleanDomain, TIER1_COMM_DOMAINS);
    const hasTier1DesktopApp =
      !descriptor.isBrowser &&
      !WORK_SAFE_CATEGORIES.has(normalizedCat) &&
      TIER1_DESKTOP_PATTERN.test(`${descriptor.appName} ${descriptor.titleText}`);

    if (matchedCommDomain || hasTier1DesktopApp || COMMUNICATION_CATEGORIES.has(normalizedCat)) {
      return {
        zone: "tier1_warning",
        ...descriptor,
        snoozedUntil: null,
        zoneReason: matchedCommDomain
          ? `Communication tab (${matchedCommDomain})`
          : `${descriptor.targetLabel} (communication)`,
      };
    }

    return {
      zone: "allowed",
      ...descriptor,
      snoozedUntil: null,
      zoneReason: WORK_SAFE_CATEGORIES.has(normalizedCat)
        ? `On-task (${normalizedCat})`
        : "Allowed workspace activity",
    };
  }

  evaluate({
    category = "other",
    app = "",
    title = "",
    domain = "",
    tabId = null,
    idle = false,
  } = {}) {
    const now = Date.now();
    if (!this.activeTask) {
      this.lastEvaluatedAt = now;
      this.zone = "inactive";
      this.targetKey = null;
      this.targetLabel = null;
      this.targetType = null;
      this.targetDomain = null;
      this.targetTabId = null;
      this.canCloseTab = false;
      return {
        zone: "inactive",
        shouldNotify: false,
        shouldAutoExpandOrb: false,
        shouldAutoCollapseOrb: false,
        onTaskDeltaSeconds: 0,
        recordedSave: null,
        state: this.getState(now),
      };
    }

    if (idle) {
      this.lastEvaluatedAt = now;
      return {
        zone: this.zone,
        shouldNotify: false,
        shouldAutoExpandOrb: false,
        shouldAutoCollapseOrb: false,
        onTaskDeltaSeconds: 0,
        recordedSave: null,
        state: this.getState(now),
      };
    }

    const deltaSeconds = this.lastEvaluatedAt
      ? Math.min(15, Math.max(1, Math.round((now - this.lastEvaluatedAt) / 1000)))
      : 3;
    this.lastEvaluatedAt = now;

    const prevZone = this.lastZone;
    const prevPromptKey = this.lastPromptKey;
    const classified = this.classifyZone({ category, app, title, domain }, now);
    const normalizedTabId = Number.isInteger(tabId) && tabId >= 0 ? tabId : null;

    this.zone = classified.zone;
    this.targetKey = classified.targetKey;
    this.targetLabel = classified.targetLabel;
    this.targetType = classified.targetType;
    this.targetDomain = classified.cleanDomain || null;
    this.targetTabId = classified.targetType === "browser" ? normalizedTabId : null;
    this.canCloseTab = classified.targetType === "browser" && this.targetTabId !== null;
    this.zoneReason = classified.zoneReason;
    this.snoozedUntil = classified.snoozedUntil;

    const stepContext = this.activePlanBlock?.stepTitle
      ? ` (${this.activePlanBlock.stepTitle})`
      : "";

    if (classified.zone === "tier2_social") {
      this.driftSeconds += deltaSeconds;
      this.isDrifting = this.driftSeconds >= this.thresholdSeconds;
      this.lastReason = `${classified.targetLabel}: ${String(title || classified.zoneReason).slice(0, 60)}`;
      this.activeDistraction = {
        targetKey: classified.targetKey,
        targetLabel: classified.targetLabel,
        zone: "tier2_social",
      };

      const promptKey = `tier2:${classified.targetKey}`;
      const shouldAutoExpandOrb = prevPromptKey !== promptKey;
      this.lastPromptKey = promptKey;
      this.lastZone = "tier2_social";

      if (this.isDrifting && now - this.lastNudgeAt >= NUDGE_COOLDOWN_MS) {
        this.lastNudgeAt = now;
        return {
          zone: "tier2_social",
          shouldNotify: true,
          shouldAutoExpandOrb,
          shouldAutoCollapseOrb: false,
          onTaskDeltaSeconds: 0,
          recordedSave: null,
          notificationTitle: `Focus Guard: "${this.activeTask.title}"${stepContext}`,
          notificationBody: `Close ${classified.targetLabel} and jump back into your goal.`,
          state: this.getState(now),
        };
      }

      return {
        zone: "tier2_social",
        shouldNotify: false,
        shouldAutoExpandOrb,
        shouldAutoCollapseOrb: false,
        onTaskDeltaSeconds: 0,
        recordedSave: null,
        state: this.getState(now),
      };
    }

    if (classified.zone === "tier1_warning") {
      this.driftSeconds = 0;
      this.isDrifting = false;
      this.lastReason = `${classified.targetLabel}: ${classified.zoneReason}`;
      this.activeDistraction = null;

      const promptKey = `tier1:${classified.targetKey}`;
      const shouldAutoExpandOrb = prevPromptKey !== promptKey;
      this.lastPromptKey = promptKey;
      this.lastZone = "tier1_warning";

      return {
        zone: "tier1_warning",
        shouldNotify: false,
        shouldAutoExpandOrb,
        shouldAutoCollapseOrb: false,
        onTaskDeltaSeconds: 0,
        recordedSave: null,
        state: this.getState(now),
      };
    }

    // "allowed" or "snoozed"
    this.driftSeconds = 0;
    this.isDrifting = false;
    this.lastReason = null;
    this.lastPromptKey = null;
    this.lastZone = classified.zone;

    let recordedSave = null;
    if (classified.zone === "allowed" && this.activeDistraction?.zone === "tier2_social") {
      const prior = this.activeDistraction;
      const lastSavedAt = this.lastSelfSaveAtByTarget.get(prior.targetKey) || 0;
      if (now - lastSavedAt >= 15_000) {
        this.lastSelfSaveAtByTarget.set(prior.targetKey, now);
        recordedSave = {
          targetKey: prior.targetKey,
          targetLabel: prior.targetLabel,
          actionType: "self_corrected",
        };
      }
    }
    this.activeDistraction = null;

    const wasAlerting = prevZone === "tier1_warning" || prevZone === "tier2_social";
    const onTaskDeltaSeconds =
      classified.zone === "allowed" && (this.activePlanBlock || this.activeTask) ? deltaSeconds : 0;

    return {
      zone: classified.zone,
      shouldNotify: false,
      shouldAutoExpandOrb: false,
      shouldAutoCollapseOrb: wasAlerting,
      onTaskDeltaSeconds,
      recordedSave,
      state: this.getState(now),
    };
  }

  getState(now = Date.now()) {
    this.pruneExpiredSnoozes(now);
    const activeSnoozes = [];
    for (const entry of this.snoozes.values()) {
      activeSnoozes.push({
        targetKey: entry.targetKey,
        label: entry.label,
        expiresAt: entry.expiresAt,
      });
    }

    return {
      activeTask: this.activeTask,
      activePlanBlock: this.activePlanBlock,
      thresholdSeconds: this.thresholdSeconds,
      driftSeconds: this.driftSeconds,
      isDrifting: this.isDrifting,
      lastReason: this.lastReason,
      zone: this.zone,
      targetKey: this.targetKey,
      targetLabel: this.targetLabel,
      targetType: this.targetType,
      targetDomain: this.targetDomain,
      targetTabId: this.targetTabId,
      canCloseTab: this.canCloseTab,
      zoneReason: this.zoneReason,
      snoozedUntil: this.snoozedUntil,
      activeSnoozes,
      customRules: {
        allow: this.customAllowRules,
        block: this.customBlockRules,
      },
      savesToday: this.savesToday,
      savesTotal: this.savesTotal,
    };
  }
}

module.exports = new FocusGuard();
module.exports.FocusGuard = FocusGuard;
module.exports.normalizeDomain = normalizeDomain;
module.exports.TIER2_SOCIAL_DOMAINS = TIER2_SOCIAL_DOMAINS;
module.exports.TIER1_COMM_DOMAINS = TIER1_COMM_DOMAINS;
