const { GoogleGenAI } = require("@google/genai");
const { z } = require("zod");
const keyStore = require("./keyStore");
const { redactActivity, cleanText } = require("./redactor");
const localPlanner = require("./localPlanner");

const ClassificationSchema = z.object({
  category: z.enum([
    "development",
    "education",
    "research",
    "entertainment",
    "productivity",
    "communication",
    "other",
  ]),
  confidence: z.number().min(0).max(1),
  rationale: z.string().max(200),
});

const CLASSIFICATION_JSON_SCHEMA = {
  type: "object",
  properties: {
    category: {
      type: "string",
      enum: [
        "development",
        "education",
        "research",
        "entertainment",
        "productivity",
        "communication",
        "other",
      ],
    },
    confidence: { type: "number", minimum: 0, maximum: 1 },
    rationale: { type: "string", maxLength: 200 },
  },
  required: ["category", "confidence", "rationale"],
};

const GOAL_BREAKDOWN_JSON_SCHEMA = {
  type: "object",
  properties: {
    steps: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "Concrete actionable step (<= 80 chars)" },
          estimated_minutes: { type: "integer", minimum: 10, maximum: 240 },
        },
        required: ["title", "estimated_minutes"],
      },
    },
  },
  required: ["steps"],
};

const GoalBreakdownSchema = z.object({
  steps: z.array(
    z.object({
      title: z.string().min(1).max(120),
      estimated_minutes: z.number().int().min(5).max(480),
    })
  ),
});

const DAY_PLAN_JSON_SCHEMA = {
  type: "object",
  properties: {
    blocks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          start_time: { type: "string", description: "24h HH:MM format" },
          end_time: { type: "string", description: "24h HH:MM format" },
          task_id: { type: ["integer", "null"] },
          title: { type: "string" },
          energy_match: { type: "string" },
          reason: { type: "string", maxLength: 180 },
        },
        required: ["start_time", "end_time", "title", "energy_match", "reason"],
      },
    },
    summary: { type: "string", maxLength: 240 },
  },
  required: ["blocks", "summary"],
};

const DayPlanSchema = z.object({
  blocks: z.array(
    z.object({
      start_time: z.string(),
      end_time: z.string(),
      task_id: z.number().nullable().optional(),
      title: z.string(),
      energy_match: z.string(),
      reason: z.string(),
    })
  ),
  summary: z.string(),
});

const SUMMARY_JSON_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string", maxLength: 160 },
  },
  required: ["summary"],
};

const SummarySchema = z.object({
  summary: z.string().min(1).max(200),
});

const WEEKLY_REVIEW_JSON_SCHEMA = {
  type: "object",
  properties: {
    headline: { type: "string", maxLength: 180 },
    energy_reality_check: { type: "string", maxLength: 240 },
    top_wins: {
      type: "array",
      items: { type: "string", maxLength: 140 },
    },
    distraction_patterns: {
      type: "array",
      items: { type: "string", maxLength: 140 },
    },
    next_week_adjustments: {
      type: "array",
      items: { type: "string", maxLength: 140 },
    },
  },
  required: [
    "headline",
    "energy_reality_check",
    "top_wins",
    "distraction_patterns",
    "next_week_adjustments",
  ],
};

const WeeklyReviewSchema = z.object({
  headline: z.string(),
  energy_reality_check: z.string(),
  top_wins: z.array(z.string()),
  distraction_patterns: z.array(z.string()),
  next_week_adjustments: z.array(z.string()),
});

const CLARIFY_GOAL_JSON_SCHEMA = {
  type: "object",
  properties: {
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          question: { type: "string", maxLength: 140 },
          options: {
            type: "array",
            items: { type: "string", maxLength: 70 },
          },
          placeholder: { type: "string", maxLength: 90 },
        },
        required: ["id", "question", "options"],
      },
    },
    steps: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string", maxLength: 100 },
          estimated_minutes: { type: "integer", minimum: 15, maximum: 180 },
        },
        required: ["title", "estimated_minutes"],
      },
    },
  },
  required: ["questions", "steps"],
};

