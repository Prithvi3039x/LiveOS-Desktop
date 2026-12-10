function getLocalDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function filterConstraintsForDate(constraints = [], dateKey = getLocalDateKey()) {
  return (constraints || []).filter((c) => {
    const eventDate = c?.eventDate ?? c?.event_date ?? null;
    return !eventDate || eventDate === dateKey;
  });
}

function formatMinutesToHHMM(totalMinutes) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, "0");
  const mm = String(clamped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

function parseTimeToMinutes(hhmm) {
  const match = String(hhmm || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

function buildLocalGoalBreakdown(task = {}) {
  const title = String(task.title || "Goal").trim();
  const context = String(task.context || "Personal");
  const sessionMins = Math.max(20, Math.min(120, Number(task.preferredWorkSession || 60)));

  const templates = {
    Research: [
      `Review key papers & baseline notes for ${title}`,
      `Outline methodology & open questions for ${title}`,
      `Run primary experiment or analysis pass`,
      `Synthesize findings & verify against goal`,
    ],
    College: [
      `Review syllabus & lecture notes for ${title}`,
      `Solve core practice exercises or problem sets`,
      `Verify edge cases & review mistakes`,
      `Prepare final submission checklist for ${title}`,
    ],
    Job: [
      `Clarify scope & acceptance criteria for ${title}`,
      `Implement core deliverable for ${title}`,
      `Test, review & verify edge cases`,
      `Document updates & prepare handoff`,
    ],
    Health: [
      `Prepare routine environment & warm-up for ${title}`,
      `Complete focused session for ${title}`,
      `Log recovery & progress check`,
    ],
    Personal: [
      `Define concrete milestone & setup for ${title}`,
      `Build first working iteration of ${title}`,
      `Test, refine & complete verification pass`,
      `Wrap up & review final outcome`,
    ],
  };

  const steps = templates[context] || templates.Personal;
  return steps.map((stepTitle) => ({
    title: stepTitle.slice(0, 120),
    estimated_minutes: sessionMins,
  }));
}

function buildLocalDayPlan({
  tasks = [],
  constraints = [],
  energyPreferences = [],
  currentHour = 9,
} = {}) {
  if (!tasks.length) {
    return {
      blocks: [],
      summary: "No active goals found yet — create a goal in Goals to generate a day plan.",
    };
  }

  const priorityRank = { High: 0, Medium: 1, Low: 2 };
  const sortedTasks = [...tasks].sort((a, b) => {
    const pa = priorityRank[a.priority] ?? 1;
    const pb = priorityRank[b.priority] ?? 1;
    if (pa !== pb) return pa - pb;
    if (a.deadline && b.deadline) return a.deadline.localeCompare(b.deadline);
    if (a.deadline) return -1;
    if (b.deadline) return 1;
    return 0;
  });

  const energyByWindow = {};
  for (const pref of energyPreferences || []) {
    energyByWindow[pref.timeOfDay] = pref.energyLevel;
  }

  const blocked = [];
  for (const c of filterConstraintsForDate(constraints)) {
    const start = parseTimeToMinutes(c.startTime);
    const end = parseTimeToMinutes(c.endTime);
    if (start !== null && end !== null && end > start) {
      blocked.push({ start, end });
    }
  }

  const startMinute = Math.max(8 * 60, Math.min(20 * 60, Number(currentHour || 9) * 60));
  const endOfDay = 22 * 60;
  let cursor = startMinute;
  const blocks = [];

  for (const task of sortedTasks.slice(0, 6)) {
    const duration = Math.max(30, Math.min(120, Number(task.preferredWorkSession || 60)));

    while (cursor + duration <= endOfDay) {
      const collision = blocked.find((b) => cursor < b.end && cursor + duration > b.start);
      if (!collision) break;
      cursor = collision.end + 10;
    }

    if (cursor + duration > endOfDay) break;

    const hour = Math.floor(cursor / 60);
    const windowName = hour < 12 ? "Morning" : hour < 18 ? "Afternoon" : "Night";
    const energyLabel = energyByWindow[windowName] || "Balanced";

    blocks.push({
      start_time: formatMinutesToHHMM(cursor),
      end_time: formatMinutesToHHMM(cursor + duration),
      task_id: task.id,
      title: task.title,
      energy_match: `${windowName} · ${energyLabel}`,
      reason: `Offline local scheduler (${task.priority || "Medium"} priority${task.deadline ? `, due ${task.deadline}` : ""})`,
    });

    cursor += duration + 15;
  }

  return {
    blocks,
    summary:
      blocks.length > 0
        ? `Offline local schedule with ${blocks.length} focus block${blocks.length === 1 ? "" : "s"} respecting your fixed constraints.`
        : "Available hours today are fully covered by fixed constraints.",
  };
}

function buildLocalWeeklyReview({
  tasks = [],
  trackedSecondsByTask = {},
  energyPreferences = [],
  weeklyAnalytics = {},
} = {}) {
  const buckets = { Morning: 0, Afternoon: 0, Night: 0 };
  for (const h of weeklyAnalytics.hourlyBreakdown || []) {
    const mins = Math.round((h.productiveSeconds || 0) / 60);
    if (h.hour >= 5 && h.hour < 12) buckets.Morning += mins;
    else if (h.hour >= 12 && h.hour < 18) buckets.Afternoon += mins;
    else buckets.Night += mins;
  }

  const bestWindow = Object.entries(buckets).sort((a, b) => b[1] - a[1])[0];
  const highPref = (energyPreferences || []).find((p) =>
    String(p.energyLevel || "")
      .toLowerCase()
      .includes("high")
  );
  const totals = weeklyAnalytics.totals || {};
  const prodMins = Math.round((totals.productiveSeconds || 0) / 60);
  const distMins = Math.round((totals.distractionSeconds || 0) / 60);

  const topWins = [];
  for (const t of tasks) {
    const secs = trackedSecondsByTask[t.id] || 0;
    if (secs >= 60) {
      topWins.push(`${t.title}: ${Math.round(secs / 60)}m tracked directly.`);
    }
  }
  if (topWins.length === 0 && prodMins > 0) {
    topWins.push(`Logged ${prodMins} productive minutes locally this week.`);
  }
  if ((totals.longestFocusStreakSeconds || 0) >= 600) {
    topWins.push(
      `Maintained a ${Math.round(totals.longestFocusStreakSeconds / 60)}m unbroken focus streak.`
    );
  }

  const distractionPatterns = [];
  if (distMins > 0) {
    distractionPatterns.push(
      `${distMins}m spent in distraction categories across ${totals.interruptionCount || 0} brief interruptions.`
    );
  }
  if ((totals.contextSwitches || 0) > 20) {
    distractionPatterns.push(
      `${totals.contextSwitches} context switches detected — grouping sessions can reduce switching cost.`
    );
  }

  const adjustments = [];
  if (bestWindow && bestWindow[1] > 0) {
    adjustments.push(
      `Protect your ${bestWindow[0]} hours (${bestWindow[1]}m productive) with Focus Guard for your highest-priority goal.`
    );
  } else {
    adjustments.push("Pin a goal in Focus Guard for your next 30-minute deep work block.");
  }
  if (tasks.length > 0) {
    adjustments.push(
      "Review pending task-match proposals so tracked hours count toward active goals."
    );
  }

  const energyCheck =
    bestWindow && bestWindow[1] > 0
      ? `Offline stats: Most productive in ${bestWindow[0]} (${bestWindow[1]}m)${highPref ? ` vs declared High-focus window (${highPref.timeOfDay})` : ""}.`
      : "Not enough tracked hours yet to compare declared energy windows against actual output.";

  return {
    headline: `Offline Weekly Summary: ${prodMins}m productive across ${tasks.length} goal${tasks.length === 1 ? "" : "s"}`,
    energy_reality_check: energyCheck,
    top_wins: topWins.slice(0, 3),
    distraction_patterns: distractionPatterns.slice(0, 3),
    next_week_adjustments: adjustments.slice(0, 3),
  };
}

function parseEstimatedMinutesFromTitle(title = "", fallbackMinutes = 45) {
  const match = String(title || "").match(/\(~?(\d{1,3})\s*m(?:in)?\)/i);
  if (match) {
    return Math.max(15, Math.min(240, Number(match[1])));
  }
  return Math.max(15, Math.min(240, Math.round(Number(fallbackMinutes || 45))));
}

function mergeIntervals(intervals = []) {
  const valid = intervals
    .filter((iv) => iv && Number.isFinite(iv.start) && Number.isFinite(iv.end) && iv.end > iv.start)
    .sort((a, b) => a.start - b.start);

  const merged = [];
  for (const iv of valid) {
    const last = merged[merged.length - 1];
    if (!last || iv.start > last.end) {
      merged.push({ start: iv.start, end: iv.end });
    } else {
      last.end = Math.max(last.end, iv.end);
    }
  }
  return merged;
}

function computeGoalFeasibility({
  goalDraft = {},
  steps = [],
  constraints = [],
  energyPreferences = [],
  recentAnalytics = null,
  analyticsDays = 7,
  currentHour = new Date().getHours(),
} = {}) {
  const dayStartMin = 8 * 60;
  const dayEndMin = 22 * 60;
  const totalDayWindowMins = dayEndMin - dayStartMin; // 840m (14h)

  const constraintIntervals = [];
  for (const c of filterConstraintsForDate(constraints)) {
    const s = parseTimeToMinutes(c.startTime);
    const e = parseTimeToMinutes(c.endTime);
    if (s !== null && e !== null && e > s) {
      const clampedStart = Math.max(dayStartMin, s);
      const clampedEnd = Math.min(dayEndMin, e);
      if (clampedEnd > clampedStart) {
        constraintIntervals.push({ start: clampedStart, end: clampedEnd });
      }
    }
  }

  const mergedConstraints = mergeIntervals(constraintIntervals);
  const constrainedMinutesPerDay = mergedConstraints.reduce(
    (sum, iv) => sum + (iv.end - iv.start),
    0
  );
  const freeWakingMinutesPerDay = Math.max(0, totalDayWindowMins - constrainedMinutesPerDay);

  const highFocusWindows = (energyPreferences || [])
    .filter((p) => /high|peak|deep/i.test(String(p.energyLevel || "")))
    .map((p) => p.timeOfDay);
  const energyMultiplier = highFocusWindows.length > 0 ? 0.65 : 0.55;

  const dailyAvailableHours = Number(
    Math.min(8, (freeWakingMinutesPerDay / 60) * energyMultiplier).toFixed(1)
  );

  // Remaining focus hours left today based on currentHour
  const nowMin = Math.max(dayStartMin, Math.min(dayEndMin, Number(currentHour || 9) * 60));
  let blockedRemainingToday = 0;
  for (const iv of mergedConstraints) {
    const s = Math.max(nowMin, iv.start);
    const e = Math.min(dayEndMin, iv.end);
    if (e > s) blockedRemainingToday += e - s;
  }
  const freeRemainingTodayMins = Math.max(0, dayEndMin - nowMin - blockedRemainingToday);
  const todayRemainingFocusHours = Number(
    Math.min(dailyAvailableHours, (freeRemainingTodayMins / 60) * 0.7).toFixed(1)
  );

  const stepTotalMinutes = Array.isArray(steps)
    ? steps.reduce(
        (sum, s) =>
          sum +
          Number(
            s.estimated_minutes ??
              s.estimatedMinutes ??
              parseEstimatedMinutesFromTitle(s.title, goalDraft.preferredWorkSession || 45)
          ),
        0
      )
    : 0;

  const explicitHours = Number(goalDraft.estimatedHours || 0);
  const requiredHours = Number(
    (explicitHours > 0
      ? explicitHours
      : stepTotalMinutes > 0
        ? stepTotalMinutes / 60
        : (Math.max(30, Number(goalDraft.preferredWorkSession || 60)) * 3) / 60
    ).toFixed(1)
  );

  let daysAvailable = 1;
  let hasExplicitDeadline = false;
  if (goalDraft.deadline && /^\d{4}-\d{2}-\d{2}$/.test(String(goalDraft.deadline).trim())) {
    hasExplicitDeadline = true;
    const [yy, mm, dd] = String(goalDraft.deadline).trim().split("-").map(Number);
    const deadlineEnd = new Date(yy, mm - 1, dd, 23, 59, 59);
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const diffDays = Math.floor((deadlineEnd.getTime() - todayStart.getTime()) / 86400000) + 1;
    daysAvailable = Math.max(1, diffDays);
  } else if (requiredHours > Math.max(2, dailyAvailableHours)) {
    daysAvailable = Math.max(1, Math.ceil(requiredHours / Math.max(1.5, dailyAvailableHours)));
  }

  const availableHours = Number(
    (
      (todayRemainingFocusHours > 0.5 ? todayRemainingFocusHours : dailyAvailableHours) +
      Math.max(0, daysAvailable - 1) * dailyAvailableHours
    ).toFixed(1)
  );

  const trackedProdSec = Number(recentAnalytics?.totals?.productiveSeconds || 0);
  const safeDays = Math.max(1, Number(analyticsDays || 7));
  const recentDailyProductiveHours =
    trackedProdSec > 0 ? Number((trackedProdSec / 3600 / safeDays).toFixed(1)) : null;

  let status = "comfortable";
  if (requiredHours > availableHours || availableHours <= 0.2) {
    status = "over_scoped";
  } else if (requiredHours > availableHours * 0.78) {
    status = "tight";
  }

  let recommendation;
  if (status === "over_scoped") {
    recommendation = hasExplicitDeadline
      ? `Needs ~${requiredHours}h across ${daysAvailable} day${daysAvailable === 1 ? "" : "s"}, while constraints leave ~${availableHours}h of realistic focus capacity. Extend the deadline, trim non-essential steps, or shorten session blocks.`
      : `Needs ~${requiredHours}h vs ~${dailyAvailableHours}h/day of realistic focus capacity. Plan this across ~${Math.max(2, Math.ceil(requiredHours / Math.max(1, dailyAvailableHours)))} days.`;
  } else if (status === "tight") {
    recommendation = `Tight fit (~${requiredHours}h needed vs ~${availableHours}h available). Protect your ${highFocusWindows[0] || "Morning"} focus window with Focus Guard to stay on pace.`;
  } else {
    recommendation = `Well-scoped (~${requiredHours}h needed vs ~${availableHours}h available${highFocusWindows.length ? `, peaking in ${highFocusWindows.join(" & ")}` : ""}). Ready to lock into time blocks.`;
  }

  return {
    status,
    requiredHours,
    availableHours,
    daysAvailable,
    hasExplicitDeadline,
    dailyAvailableHours,
    todayRemainingFocusHours,
    constrainedMinutesPerDay,
    highFocusWindows,
    recentDailyProductiveHours,
    recommendation,
  };
}

function buildLocalGoalClarification(goalDraft = {}) {
  const context = String(goalDraft.context || "Personal");
  const questionSets = {
    Research: [
      {
        id: "starting_point",
        question: "Where are you starting from right now?",
        options: [
          "Blank slate / literature search",
          "Have key papers & notes",
          "Experiment / draft underway",
        ],
        placeholder: "Describe current baseline...",
      },
      {
        id: "deliverable",
        question: "What concrete artifact defines 'done' for this cycle?",
        options: [
          "Annotated summary notes",
          "Working prototype / experiment",
          "Complete paper / section draft",
        ],
        placeholder: "e.g. Methods section + benchmark chart",
      },
      {
        id: "risk",
        question: "What is most likely to slow you down?",
        options: ["Scope creep in reading", "Environment / data setup", "Writing & synthesis"],
        placeholder: "Main bottleneck...",
      },
    ],
    College: [
      {
        id: "starting_point",
        question: "How much of the course material have you covered?",
        options: [
          "Starting fresh",
          "Reviewed lectures, need practice",
          "Finishing final assignment",
        ],
        placeholder: "Current progress...",
      },
      {
        id: "deliverable",
        question: "What needs to be submitted or mastered?",
        options: [
          "Problem set / lab code",
          "Exam revision & mock problems",
          "Project report / slides",
        ],
        placeholder: "Submission format...",
      },
      {
        id: "risk",
        question: "Which part feels hardest right now?",
        options: [
          "Core concepts / theory",
          "Implementation / edge cases",
          "Time pressure before deadline",
        ],
        placeholder: "Toughest part...",
      },
    ],
    Job: [
      {
        id: "starting_point",
        question: "How clear are the requirements & dependencies?",
        options: [
          "Clear spec, ready to build",
          "Need quick scope alignment",
          "Refactoring / debugging existing code",
        ],
        placeholder: "Current state...",
      },
      {
        id: "deliverable",
        question: "What is the target handoff outcome?",
        options: [
          "Tested PR / feature build",
          "Design doc / architecture plan",
          "Presentation / stakeholder update",
        ],
        placeholder: "Target deliverable...",
      },
      {
        id: "risk",
        question: "What interruption or blocker should we guard against?",
        options: [
          "Slack / meeting context switches",
          "Unclear edge cases",
          "Testing & verification time",
        ],
        placeholder: "Primary risk...",
      },
    ],
    Health: [
      {
        id: "starting_point",
        question: "What pace fits your current energy level?",
        options: ["Light & consistent", "Moderate structured session", "High-intensity push"],
        placeholder: "Preferred intensity...",
      },
      {
        id: "deliverable",
        question: "How will you measure today's session?",
        options: ["Time completed", "Specific workout / routine checklist", "Recovery & mobility"],
        placeholder: "Session target...",
      },
    ],
    Personal: [
      {
        id: "starting_point",
        question: "Where are you starting on this goal?",
        options: [
          "Just an idea / scratch",
          "Setup done, building v1",
          "Polishing & finishing touches",
        ],
        placeholder: "Starting point...",
      },
      {
        id: "deliverable",
        question: "What smallest concrete milestone makes today a win?",
        options: [
          "Working MVP slice",
          "Clear written outline / spec",
          "Finished end-to-end deliverable",
        ],
        placeholder: "Concrete milestone...",
      },
      {
        id: "risk",
        question: "What usually derails focus on this?",
        options: [
          "Over-engineering early steps",
          "Browser / media distractions",
          "Not knowing the first 5-min step",
        ],
        placeholder: "Biggest distraction or blocker...",
      },
    ],
  };

  return {
    questions: questionSets[context] || questionSets.Personal,
    suggestedSteps: buildLocalGoalBreakdown(goalDraft),
  };
}

function buildBlockedRanges(constraints = [], extraLockedBlocks = []) {
  const ranges = [];
  for (const c of filterConstraintsForDate(constraints)) {
    const start = parseTimeToMinutes(c.startTime);
    const end = parseTimeToMinutes(c.endTime);
    if (start !== null && end !== null && end > start) {
      ranges.push({ start, end });
    }
  }
  for (const b of extraLockedBlocks || []) {
    const start = parseTimeToMinutes(b.startTime ?? b.start_time);
    const end = parseTimeToMinutes(b.endTime ?? b.end_time);
    if (start !== null && end !== null && end > start) {
      ranges.push({ start, end });
    }
  }
  return mergeIntervals(ranges);
}

function roundUpToFiveMinutes(mins) {
  return Math.ceil(mins / 5) * 5;
}

function buildLocalGuidedPlan({
  task = {},
  steps = [],
  answers = {},
  constraints = [],
  energyPreferences = [],
  currentHour = 9,
} = {}) {
  const energyByWindow = {};
  for (const pref of energyPreferences || []) {
    energyByWindow[pref.timeOfDay] = pref.energyLevel;
  }

  const defaultSession = Math.max(25, Math.min(120, Number(task.preferredWorkSession || 50)));
  const activeSteps = Array.isArray(steps) ? steps.filter((s) => !s.completed) : [];

  const itemsToSchedule =
    activeSteps.length > 0
      ? activeSteps.map((s) => ({
          stepId: s.id ?? s.step_id ?? null,
          title: String(s.title || task.title || "Focus step")
            .replace(/\s*\(~?\d+\s*m(?:in)?\)\s*$/i, "")
            .trim(),
          duration: Math.max(
            20,
            Math.min(
              150,
              Number(
                s.estimated_minutes ??
                  s.estimatedMinutes ??
                  parseEstimatedMinutesFromTitle(s.title, defaultSession)
              )
            )
          ),
        }))
      : [
          {
            stepId: null,
            title: String(task.title || "Deep work session").trim(),
            duration: defaultSession,
          },
        ];

  const blocked = buildBlockedRanges(constraints);
  const rawStart = roundUpToFiveMinutes(Number(currentHour || 9) * 60);
  const startCursor = rawStart >= 21 * 60 ? 8 * 60 + 30 : Math.max(8 * 60, rawStart);
  const endOfDay = 22 * 60 + 30;
  let cursor = startCursor;

  const answerHint = Object.values(answers || {})
    .map((v) => String(v || "").trim())
    .filter(Boolean)[0];

  const blocks = [];
  for (const item of itemsToSchedule.slice(0, 8)) {
    const duration = item.duration;

    while (cursor + duration <= endOfDay) {
      const collision = blocked.find((b) => cursor < b.end && cursor + duration > b.start);
      if (!collision) break;
      cursor = roundUpToFiveMinutes(collision.end + 10);
    }

    if (cursor + duration > endOfDay) break;

    const hour = Math.floor(cursor / 60);
    const windowName = hour < 12 ? "Morning" : hour < 18 ? "Afternoon" : "Night";
    const energyLabel = energyByWindow[windowName] || "Balanced";

    blocks.push({
      task_id: task.id ?? null,
      step_id: item.stepId,
      title: item.title,
      start_time: formatMinutesToHHMM(cursor),
      end_time: formatMinutesToHHMM(cursor + duration),
      energy_match: `${windowName} · ${energyLabel}`,
      reason: answerHint
        ? `Aligned around constraints (${answerHint.slice(0, 80)})`
        : `Scheduled into free ${windowName.toLowerCase()} slot with 15m recovery buffer`,
    });

    cursor = roundUpToFiveMinutes(cursor + duration + 15);
  }

  return {
    blocks,
    summary:
      blocks.length > 0
        ? `Guided plan with ${blocks.length} step block${blocks.length === 1 ? "" : "s"} tailored around your constraints and energy windows.`
        : "Today's remaining hours are covered by constraints — adjust block lengths or start tomorrow morning.",
  };
}

function buildLocalReplan({
  pendingBlocks = [],
  lockedBlocks = [],
  constraints = [],
  energyPreferences = [],
  currentHour = 9,
} = {}) {
  if (!pendingBlocks.length) {
    return {
      blocks: [],
      summary: "All planned blocks are already completed or resolved.",
    };
  }

  const energyByWindow = {};
  for (const pref of energyPreferences || []) {
    energyByWindow[pref.timeOfDay] = pref.energyLevel;
  }

  const blocked = buildBlockedRanges(constraints, lockedBlocks);
  const nowMinutes = roundUpToFiveMinutes(
    new Date().getHours() === Number(currentHour)
      ? new Date().getHours() * 60 + new Date().getMinutes()
      : Number(currentHour || 9) * 60
  );
  let cursor = nowMinutes >= 21 * 60 + 30 ? 8 * 60 + 30 : Math.max(8 * 60, nowMinutes);
  const endOfDay = 23 * 60;

  const rescheduled = [];
  for (const b of pendingBlocks) {
    const origStart = parseTimeToMinutes(b.startTime ?? b.start_time);
    const origEnd = parseTimeToMinutes(b.endTime ?? b.end_time);
    const duration =
      origStart !== null && origEnd !== null && origEnd > origStart
        ? Math.max(20, Math.min(180, origEnd - origStart))
        : 45;

    while (cursor + duration <= endOfDay) {
      const collision = blocked.find((iv) => cursor < iv.end && cursor + duration > iv.start);
      if (!collision) break;
      cursor = roundUpToFiveMinutes(collision.end + 10);
    }

    if (cursor + duration > endOfDay) break;

    const hour = Math.floor(cursor / 60);
    const windowName = hour < 12 ? "Morning" : hour < 18 ? "Afternoon" : "Night";
    const energyLabel = energyByWindow[windowName] || "Balanced";

    rescheduled.push({
      task_id: b.taskId ?? b.task_id ?? null,
      step_id: b.stepId ?? b.step_id ?? null,
      title: b.title,
      start_time: formatMinutesToHHMM(cursor),
      end_time: formatMinutesToHHMM(cursor + duration),
      energy_match: `${windowName} · ${energyLabel}`,
      reason: `Replanned from ${formatMinutesToHHMM(nowMinutes)} around fixed commitments`,
    });

    cursor = roundUpToFiveMinutes(cursor + duration + 10);
  }

  return {
    blocks: rescheduled,
    summary:
      rescheduled.length > 0
        ? `Replanned ${rescheduled.length} remaining block${rescheduled.length === 1 ? "" : "s"} from the current hour.`
        : "No open window left before 23:00 — remaining blocks are ready for tomorrow morning.",
  };
}

function buildLocalStepGuidance({ task = {}, step = {}, blocker = "" } = {}) {
  const stepTitle = String(step.title || task.title || "current step")
    .replace(/\s*\(~?\d+\s*m(?:in)?\)\s*$/i, "")
    .trim();
  const lowerBlocker = String(blocker || "").toLowerCase();

  if (/bug|error|fail|crash|broken|stuck on code/i.test(lowerBlocker)) {
    return {
      starter_5min: `Reproduce the exact failure for "${stepTitle}" and write down the single error line or unexpected output.`,
      micro_steps: [
        "Isolate the smallest input or file where the issue happens.",
        "Log or inspect the state right before the failing call instead of changing multiple files.",
        "Verify the fix against one minimal test case before moving on.",
      ],
      encouragement: "Shrink the problem to one reproducible line — momentum comes right back.",
    };
  }

  if (/overwhelm|big|start|blank|procrastinat|distract|tired/i.test(lowerBlocker)) {
    return {
      starter_5min: `Open the workspace for "${stepTitle}" and write a 3-bullet ugly rough outline — zero polish allowed for 5 minutes.`,
      micro_steps: [
        `Write one sentence defining what 'good enough' looks like for "${stepTitle}".`,
        "Complete just the first tiny sub-piece without switching browser tabs.",
        "Pin Focus Guard for 25 minutes and review what you have when the timer ends.",
      ],
      encouragement:
        "You don't need to finish the whole goal right now — just win the next 5 minutes.",
    };
  }

  return {
    starter_5min: `Open only the single file, doc, or tool needed for "${stepTitle}" and draft the very first concrete piece in 5 minutes.`,
    micro_steps: [
      `List the 2–3 exact inputs or sections required to complete "${stepTitle}".`,
      "Execute the core happy-path pass first, deferring edge-case polish.",
      "Do a quick 2-minute sanity check and mark the block complete to unlock the next step.",
    ],
    encouragement: "Clear scope, one tab, steady pace — you've got this.",
  };
}

function extendBlockWithGapPreservation({
  blocks = [],
  targetBlockId,
  extendMinutes = 10,
  constraints = [],
  nowMinutes = null,
} = {}) {
  const safeExtend = Math.max(1, Math.min(240, Math.round(Number(extendMinutes || 0))));
  if (!Array.isArray(blocks) || blocks.length === 0) {
    return { updatedBlocks: [], extendedBlock: null, shiftedCount: 0 };
  }

  const targetIdx = blocks.findIndex((b) => Number(b.id) === Number(targetBlockId));
  if (targetIdx === -1) {
    return { updatedBlocks: [], extendedBlock: null, shiftedCount: 0 };
  }

  const targetBlock = blocks[targetIdx];
  const origTargetStart =
    parseTimeToMinutes(targetBlock.startTime ?? targetBlock.start_time) ?? 9 * 60;
  const origTargetEnd =
    parseTimeToMinutes(targetBlock.endTime ?? targetBlock.end_time) ?? origTargetStart + 30;
  const clockBaseline =
    typeof nowMinutes === "number" && Number.isFinite(nowMinutes) ? Math.round(nowMinutes) : null;
  const endBaseline =
    clockBaseline !== null ? Math.max(origTargetEnd, clockBaseline) : origTargetEnd;
  const nextTargetEnd = Math.min(23 * 60 + 59, endBaseline + safeExtend);

  const blocked = buildBlockedRanges(constraints);
  const endOfDay = 23 * 60 + 59;

  const updatedTarget = {
    id: targetBlock.id,
    startTime: formatMinutesToHHMM(origTargetStart),
    endTime: formatMinutesToHHMM(nextTargetEnd),
  };

  const updatedBlocks = [updatedTarget];
  let cursor = nextTargetEnd;
  let prevOrigEnd = origTargetEnd;
  let shiftedCount = 0;

  for (let i = targetIdx + 1; i < blocks.length; i += 1) {
    const b = blocks[i];
    if (b.status === "completed" || b.status === "skipped") {
      continue;
    }

    const origStart = parseTimeToMinutes(b.startTime ?? b.start_time) ?? prevOrigEnd;
    const origEnd = parseTimeToMinutes(b.endTime ?? b.end_time) ?? origStart + 30;
    const duration = Math.max(5, origEnd - origStart);
    const gapFromPrev = Math.max(0, origStart - prevOrigEnd);

    let nextStart = Math.min(endOfDay - duration, cursor + gapFromPrev);
    if (nextStart < cursor) nextStart = cursor;

    while (nextStart + duration <= endOfDay) {
      const collision = blocked.find((r) => nextStart < r.end && nextStart + duration > r.start);
      if (!collision) break;
      if (collision.end + duration > endOfDay) break;
      nextStart = collision.end;
    }

    const nextEnd = Math.min(endOfDay, nextStart + duration);
    updatedBlocks.push({
      id: b.id,
      startTime: formatMinutesToHHMM(nextStart),
      endTime: formatMinutesToHHMM(nextEnd),
    });

    cursor = nextEnd;
    prevOrigEnd = origEnd;
    shiftedCount += 1;
  }

  return {
    updatedBlocks,
    extendedBlock: updatedTarget,
    shiftedCount,
  };
}

module.exports = {
  getLocalDateKey,
  filterConstraintsForDate,
  formatMinutesToHHMM,
  parseTimeToMinutes,
  parseEstimatedMinutesFromTitle,
  buildLocalGoalBreakdown,
  buildLocalDayPlan,
  buildLocalWeeklyReview,
  computeGoalFeasibility,
  buildLocalGoalClarification,
  buildLocalGuidedPlan,
  buildLocalReplan,
  buildLocalStepGuidance,
  extendBlockWithGapPreservation,
};
