class TaskSessionBuilder {
  constructor() {
    this.INTERRUPTION_MAX_DURATION = 5 * 60; // 5 minutes
    this.CONTINUE_THRESHOLD = 55;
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
    let score = 0;
    const category = String(activity.category || "other").toLowerCase();

    if (category === session.dominantCategory) score += 40;
    if (session.apps.has(activity.app)) score += 10;
    if (this.isSmallTimeGap(session.lastActivity, activity)) score += 15;

    score += this.keywordSimilarity(session.keywords, activity.title) * 35;

    const studyApps = ["chatgpt", "gemini", "youtube", "chrome", "brave", "edge", "code"];
    const appLower = String(activity.app || "").toLowerCase();
    const sessionHasStudyApp = [...session.apps].some((app) =>
      studyApps.some((s) =>
        String(app || "")
          .toLowerCase()
          .includes(s)
      )
    );

    if (studyApps.some((s) => appLower.includes(s)) && sessionHasStudyApp) {
      score += 15;
    }

    return score >= this.CONTINUE_THRESHOLD;
  }

  isTemporaryInterruption(activity) {
    return Number(activity.duration || 0) <= this.INTERRUPTION_MAX_DURATION;
  }

  isSmallTimeGap(previous, current) {
    if (!previous?.endTime || !current?.startTime) return true;
    const gap = (new Date(current.startTime) - new Date(previous.endTime)) / 1000;
    return gap <= 120;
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