const ClarifyGoalSchema = z.object({
  questions: z
    .array(
      z.object({
        id: z.string().min(1).max(50),
        question: z.string().min(3).max(180),
        options: z.array(z.string().min(1).max(90)).min(2).max(4),
        placeholder: z.string().max(120).optional(),
      })
    )
    .min(2)
    .max(3),
  steps: z
    .array(
      z.object({
        title: z.string().min(1).max(120),
        estimated_minutes: z.number().int().min(10).max(240),
      })
    )
    .min(2)
    .max(8),
});

const GUIDED_PLAN_JSON_SCHEMA = {
  type: "object",
  properties: {
    blocks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          start_time: { type: "string", description: "24h HH:MM format" },
          end_time: { type: "string", description: "24h HH:MM format" },
          task_id: { type: ["integer", "null"] },
          step_id: { type: ["integer", "null"] },
          title: { type: "string", maxLength: 120 },
          energy_match: { type: "string", maxLength: 80 },
          reason: { type: "string", maxLength: 180 },
        },
        required: ["start_time", "end_time", "title", "energy_match", "reason"],
      },
    },
    summary: { type: "string", maxLength: 240 },
  },
  required: ["blocks", "summary"],
};

const GuidedPlanSchema = z.object({
  blocks: z.array(
    z.object({
      start_time: z.string(),
      end_time: z.string(),
      task_id: z.number().nullable().optional(),
      step_id: z.number().nullable().optional(),
      title: z.string().min(1).max(160),
      energy_match: z.string(),
      reason: z.string(),
    })
  ),
  summary: z.string(),
});

const STEP_GUIDANCE_JSON_SCHEMA = {
  type: "object",
  properties: {
    starter_5min: { type: "string", maxLength: 180 },
    micro_steps: {
      type: "array",
      items: { type: "string", maxLength: 140 },
    },
    encouragement: { type: "string", maxLength: 140 },
  },
  required: ["starter_5min", "micro_steps", "encouragement"],
};

const StepGuidanceSchema = z.object({
  starter_5min: z.string().min(3).max(220),
  micro_steps: z.array(z.string().min(3).max(180)).min(2).max(4),
  encouragement: z.string().min(2).max(180),
});

let ledgerLogger = null;

function setLedgerLogger(fn) {
  ledgerLogger = typeof fn === "function" ? fn : null;
}

function recordLedger(entry) {
  if (!ledgerLogger) return;
  try {
    ledgerLogger(entry);
  } catch (err) {
    console.error("Failed to record privacy ledger entry:", err.message);
  }
}

function createClient() {
  const settings = keyStore.loadSettings();
  if (settings.aiMode === "local_only") {
    throw new Error("Strict Local Mode is enabled; cloud Gemini calls are disabled.");
  }

  const apiKey = keyStore.getApiKey();
  if (!apiKey) {
    throw new Error("Gemini API key is not configured.");
  }

  return new GoogleGenAI({ apiKey });
}

const MODEL_FALLBACKS = ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-4-hydrogen"];

function buildModelCandidates(primaryModel) {
  return [...new Set([primaryModel, ...MODEL_FALLBACKS].filter(Boolean))];
}

function isTransientOrCapacityError(err) {
  const msg = String(err?.message || "");
  const status = err?.status || err?.statusCode;
  return (
    status === 404 ||
    status === 429 ||
    status === 503 ||
    msg.includes("404") ||
    msg.includes("429") ||
    msg.includes("503") ||
    msg.includes("NOT_FOUND") ||
    msg.includes("service_unavailable") ||
    msg.includes("RESOURCE_EXHAUSTED")
  );
}

function parseJsonOutput(rawText) {
  const trimmed = String(rawText || "").trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  return JSON.parse(candidate);
}

