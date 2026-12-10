const { parseTimeToMinutes } = require("./localPlanner");

/**
 * Tracks active Guided Plan step timing and decides when to prompt the user
 * ("You've reached your planned time for this step — have you completed this?").
 *
 * Fires on whichever happens first while focusing on a step:
 *   1. Accumulated on-task focus seconds on the block reach the armed duration target.
 *   2. The local wall-clock time reaches the step's scheduled endTime (provided Focus started before endTime).
 */
class StepCheckInService {
  constructor() {
    this.armed = null;
    this.activeCheckIn = null;
    this.dismissedSignatures = new Set();
  }

  getActiveCheckIn() {
    return this.activeCheckIn ? { ...this.activeCheckIn } : null;
  }

  buildSignature(blockId, targetEndMin, durationTargetSeconds) {
    return `${blockId}:${targetEndMin ?? "none"}:${durationTargetSeconds}`;
  }

  armBlock(block, { now = new Date(), extendMinutes = null } = {}) {
    if (!block || !block.id) {
      this.reset();
      return null;
    }

    const nowDate = now instanceof Date ? now : new Date(now);
    const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();
    const startMin = parseTimeToMinutes(block.startTime);
    const endMin = parseTimeToMinutes(block.endTime);
    const plannedDurationSeconds =
      startMin !== null && endMin !== null && endMin > startMin
        ? Math.max(60, (endMin - startMin) * 60)
        : 30 * 60;

    const currentSeconds = Math.max(0, Number(block.actualSeconds || 0));
    let durationTargetSeconds;

    if (typeof extendMinutes === "number" && extendMinutes > 0) {
      durationTargetSeconds = currentSeconds + Math.round(extendMinutes * 60);
    } else if (this.armed && Number(this.armed.blockId) === Number(block.id)) {
      // Already armed for this block without extension — preserve existing baseline
      return this.armed;
    } else if (endMin !== null && nowMinutes >= endMin) {
      // Late start after scheduled endTime: require a full step duration of focused work
      durationTargetSeconds = currentSeconds + plannedDurationSeconds;
    } else {
      durationTargetSeconds = Math.max(plannedDurationSeconds, currentSeconds + 60);
      if (currentSeconds === 0) {
        durationTargetSeconds = plannedDurationSeconds;
      }
    }

    const canTriggerByClock = endMin !== null && nowMinutes < endMin;
    const signature = this.buildSignature(block.id, endMin, durationTargetSeconds);

    this.armed = {
      blockId: Number(block.id),
      planId: Number(block.planId),
      taskId: block.taskId ?? null,
      stepId: block.stepId ?? null,
      stepTitle: String(block.stepTitle || block.title || "Current step"),
      startTime: block.startTime,
      endTime: block.endTime,
      plannedDurationSeconds,
      durationTargetSeconds,
      endMinutes: endMin,
      canTriggerByClock,
      signature,
    };
    this.activeCheckIn = null;
    return this.armed;
  }

  reset() {
    this.armed = null;
    this.activeCheckIn = null;
  }

  dismiss(blockId = null) {
    if (this.activeCheckIn) {
      if (blockId === null || Number(blockId) === Number(this.activeCheckIn.blockId)) {
        this.dismissedSignatures.add(this.activeCheckIn.signature);
        this.activeCheckIn = null;
      }
    }
    return this.getActiveCheckIn();
  }

  evaluate({ block, now = new Date() } = {}) {
    if (!block || !block.id || block.status === "completed" || block.status === "skipped") {
      if (this.activeCheckIn || this.armed) {
        this.reset();
        return { shouldNotify: false, checkIn: null, changed: true };
      }
      return { shouldNotify: false, checkIn: null, changed: false };
    }

    if (!this.armed || Number(this.armed.blockId) !== Number(block.id)) {
      this.armBlock(block, { now });
    }

    // Sync latest title/time window if block metadata changed without invalidating current arm
    this.armed.stepTitle = String(block.stepTitle || block.title || this.armed.stepTitle);
    this.armed.startTime = block.startTime || this.armed.startTime;
    this.armed.endTime = block.endTime || this.armed.endTime;

    if (
      this.activeCheckIn &&
      Number(this.activeCheckIn.blockId) === Number(block.id) &&
      this.activeCheckIn.signature === this.armed.signature
    ) {
      return { shouldNotify: false, checkIn: this.getActiveCheckIn(), changed: false };
    }

    if (this.dismissedSignatures.has(this.armed.signature)) {
      return { shouldNotify: false, checkIn: null, changed: false };
    }

    const nowDate = now instanceof Date ? now : new Date(now);
    const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();
    const trackedSeconds = Math.max(0, Number(block.actualSeconds || 0));

    let triggerReason = null;
    if (trackedSeconds >= this.armed.durationTargetSeconds) {
      triggerReason = "duration_reached";
    } else if (
      this.armed.canTriggerByClock &&
      this.armed.endMinutes !== null &&
      nowMinutes >= this.armed.endMinutes
    ) {
      triggerReason = "end_time_reached";
    }

    if (!triggerReason) {
      return { shouldNotify: false, checkIn: null, changed: false };
    }

    this.activeCheckIn = {
      blockId: this.armed.blockId,
      planId: this.armed.planId,
      taskId: this.armed.taskId,
      stepId: this.armed.stepId,
      stepTitle: this.armed.stepTitle,
      startTime: this.armed.startTime,
      endTime: this.armed.endTime,
      plannedDurationSeconds: this.armed.plannedDurationSeconds,
      trackedSeconds,
      triggerReason,
      signature: this.armed.signature,
      promptedAt: nowDate.toISOString(),
    };

    return {
      shouldNotify: true,
      checkIn: this.getActiveCheckIn(),
      changed: true,
    };
  }
}

module.exports = new StepCheckInService();
module.exports.StepCheckInService = StepCheckInService;
