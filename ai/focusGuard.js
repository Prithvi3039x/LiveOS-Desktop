const DEFAULT_THRESHOLD_SECONDS = 90;
const NUDGE_COOLDOWN_MS = 180000; // 3 minutes between OS notifications

const DISTRACTION_CATEGORIES = new Set(["entertainment"]);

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
    return this.getState();
  }

  stopFocus() {
    this.activeTask = null;
    this.activePlanBlock = null;
    this.driftSeconds = 0;
    this.isDrifting = false;
    this.lastEvaluatedAt = null;
    this.lastReason = null;
    return this.getState();
  }

  evaluate({ category = "other", app = "", title = "", idle = false } = {}) {
    const now = Date.now();
    if (!this.activeTask) {
      this.lastEvaluatedAt = now;
      return { shouldNotify: false, onTaskDeltaSeconds: 0, state: this.getState() };
    }

    if (idle) {
      this.lastEvaluatedAt = now;
      return { shouldNotify: false, onTaskDeltaSeconds: 0, state: this.getState() };
    }

    const deltaSeconds = this.lastEvaluatedAt
      ? Math.min(15, Math.max(1, Math.round((now - this.lastEvaluatedAt) / 1000)))
      : 3;
    this.lastEvaluatedAt = now;

    const normalizedCat = String(category || "other").toLowerCase();
    const offTask = DISTRACTION_CATEGORIES.has(normalizedCat);

    if (offTask) {
      this.driftSeconds += deltaSeconds;
      this.isDrifting = this.driftSeconds >= this.thresholdSeconds;
      this.lastReason = `${app} (${normalizedCat}): ${String(title || "").slice(0, 60)}`;

      if (this.isDrifting && now - this.lastNudgeAt >= NUDGE_COOLDOWN_MS) {
        this.lastNudgeAt = now;
        const stepContext = this.activePlanBlock?.stepTitle
          ? ` (${this.activePlanBlock.stepTitle})`
          : "";
        return {
          shouldNotify: true,
          onTaskDeltaSeconds: 0,
          notificationTitle: `Focus Guard: "${this.activeTask.title}"${stepContext}`,
          notificationBody: `You drifted to ${app} for ${Math.round(this.driftSeconds / 60)}m. Ready to jump back in?`,
          state: this.getState(),
        };
      }
      return { shouldNotify: false, onTaskDeltaSeconds: 0, state: this.getState() };
    } else {
      this.driftSeconds = 0;
      this.isDrifting = false;
      this.lastReason = null;
    }

    return {
      shouldNotify: false,
      onTaskDeltaSeconds: this.activePlanBlock ? deltaSeconds : 0,
      state: this.getState(),
    };
  }

  getState() {
    return {
      activeTask: this.activeTask,
      activePlanBlock: this.activePlanBlock,
      thresholdSeconds: this.thresholdSeconds,
      driftSeconds: this.driftSeconds,
      isDrifting: this.isDrifting,
      lastReason: this.lastReason,
    };
  }
}

module.exports = new FocusGuard();
module.exports.FocusGuard = FocusGuard;