async function runInteraction({
  model,
  systemInstruction,
  input,
  responseFormat,
  tools,
  toolChoice,
  reason,
  payloadForLedger,
  withheldFields,
}) {
  const client = createClient();
  const startedAt = Date.now();
  const candidates = buildModelCandidates(model);
  let status = "success";
  let usedModel = model;

  try {
    let lastError = null;
    for (let i = 0; i < candidates.length; i++) {
      usedModel = candidates[i];
      const params = {
        model: usedModel,
        store: false,
        system_instruction: systemInstruction,
        input,
      };

      if (responseFormat) {
        params.response_format = responseFormat;
      }

      if (tools && tools.length > 0) {
        params.tools = tools;
        params.generation_config = {
          tool_choice: toolChoice || "auto",
        };
      }

      try {
        // Disable internal Speakeasy Request.clone() retry (triggers TypeError: unusable in undici)
        const interaction = await client.interactions.create(params, {
          retries: { strategy: "none" },
        });
        return { interaction, usedModel };
      } catch (err) {
        lastError = err;
        if (!isTransientOrCapacityError(err) || i === candidates.length - 1) {
          throw err;
        }
        await new Promise((r) => setTimeout(r, 400));
      }
    }
    throw lastError;
  } catch (err) {
    status = `error: ${String(err?.message || "unknown").slice(0, 80)}`;
    throw err;
  } finally {
    recordLedger({
      timestamp: new Date().toISOString(),
      provider: "Google Gemini API",
      model: usedModel,
      reason,
      payloadSent: JSON.stringify(payloadForLedger),
      withheldFields: JSON.stringify(withheldFields || []),
      status,
      latencyMs: Date.now() - startedAt,
    });
  }
}

async function classifyActivityWithGemini(activity, taskTitles = []) {
  const settings = keyStore.loadSettings();
  if (settings.aiMode === "local_only" || settings.permissions?.cloudClassification === false) {
    throw new Error("Cloud activity classification is paused by privacy settings.");
  }
  const model = settings.fastModel || "gemini-3.5-flash-lite";
  const { redacted, withheldFields } = redactActivity(activity);
  const minimizedTasks = taskTitles
    .slice(0, 12)
    .map((t) => cleanText(String(t || "")).cleaned.slice(0, 80));

  const payloadForLedger = {
    activity: redacted,
    taskTitles: minimizedTasks,
  };

  const { interaction, usedModel } = await runInteraction({
    model,
    reason: "Ambiguous activity classification",
    payloadForLedger,
    withheldFields: [...withheldFields, "task descriptions & deadlines"],
    systemInstruction:
      "You classify redacted desktop/browser activity into one productivity category. " +
      "If a video or article clearly supports one of the user's active tasks, classify as education or research rather than entertainment. " +
      "Keep rationale concise (under 180 characters).",
    input: JSON.stringify(payloadForLedger),
    responseFormat: {
      type: "text",
      mime_type: "application/json",
      schema: CLASSIFICATION_JSON_SCHEMA,
    },
  });

  const parsed = ClassificationSchema.parse(parseJsonOutput(interaction.output_text));
  return {
    ...parsed,
    source: `gemini:${usedModel}`,
  };
}

