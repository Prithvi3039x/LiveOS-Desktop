class TaskSessionBuilder {
  constructor() {
    this.INTERRUPTION_MAX_DURATION = 5 * 60; // 5 minutes
    this.MAX_SESSION_GAP_SECONDS = 30 * 60; // 30 minutes
    this.CONTINUE_THRESHOLD = 55;
    this.PRODUCTIVE_CATEGORIES = new Set(["development", "education", "research", "productivity"]);
    this.CONTEXT_BRIDGE_PATTERN =
      /\b(chatgpt|gemini|youtube|vs\s*code|visual studio code|cursor)\b/i;
  }

  buildSessions(activities = []) {
    if (!activities.length) return [];

    // Ensure chronological order for grouping
    const sorted = [...activities].sort(
      (a, b) => new Date(a.startTime || 0) - new Date(b.startTime || 0)
    );

    const sessions = [];
    let current = this.createSession(sorted[0]);
    let pendingInterruption = null;

    for (let i = 1; i < sorted.length; i++) {
      const activity = sorted[i];

      if (pendingInterruption) {
        const resumesPrevious = this.belongsToSession(current, activity);

        if (resumesPrevious) {
          current.interruptions.push(pendingInterruption);
          current.activities.push(activity);
          this.updateSessionFingerprint(current, activity);
          pendingInterruption = null;
          continue;
        }

        sessions.push(this.finalizeSession(current));
        current = this.createSession(pendingInterruption);
        pendingInterruption = null;

        const continuesNew = this.belongsToSession(current, activity);
        if (continuesNew) {
          current.activities.push(activity);
          this.updateSessionFingerprint(current, activity);
        } else if (this.isTemporaryInterruption(activity)) {
          pendingInterruption = activity;
        } else {
          sessions.push(this.finalizeSession(current));
          current = this.createSession(activity);
        }

        continue;
      }

      if (this.belongsToSession(current, activity)) {
        current.activities.push(activity);
        this.updateSessionFingerprint(current, activity);
        continue;
      }

      if (this.isTemporaryInterruption(activity)) {
        pendingInterruption = activity;
        continue;
      }

      sessions.push(this.finalizeSession(current));
      current = this.createSession(activity);
    }

    if (pendingInterruption) {
      sessions.push(this.finalizeSession(current));
      current = this.createSession(pendingInterruption);
    }

    sessions.push(this.finalizeSession(current));
    return sessions;
  }

  createSession(activity) {
    const category = String(activity.category || "other").toLowerCase();
    return {
      activities: [activity],
      interruptions: [],
      dominantCategory: category,
      apps: new Set([activity.app]),
      keywords: this.extractKeywords(activity.title),
      startTime: activity.startTime,
      endTime: activity.endTime,
      lastActivity: activity,
    };
  }

  finalizeSession(session) {
    const totalDuration = session.activities.reduce((sum, a) => sum + Number(a.duration || 0), 0);
    const interruptionDuration = session.interruptions.reduce(
      (sum, a) => sum + Number(a.duration || 0),
      0
    );

    return {
      activities: session.activities,
      interruptions: session.interruptions,
      dominantCategory: session.dominantCategory,
      apps: [...session.apps],
      keywords: [...session.keywords],
      startTime: session.startTime,
      endTime: session.endTime,
      totalDuration,
      interruptionDuration,
      sessionIds: session.activities.map((a) => a.id).filter(Boolean),
    };
  }

  updateSessionFingerprint(session, activity) {
    session.apps.add(activity.app);
    this.extractKeywords(activity.title).forEach((word) => session.keywords.add(word));
    session.endTime = activity.endTime || session.endTime;
    session.lastActivity = activity;
  }

  belongsToSession(session, activity) {
    const gapSeconds = this.getGapSeconds(session.lastActivity, activity);
    if (gapSeconds !== null && gapSeconds > this.MAX_SESSION_GAP_SECONDS) {
      return false;
    }

    let score = 0;
    const category = String(activity.category || "other").toLowerCase();
    const isSmallGap = gapSeconds === null || gapSeconds <= 120;

    if (category === session.dominantCategory) score += 40;
    if (session.apps.has(activity.app)) score += 10;
    if (isSmallGap) score += 15;

    score += this.keywordSimilarity(session.keywords, activity.title) * 35;

    // Cross-app bonus applies only to adjacent productive work (never across gaps or entertainment)
    if (
      isSmallGap &&
      this.PRODUCTIVE_CATEGORIES.has(category) &&
      this.PRODUCTIVE_CATEGORIES.has(session.dominantCategory)
    ) {
      const appText = String(activity.app || "");
      const sessionHasBridgeApp = [...session.apps].some((app) =>
        this.CONTEXT_BRIDGE_PATTERN.test(String(app || ""))
      );
      if (this.CONTEXT_BRIDGE_PATTERN.test(appText) && sessionHasBridgeApp) {
        score += 10;
      }
    }

    return score >= this.CONTINUE_THRESHOLD;
  }

  isTemporaryInterruption(activity) {
    return Number(activity.duration || 0) <= this.INTERRUPTION_MAX_DURATION;
  }

  getGapSeconds(previous, current) {
    if (!previous?.endTime || !current?.startTime) return null;
    const prevEnd = new Date(previous.endTime).getTime();
    const currStart = new Date(current.startTime).getTime();
    if (!Number.isFinite(prevEnd) || !Number.isFinite(currStart)) return null;
    return (currStart - prevEnd) / 1000;
  }

  isSmallTimeGap(previous, current) {
    const gap = this.getGapSeconds(previous, current);
    return gap === null || gap <= 120;
  }

  keywordSimilarity(sessionKeywords, title) {
    const titleWords = this.extractKeywords(title);
    let overlap = 0;
    titleWords.forEach((word) => {
      if (sessionKeywords.has(word)) overlap++;
    });
    return titleWords.size ? overlap / titleWords.size : 0;
  }

  extractKeywords(text = "") {
    const stopWords = new Set([
      "the",
      "is",
      "a",
      "an",
      "of",
      "to",
      "for",
      "and",
      "in",
      "on",
      "what",
      "how",
      "with",
      "by",
      "from",
    ]);

    return new Set(
      String(text || "")
        .toLowerCase()
        .replace(/[^\w\s]/g, " ")
        .split(/\s+/)
        .filter((word) => word.length > 2 && !stopWords.has(word))
    );
  }
}

module.exports = new TaskSessionBuilder();