async function proposeTaskMatchWithGemini(workBlock, tasks = []) {
  if (!tasks.length) return [];

  const settings = keyStore.loadSettings();
  if (settings.permissions?.cloudTaskMatching === false) {
    return [];
  }
  const model = settings.reasoningModel || "gemini-4-hydrogen";

  const redactedSamples = (workBlock.activities || []).slice(0, 8).map((act) => {
    const { redacted } = redactActivity(act);
    return {
      app: redacted.app,
      domain: redacted.domain,
      title: redacted.title,
      durationSeconds: act.duration || 0,
    };
  });

  const minimizedTasks = tasks.slice(0, 15).map((t) => ({
    id: t.id,
    title: cleanText(String(t.title || "")).cleaned.slice(0, 80),
    context: t.context || null,
    expectedOutcome: t.expectedOutcome
      ? cleanText(String(t.expectedOutcome)).cleaned.slice(0, 120)
      : null,
  }));

  const payloadForLedger = {
    workBlock: {
      dominantCategory: workBlock.dominantCategory,
      apps: workBlock.apps,
      totalSeconds: workBlock.totalDuration || 0,
      samples: redactedSamples,
    },
    tasks: minimizedTasks,
  };

  const proposeTool = {
    type: "function",
    name: "propose_task_match",
    description:
      "Propose linking a grouped computer work block to an existing user task when confidence is >= 0.75. Never auto-applies; user confirms.",
    parameters: {
      type: "object",
      properties: {
        task_id: { type: "integer", description: "ID of the matching user task." },
        confidence: { type: "number", minimum: 0, maximum: 1 },
        evidence: {
          type: "string",
          description: "Short plain-English explanation of why the work block matches this task.",
        },
      },
      required: ["task_id", "confidence", "evidence"],
    },
  };

  const { interaction, usedModel } = await runInteraction({
    model,
    reason: "Task-match proposal via function calling",
    payloadForLedger,
    withheldFields: [
      "full URLs & query parameters",
      "local file paths",
      "keystrokes & screen contents",
      "schedule constraints & energy notes",
    ],
    systemInstruction:
      "You match a redacted work block to the user's existing tasks. " +
      "ONLY call propose_task_match if the evidence clearly connects the work block to a specific task (confidence >= 0.75). " +
      "Do NOT guess on generic browsing or unrelated work; if no clear match exists, respond with plain text 'NO_MATCH'.",
    input: JSON.stringify(payloadForLedger),
    tools: [proposeTool],
    toolChoice: "auto",
  });

  const proposals = [];
  for (const step of interaction.steps || []) {
    if (step.type === "function_call" && step.name === "propose_task_match") {
      const args = step.arguments || {};
      const taskId = Number(args.task_id);
      const confidence = Number(args.confidence ?? 0);
      const validTask = minimizedTasks.some((t) => t.id === taskId);

      if (validTask && confidence >= 0.75) {
        proposals.push({
          taskId,
          confidence,
          evidence: String(args.evidence || "Matched by Gemini").slice(0, 220),
          callId: step.id || null,
          model: usedModel,
        });
      }
    }
  }

  return proposals;
}

async function summarizeWorkBlockWithGemini(workBlock) {
  const settings = keyStore.loadSettings();
  const model = settings.fastModel || "gemini-3.5-flash-lite";

  const samples = (workBlock.activities || []).slice(0, 10).map((act) => {
    const { redacted } = redactActivity(act);
    return {
      app: redacted.app,
      domain: redacted.domain,
      title: redacted.title,
      durationSeconds: act.duration || 0,
    };
  });

  const payloadForLedger = {
    category: workBlock.dominantCategory,
    apps: workBlock.apps,
    totalMinutes: Math.max(1, Math.round((workBlock.totalDuration || 0) / 60)),
    interruptions: (workBlock.interruptions || []).length,
    samples,
  };

  const { interaction } = await runInteraction({
    model,
    reason: "One-line work block summary",
    payloadForLedger,
    withheldFields: ["full URLs", "local file paths", "raw window contents"],
    systemInstruction:
      "Write a crisp, factual one-line summary (under 140 chars) of what the user worked on in this session block.",
    input: JSON.stringify(payloadForLedger),
    responseFormat: {
      type: "text",
      mime_type: "application/json",
      schema: SUMMARY_JSON_SCHEMA,
    },
  });

  const parsed = SummarySchema.parse(parseJsonOutput(interaction.output_text));
  return parsed.summary;
}

async function decomposeGoalWithGemini(task) {
  const settings = keyStore.loadSettings();
  if (
    settings.aiMode === "local_only" ||
    settings.permissions?.cloudPlanning === false ||
    !keyStore.getApiKey()
  ) {
    return localPlanner.buildLocalGoalBreakdown(task);
  }
  const model = settings.reasoningModel || "gemini-4-hydrogen";

  const payloadForLedger = {
    title: cleanText(String(task.title || "")).cleaned.slice(0, 120),
    expectedOutcome: task.expectedOutcome
      ? cleanText(String(task.expectedOutcome)).cleaned.slice(0, 200)
      : null,
    estimatedHours: task.estimatedHours ?? null,
    difficulty: task.difficulty || null,
    context: task.context || null,
    preferredWorkSession: task.preferredWorkSession ?? 90,
  };

  const { interaction } = await runInteraction({
    model,
    reason: "Goal breakdown into actionable steps",
    payloadForLedger,
    withheldFields: ["browser/desktop activity history", "file paths"],
    systemInstruction:
      "Break the user's goal into 4 to 7 concrete, ordered, actionable steps sized for their preferred work session.",
    input: JSON.stringify(payloadForLedger),
    responseFormat: {
      type: "text",
      mime_type: "application/json",
      schema: GOAL_BREAKDOWN_JSON_SCHEMA,
    },
  });

  const parsed = GoalBreakdownSchema.parse(parseJsonOutput(interaction.output_text));
  return parsed.steps;
}

async function generateDayPlanWithGemini({
  tasks = [],
  constraints = [],
  energyPreferences = [],
  currentHour = 9,
}) {
  const settings = keyStore.loadSettings();
  if (
    settings.aiMode === "local_only" ||
    settings.permissions?.cloudPlanning === false ||
    !keyStore.getApiKey()
  ) {
    return localPlanner.buildLocalDayPlan({
      tasks,
      constraints,
      energyPreferences,
      currentHour,
    });
  }
  const model = settings.reasoningModel || "gemini-4-hydrogen";

  const payloadForLedger = {
    currentHour,
    tasks: tasks.slice(0, 12).map((t) => ({
      id: t.id,
      title: cleanText(String(t.title || "")).cleaned.slice(0, 80),
      priority: t.priority,
      difficulty: t.difficulty,
      deadline: t.deadline,
      estimatedHours: t.estimatedHours,
      preferredWorkSession: t.preferredWorkSession,
      context: t.context,
    })),
    constraints: localPlanner
      .filterConstraintsForDate(constraints)
      .slice(0, 12)
      .map((c) => ({
        label: cleanText(c.label || "").cleaned.slice(0, 60),
        startTime: c.startTime,
        endTime: c.endTime,
      })),
    energyPreferences,
  };

  const { interaction } = await runInteraction({
    model,
    reason: "Smart daily schedule generation",
    payloadForLedger,
    withheldFields: ["raw activity logs", "window titles", "URLs"],
    systemInstruction:
      "Create a realistic time-blocked schedule for today respecting fixed constraints, placing Hard/High-priority tasks in High-focus windows, and including short breaks.",
    input: JSON.stringify(payloadForLedger),
    responseFormat: {
      type: "text",
      mime_type: "application/json",
      schema: DAY_PLAN_JSON_SCHEMA,
    },
  });

  return DayPlanSchema.parse(parseJsonOutput(interaction.output_text));
}

async function generateWeeklyReviewWithGemini({
  tasks = [],
  trackedSecondsByTask = {},
  energyPreferences = [],
  weeklyAnalytics = {},
}) {
  const settings = keyStore.loadSettings();
  if (
    settings.aiMode === "local_only" ||
    settings.permissions?.cloudWeeklySummary === false ||
    !keyStore.getApiKey()
  ) {
    return localPlanner.buildLocalWeeklyReview({
      tasks,
      trackedSecondsByTask,
      energyPreferences,
      weeklyAnalytics,
    });
  }
  const model = settings.reasoningModel || "gemini-4-hydrogen";

  const bucketSummary = {
    morningMinutes: 0,
    afternoonMinutes: 0,
    nightMinutes: 0,
  };

  for (const h of weeklyAnalytics.hourlyBreakdown || []) {
    const mins = Math.round((h.productiveSeconds || 0) / 60);
    if (h.hour >= 5 && h.hour < 12) bucketSummary.morningMinutes += mins;
    else if (h.hour >= 12 && h.hour < 18) bucketSummary.afternoonMinutes += mins;
    else bucketSummary.nightMinutes += mins;
  }

  const payloadForLedger = {
    totals: weeklyAnalytics.totals || {},
    productiveByTimeOfDay: bucketSummary,
    declaredEnergyPreferences: energyPreferences,
    tasksProgress: tasks.slice(0, 12).map((t) => ({
      title: cleanText(String(t.title || "")).cleaned.slice(0, 80),
      estimatedHours: t.estimatedHours ?? null,
      actualHours: Number(((trackedSecondsByTask[t.id] || 0) / 3600).toFixed(2)),
      priority: t.priority,
      context: t.context,
    })),
  };

  const { interaction } = await runInteraction({
    model,
    reason: "Weekly review & energy reality check",
    payloadForLedger,
    withheldFields: ["raw window titles", "browser domains & URLs", "file paths"],
    systemInstruction:
      "You are a concise, constructive productivity coach. Compare the user's declared energy preferences against their actual productive minutes by time of day and task progress, then suggest concrete adjustments.",
    input: JSON.stringify(payloadForLedger),
    responseFormat: {
      type: "text",
      mime_type: "application/json",
      schema: WEEKLY_REVIEW_JSON_SCHEMA,
    },
  });

  return WeeklyReviewSchema.parse(parseJsonOutput(interaction.output_text));
}

async function clarifyGoalWithGemini({ goalDraft = {}, feasibility = null } = {}) {
  const settings = keyStore.loadSettings();
  if (
    settings.aiMode === "local_only" ||
    settings.permissions?.cloudPlanning === false ||
    !keyStore.getApiKey()
  ) {
    return {
      ...localPlanner.buildLocalGoalClarification(goalDraft),
      source: "local",
    };
  }

  const model = settings.fastModel || "gemini-3.5-flash-lite";
  const { cleaned: cleanedTitle, withheld: wTitle } = cleanText(goalDraft.title || "");
  const { cleaned: cleanedOutcome, withheld: wOutcome } = cleanText(
    goalDraft.expectedOutcome || ""
  );

  const payloadForLedger = {
    title: cleanedTitle.slice(0, 120),
    expectedOutcome: cleanedOutcome ? cleanedOutcome.slice(0, 180) : null,
    deadline: goalDraft.deadline || null,
    estimatedHours: goalDraft.estimatedHours ?? null,
    priority: goalDraft.priority || "Medium",
    difficulty: goalDraft.difficulty || "Medium",
    context: goalDraft.context || "Personal",
    preferredWorkSession: goalDraft.preferredWorkSession ?? 60,
    feasibilityStatus: feasibility?.status || null,
  };

  try {
    const { interaction, usedModel } = await runInteraction({
      model,
      reason: "Guided goal clarification & initial step breakdown",
      payloadForLedger,
      withheldFields: ["raw activity logs", "window titles & URLs", ...wTitle, ...wOutcome],
      systemInstruction:
        "You are a concise planning coach. Return 2 or 3 crisp clarifying questions (each with 3 short quick-pick options) to sharpen scope, plus 4 to 6 concrete ordered steps sized in minutes for the user's preferred work session.",
      input: JSON.stringify(payloadForLedger),
      responseFormat: {
        type: "text",
        mime_type: "application/json",
        schema: CLARIFY_GOAL_JSON_SCHEMA,
      },
    });

    const parsed = ClarifyGoalSchema.parse(parseJsonOutput(interaction.output_text));
    return {
      questions: parsed.questions,
      suggestedSteps: parsed.steps,
      source: `gemini:${usedModel}`,
    };
  } catch (err) {
    console.warn("Guided clarify fallback to localPlanner:", err.message);
    return {
      ...localPlanner.buildLocalGoalClarification(goalDraft),
      source: "local",
    };
  }
}

async function generateGuidedPlanWithGemini({
  task = {},
  steps = [],
  answers = {},
  constraints = [],
  energyPreferences = [],
  analyticsSummary = null,
  currentHour = 9,
} = {}) {
  const settings = keyStore.loadSettings();
  if (
    settings.aiMode === "local_only" ||
    settings.permissions?.cloudPlanning === false ||
    !keyStore.getApiKey()
  ) {
    return {
      ...localPlanner.buildLocalGuidedPlan({
        task,
        steps,
        answers,
        constraints,
        energyPreferences,
        currentHour,
      }),
      source: "local",
    };
  }

  const model = settings.reasoningModel || "gemini-4-hydrogen";
  const sanitizedAnswers = {};
  for (const [k, v] of Object.entries(answers || {}).slice(0, 5)) {
    const { cleaned } = cleanText(String(v || ""));
    if (cleaned) sanitizedAnswers[String(k).slice(0, 40)] = cleaned.slice(0, 120);
  }

  const payloadForLedger = {
    currentHour,
    task: {
      id: task.id ?? null,
      title: cleanText(task.title || "").cleaned.slice(0, 100),
      priority: task.priority || "Medium",
      difficulty: task.difficulty || "Medium",
      deadline: task.deadline || null,
      preferredWorkSession: task.preferredWorkSession ?? 60,
      context: task.context || "Personal",
    },
    clarifications: sanitizedAnswers,
    steps: (steps || []).slice(0, 10).map((s) => ({
      step_id: s.id ?? s.step_id ?? null,
      title: cleanText(s.title || "").cleaned.slice(0, 100),
      estimated_minutes:
        s.estimated_minutes ??
        s.estimatedMinutes ??
        localPlanner.parseEstimatedMinutesFromTitle(s.title, task.preferredWorkSession || 45),
    })),
    constraints: localPlanner
      .filterConstraintsForDate(constraints)
      .slice(0, 12)
      .map((c) => ({
        label: cleanText(c.label || "").cleaned.slice(0, 60),
        startTime: c.startTime,
        endTime: c.endTime,
      })),
    energyPreferences,
    recentDailyProductiveHours: analyticsSummary?.recentDailyProductiveHours ?? null,
  };

  try {
    const { interaction, usedModel } = await runInteraction({
      model,
      reason: "Guided step-linked schedule generation",
      payloadForLedger,
      withheldFields: ["raw activity logs", "window titles", "URLs", "file paths"],
      systemInstruction:
        "Schedule the user's ordered steps into realistic 24h HH:MM time blocks starting at or after currentHour (or starting 08:30 if currentHour >= 21). Never overlap fixed constraints, align harder steps with High-focus windows, preserve each step_id and task_id, and include short breaks between blocks.",
      input: JSON.stringify(payloadForLedger),
      responseFormat: {
        type: "text",
        mime_type: "application/json",
        schema: GUIDED_PLAN_JSON_SCHEMA,
      },
    });

    const parsed = GuidedPlanSchema.parse(parseJsonOutput(interaction.output_text));
    if (!parsed.blocks.length) {
      throw new Error("Empty guided plan blocks returned");
    }
    return {
      blocks: parsed.blocks,
      summary: parsed.summary,
      source: `gemini:${usedModel}`,
    };
  } catch (err) {
    console.warn("Guided plan fallback to localPlanner:", err.message);
    return {
      ...localPlanner.buildLocalGuidedPlan({
        task,
        steps,
        answers,
        constraints,
        energyPreferences,
        currentHour,
      }),
      source: "local",
    };
  }
}

async function replanRemainingWithGemini({
  pendingBlocks = [],
  lockedBlocks = [],
  constraints = [],
  energyPreferences = [],
  currentHour = 9,
} = {}) {
  const settings = keyStore.loadSettings();
  if (
    !pendingBlocks.length ||
    settings.aiMode === "local_only" ||
    settings.permissions?.cloudPlanning === false ||
    !keyStore.getApiKey()
  ) {
    return {
      ...localPlanner.buildLocalReplan({
        pendingBlocks,
        lockedBlocks,
        constraints,
        energyPreferences,
        currentHour,
      }),
      source: "local",
    };
  }

  const model = settings.fastModel || "gemini-3.5-flash-lite";
  const payloadForLedger = {
    currentHour,
    pendingBlocks: pendingBlocks.slice(0, 10).map((b) => ({
      task_id: b.taskId ?? b.task_id ?? null,
      step_id: b.stepId ?? b.step_id ?? null,
      title: cleanText(b.title || "").cleaned.slice(0, 100),
      previous_start: b.startTime ?? b.start_time,
      previous_end: b.endTime ?? b.end_time,
    })),
    lockedCompletedBlocks: (lockedBlocks || []).slice(0, 10).map((b) => ({
      startTime: b.startTime ?? b.start_time,
      endTime: b.endTime ?? b.end_time,
    })),
    constraints: localPlanner
      .filterConstraintsForDate(constraints)
      .slice(0, 12)
      .map((c) => ({
        label: cleanText(c.label || "").cleaned.slice(0, 60),
        startTime: c.startTime,
        endTime: c.endTime,
      })),
    energyPreferences,
  };

  try {
    const { interaction, usedModel } = await runInteraction({
      model,
      reason: "Adaptive replan of remaining blocks",
      payloadForLedger,
      withheldFields: ["raw activity logs", "window titles", "URLs", "file paths"],
      systemInstruction:
        "Reschedule the user's remaining pending blocks starting at or after currentHour without overlapping fixed constraints or already completed blocks. Preserve task_id, step_id, and block titles.",
      input: JSON.stringify(payloadForLedger),
      responseFormat: {
        type: "text",
        mime_type: "application/json",
        schema: GUIDED_PLAN_JSON_SCHEMA,
      },
    });

    const parsed = GuidedPlanSchema.parse(parseJsonOutput(interaction.output_text));
    if (!parsed.blocks.length) {
      throw new Error("Empty replanned blocks returned");
    }
    return {
      blocks: parsed.blocks,
      summary: parsed.summary,
      source: `gemini:${usedModel}`,
    };
  } catch (err) {
    console.warn("Replan fallback to localPlanner:", err.message);
    return {
      ...localPlanner.buildLocalReplan({
        pendingBlocks,
        lockedBlocks,
        constraints,
        energyPreferences,
        currentHour,
      }),
      source: "local",
    };
  }
}

async function generateStepGuidanceWithGemini({ task = {}, step = {}, blocker = "" } = {}) {
  const settings = keyStore.loadSettings();
  if (
    settings.aiMode === "local_only" ||
    settings.permissions?.cloudPlanning === false ||
    !keyStore.getApiKey()
  ) {
    return {
      ...localPlanner.buildLocalStepGuidance({ task, step, blocker }),
      source: "local",
    };
  }

  const model = settings.fastModel || "gemini-3.5-flash-lite";
  const { cleaned: cleanedStep, withheld: wStep } = cleanText(step.title || task.title || "");
  const { cleaned: cleanedBlocker, withheld: wBlocker } = cleanText(blocker || "");

  const payloadForLedger = {
    goalTitle: cleanText(task.title || "").cleaned.slice(0, 100),
    context: task.context || "Personal",
    stepTitle: cleanedStep.slice(0, 120),
    blocker: cleanedBlocker ? cleanedBlocker.slice(0, 140) : null,
  };

  try {
    const { interaction, usedModel } = await runInteraction({
      model,
      reason: "Micro-coach step unblocking guidance",
      payloadForLedger,
      withheldFields: ["raw activity logs", "window titles & URLs", ...wStep, ...wBlocker],
      systemInstruction:
        "You are a calm execution micro-coach. Give one concrete 5-minute starter action to break inertia, 3 concise actionable micro-steps, and one short encouraging line.",
      input: JSON.stringify(payloadForLedger),
      responseFormat: {
        type: "text",
        mime_type: "application/json",
        schema: STEP_GUIDANCE_JSON_SCHEMA,
      },
    });

    const parsed = StepGuidanceSchema.parse(parseJsonOutput(interaction.output_text));
    return {
      ...parsed,
      source: `gemini:${usedModel}`,
    };
  } catch (err) {
    console.warn("Step guidance fallback to localPlanner:", err.message);
    return {
      ...localPlanner.buildLocalStepGuidance({ task, step, blocker }),
      source: "local",
    };
  }
}

module.exports = {
  setLedgerLogger,
  classifyActivityWithGemini,
  proposeTaskMatchWithGemini,
  summarizeWorkBlockWithGemini,
  decomposeGoalWithGemini,
  generateDayPlanWithGemini,
  generateWeeklyReviewWithGemini,
  clarifyGoalWithGemini,
  generateGuidedPlanWithGemini,
  replanRemainingWithGemini,
  generateStepGuidanceWithGemini,
};
