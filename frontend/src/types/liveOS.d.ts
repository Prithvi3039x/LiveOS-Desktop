import type {
  Constraint,
  ConstraintInput,
  EnergyPreference,
  Task,
  TaskInput,
  TaskStep,
} from "./planning";

export type Session = {
  id?: number;
  app: string;
  title: string;
  domain?: string | null;
  duration: number;
  category?: string;
  confidence?: number;
  rationale?: string | null;
  classificationSource?: string | null;
  startTime?: string;
  endTime?: string;
  task_id?: number | null;
  task_title?: string | null;
  work_block_id?: number | null;
};

export type CurrentActivity = {
  app: string;
  title: string;
  domain?: string;
  category?: string;
  rationale?: string;
  source?: string;
  idle?: boolean;
};

export type FocusZone =
  | "inactive"
  | "allowed"
  | "snoozed"
  | "tier1_warning"
  | "tier2_social";

export type FocusSnoozeEntry = {
  targetKey: string;
  label: string;
  expiresAt: number | null;
};

export type FocusRule = {
  id: number;
  pattern: string;
  ruleType: "allow" | "block";
  label: string;
  createdAt?: string;
};

export type FocusRulesSet = {
  allow: FocusRule[];
  block: FocusRule[];
};

export type FocusSaveStats = {
  savesToday: number;
  savesTotal: number;
};

export type FocusGuardState = {
  activeTask: {
    id: number;
    title: string;
    context: string | null;
  } | null;
  activePlanBlock?: {
    id: number;
    stepId: number | null;
    stepTitle: string | null;
  } | null;
  thresholdSeconds: number;
  driftSeconds: number;
  isDrifting: boolean;
  lastReason: string | null;
  zone?: FocusZone;
  targetKey?: string | null;
  targetLabel?: string | null;
  targetType?: "browser" | "desktop" | null;
  targetDomain?: string | null;
  targetTabId?: number | null;
  canCloseTab?: boolean;
  zoneReason?: string | null;
  snoozedUntil?: number | null;
  activeSnoozes?: FocusSnoozeEntry[];
  customRules?: FocusRulesSet;
  savesToday?: number;
  savesTotal?: number;
};

export type BrowserActionResult = {
  ok: boolean;
  tabId?: number | null;
  error?: string | null;
  state?: FocusGuardState;
};

export type ReturnToWorkResult = {
  ok: boolean;
  minimizedDistraction?: boolean;
  focusedTarget?: string;
  error?: string | null;
};

export type StartFocusOptions = {
  planBlockId?: number | null;
  stepId?: number | null;
  stepTitle?: string | null;
};

export type ActivityAnalytics = {
  windowStart: string;
  timeline: Session[];
  totals: {
    totalTrackedSeconds: number;
    productiveSeconds: number;
    communicationSeconds: number;
    distractionSeconds: number;
    otherSeconds: number;
    contextSwitches: number;
    interruptionCount: number;
    longestFocusStreakSeconds: number;
  };
  hourlyBreakdown: {
    hour: number;
    productiveSeconds: number;
    distractionSeconds: number;
    totalSeconds: number;
  }[];
};

export type StepCheckInPrompt = {
  blockId: number;
  planId: number;
  taskId: number | null;
  stepId: number | null;
  stepTitle: string;
  startTime: string;
  endTime: string;
  plannedDurationSeconds: number;
  trackedSeconds: number;
  triggerReason: "duration_reached" | "end_time_reached";
  signature: string;
  promptedAt: string;
};

export type StepCheckInExtendResult = {
  ok: boolean;
  plan: PersistedPlan | null;
  extendedBlock: GuidedPlanBlock | null;
  shiftedCount: number;
};

export type StepCheckInCompleteResult = {
  ok: boolean;
  completedBlockId: number;
  nextBlock: GuidedPlanBlock | null;
  plan: PersistedPlan | null;
  focusState: FocusGuardState;
};

export type LiveOSPermissions = {
  activityTracking: boolean;
  browserBridge: boolean;
  focusNotifications: boolean;
  floatingWidget: boolean;
  cloudClassification: boolean;
  cloudTaskMatching: boolean;
  cloudWeeklySummary: boolean;
  cloudPlanning: boolean;
  cloudCalendarSync: boolean;
};

export type CalendarProvider = "none" | "google_oauth" | "ics_url" | "ics_file";

export type GoogleCalendarItem = {
  id: string;
  summary: string;
  primary: boolean;
  backgroundColor: string | null;
};

export type CalendarSyncStatus = {
  provider: CalendarProvider;
  autoSyncEnabled: boolean;
  syncIntervalMinutes: number;
  selectedCalendarIds: string[];
  lastSyncAt: string | null;
  lastSyncStatus: "idle" | "syncing" | "success" | "error";
  lastSyncError: string | null;
  lastSyncedCount: number;
  accountEmail: string | null;
  hasOAuthTokens: boolean;
  hasIcsUrl: boolean;
  oauthConfigured: boolean;
  oauthClientIdMasked: string | null;
  oauthClientSource: "safeStorage" | "env" | "none";
  calendars: GoogleCalendarItem[];
  remoteSyncAllowed: boolean;
};

export type CalendarSyncResult = {
  ok: boolean;
  canceled?: boolean;
  error?: string;
  syncedCount?: number;
  status: CalendarSyncStatus;
  constraints: Constraint[];
};

export type BrowserExtensionStatus = {
  path: string;
  exists: boolean;
  listening: boolean;
  connected: boolean;
  clientCount: number;
  browser: string | null;
};

export type OpenExtensionFolderResult = {
  ok: boolean;
  error?: string | null;
  path: string;
};

export type StartupSettingStatus = {
  openAtLogin: boolean;
  supported: boolean;
  packaged: boolean;
};

export type DatabaseInfo = {
  path: string;
  exists: boolean;
  sizeBytes: number;
  updatedAt: string | null;
};

export type DatabaseBackupResult = {
  ok: boolean;
  canceled?: boolean;
  error?: string;
  path?: string;
  sizeBytes?: number;
  restoredFrom?: string;
  safetyBackupPath?: string | null;
  counts?: {
    tasks: number;
    sessions: number;
    plans: number;
    constraints: number;
  };
};

export type AppUpdateStatus = {
  state:
    | "idle"
    | "checking"
    | "available"
    | "up-to-date"
    | "downloading"
    | "downloaded"
    | "error"
    | "unsupported";
  currentVersion: string;
  availableVersion: string | null;
  downloadPercent: number;
  error: string | null;
  packaged: boolean;
  lastCheckedAt: string | null;
};

export type KeyStatus = {
  configured: boolean;
  source: "safeStorage" | "session_memory" | "bundled_env" | "env" | "none";
  safeStorageAvailable: boolean;
  aiMode: "hybrid" | "local_only";
  fastModel: string;
  reasoningModel: string;
  onboardingCompleted: boolean;
  permissions: LiveOSPermissions;
  trackingActive?: boolean;
};

export type WorkBlock = {
  id: number;
  dominantCategory: string;
  apps: string[];
  startTime: string;
  endTime: string;
  totalDuration: number;
  interruptionCount: number;
  summary: string | null;
  taskId: number | null;
  taskTitle: string | null;
  createdAt: string;
};

export type TaskProposal = {
  id: number;
  workBlockId: number | null;
  sessionId: number | null;
  proposedTaskId: number;
  taskTitle: string;
  confidence: number;
  evidence: string;
  model: string;
  status: "pending" | "accepted" | "rejected";
  createdAt: string;
  resolvedAt: string | null;
  blockSummary: string | null;
  blockDuration: number | null;
  blockApps: string[];
};

export type PrivacyLedgerEntry = {
  id: number;
  timestamp: string;
  provider: string;
  model: string;
  reason: string;
  payloadSent: string;
  withheldFields: string;
  status: string;
  latencyMs: number;
};

export type DayPlan = {
  blocks: {
    start_time: string;
    end_time: string;
    task_id?: number | null;
    title: string;
    energy_match: string;
    reason: string;
  }[];
  summary: string;
};

export type WeeklyReview = {
  headline: string;
  energy_reality_check: string;
  top_wins: string[];
  distraction_patterns: string[];
  next_week_adjustments: string[];
};

export type GoalFeasibility = {
  status: "comfortable" | "tight" | "over_scoped";
  requiredHours: number;
  availableHours: number;
  daysAvailable: number;
  hasExplicitDeadline: boolean;
  dailyAvailableHours: number;
  todayRemainingFocusHours: number;
  constrainedMinutesPerDay: number;
  highFocusWindows: string[];
  recentDailyProductiveHours: number | null;
  recommendation: string;
};

export type ClarifyingQuestion = {
  id: string;
  question: string;
  options: string[];
  placeholder?: string;
};

export type SuggestedStepDraft = {
  id?: number | null;
  title: string;
  estimated_minutes: number;
  completed?: boolean;
};

export type GoalClarificationResult = {
  questions: ClarifyingQuestion[];
  suggestedSteps: SuggestedStepDraft[];
  feasibility: GoalFeasibility;
  source: string;
};

export type GuidedPlanBlockDraft = {
  taskId: number | null;
  stepId: number | null;
  stepIndex?: number;
  title: string;
  startTime: string;
  endTime: string;
  energyMatch: string | null;
  reason: string | null;
};

export type GuidedPlanGenerationResult = {
  summary: string;
  blocks: GuidedPlanBlockDraft[];
  source: string;
  feasibility: GoalFeasibility;
};

export type GuidedPlanBlock = {
  id: number;
  planId: number;
  taskId: number | null;
  taskTitle: string | null;
  stepId: number | null;
  stepTitle: string | null;
  stepCompleted: boolean | null;
  title: string;
  startTime: string;
  endTime: string;
  energyMatch: string | null;
  reason: string | null;
  status: "pending" | "in_progress" | "completed" | "skipped";
  actualSeconds: number;
  blockOrder: number;
};

export type PersistedPlan = {
  id: number;
  planDate: string;
  taskId: number | null;
  taskTitle: string | null;
  summary: string;
  source: "gemini" | "local" | string;
  status: "draft" | "active" | "completed" | "archived";
  createdAt: string;
  updatedAt: string;
  blocks: GuidedPlanBlock[];
};

export type SavePlanPayload = {
  id?: number;
  planDate?: string | null;
  taskId?: number | null;
  summary?: string;
  source?: string;
  status?: "draft" | "active" | "completed" | "archived";
  goalDraft?: (Partial<TaskInput> & { id?: number | null; title: string }) | null;
  stepsDraft?: SuggestedStepDraft[];
  blocks: Partial<GuidedPlanBlockDraft & { status?: GuidedPlanBlock["status"] }>[];
};

export type StepGuidanceResult = {
  starter5Min: string;
  microSteps: string[];
  encouragement: string;
  source: string;
};

type LiveOSApi = {
  getSessions: () => Promise<Session[]>;
  getActivityAnalytics: (daysBack?: number) => Promise<ActivityAnalytics>;
  getTaskTrackedSeconds: () => Promise<Record<number, number>>;
  correctSessionCategory: (
    sessionId: number,
    newCategory: string
  ) => Promise<Session | null>;
  onCurrentActivity: (callback: (data: CurrentActivity) => void) => () => void;

  getFocusState: () => Promise<FocusGuardState>;
  startFocus: (
    taskId: number,
    thresholdSeconds?: number,
    options?: StartFocusOptions
  ) => Promise<FocusGuardState>;
  stopFocus: () => Promise<FocusGuardState>;
  snoozeFocusTarget?: (
    targetKey: string,
    durationMinutes?: number | null
  ) => Promise<FocusGuardState>;
  clearFocusSnooze?: (targetKey: string) => Promise<FocusGuardState>;
  getFocusRules?: () => Promise<FocusRulesSet>;
  addFocusRule?: (payload: {
    pattern: string;
    ruleType: "allow" | "block";
    label?: string | null;
  }) => Promise<{ rules: FocusRulesSet; state: FocusGuardState }>;
  deleteFocusRule?: (
    ruleId: number
  ) => Promise<{ rules: FocusRulesSet; state: FocusGuardState }>;
  getFocusStats?: () => Promise<FocusSaveStats>;
  closeDistractionTab?: () => Promise<BrowserActionResult>;
  returnToWork?: () => Promise<ReturnToWorkResult>;
  onFocusGuardUpdate: (callback: (data: FocusGuardState) => void) => () => void;

  getTasks: () => Promise<Task[]>;
  createTask: (task: TaskInput) => Promise<Task>;
  updateTask: (id: number, task: TaskInput) => Promise<Task>;
  deleteTask: (id: number) => Promise<void>;

  getTaskSteps: (taskId: number) => Promise<TaskStep[]>;
  createTaskStep: (taskId: number, title: string) => Promise<TaskStep>;
  updateTaskStep: (
    id: number,
    updates: Partial<Pick<TaskStep, "title" | "completed">>
  ) => Promise<TaskStep>;
  deleteTaskStep: (id: number) => Promise<void>;
  reorderTaskSteps: (
    taskId: number,
    orderedIds: number[]
  ) => Promise<TaskStep[]>;

  getConstraints: () => Promise<Constraint[]>;
  createConstraint: (constraint: ConstraintInput) => Promise<Constraint>;
  updateConstraint: (
    id: number,
    constraint: ConstraintInput
  ) => Promise<Constraint>;
  deleteConstraint: (id: number) => Promise<void>;

  getCalendarStatus?: () => Promise<CalendarSyncStatus>;
  saveGoogleCalendarClient?: (payload: {
    clientId: string;
    clientSecret?: string;
  }) => Promise<CalendarSyncStatus>;
  clearGoogleCalendarClient?: () => Promise<CalendarSyncStatus>;
  connectGoogleCalendar?: () => Promise<CalendarSyncResult>;
  syncCalendarNow?: () => Promise<CalendarSyncResult>;
  setSelectedCalendars?: (calendarIds: string[]) => Promise<CalendarSyncResult>;
  saveCalendarIcsUrl?: (feedUrl: string) => Promise<CalendarSyncResult>;
  importCalendarIcsFile?: () => Promise<CalendarSyncResult>;
  setCalendarSyncPreferences?: (prefs: {
    autoSyncEnabled?: boolean;
    syncIntervalMinutes?: number;
  }) => Promise<CalendarSyncStatus>;
  disconnectCalendar?: (opts?: { clearEvents?: boolean }) => Promise<CalendarSyncResult>;
  onConstraintsUpdated?: (callback: (data: CalendarSyncResult) => void) => () => void;

  getEnergyPreferences: () => Promise<EnergyPreference[]>;
  saveEnergyPreferences: (
    preferences: EnergyPreference[]
  ) => Promise<EnergyPreference[]>;

  getKeyStatus: () => Promise<KeyStatus>;
  setApiKey: (apiKey: string) => Promise<KeyStatus>;
  clearApiKey: () => Promise<KeyStatus>;
  saveAiSettings: (
    settings: Partial<
      Pick<
        KeyStatus,
        "aiMode" | "fastModel" | "reasoningModel" | "onboardingCompleted"
      >
    > & { permissions?: Partial<LiveOSPermissions> }
  ) => Promise<KeyStatus>;
  completeOnboarding: (payload: {
    aiMode: "hybrid" | "local_only";
    permissions: Partial<LiveOSPermissions>;
  }) => Promise<KeyStatus>;

  getWorkBlocks: () => Promise<WorkBlock[]>;
  rebuildWorkBlocks: () => Promise<{
    skipped?: boolean;
    blocksProcessed?: number;
    pendingProposals?: number;
  }>;

  getProposals: (status?: "pending" | "accepted" | "rejected") => Promise<TaskProposal[]>;
  resolveProposal: (
    proposalId: number,
    decision: "accepted" | "rejected"
  ) => Promise<TaskProposal | null>;

  getPrivacyLedger: (limit?: number) => Promise<PrivacyLedgerEntry[]>;
  clearPrivacyLedger: () => Promise<PrivacyLedgerEntry[]>;
  getCacheStats: () => Promise<{ signaturesCached: number }>;
  decomposeGoal: (taskId: number) => Promise<TaskStep[]>;
  generateDayPlan: () => Promise<DayPlan>;
  generateWeeklyReview: () => Promise<WeeklyReview>;

  clarifyGoal: (
    goalDraft: Partial<TaskInput> & { id?: number | null }
  ) => Promise<GoalClarificationResult>;
  generateGuidedPlan: (payload: {
    task: Partial<TaskInput> & { id?: number | null };
    steps: SuggestedStepDraft[];
    answers?: Record<string, string>;
    currentHour?: number;
  }) => Promise<GuidedPlanGenerationResult>;
  getActivePlan: (planDate?: string | null) => Promise<PersistedPlan | null>;
  savePlan: (payload: SavePlanPayload) => Promise<PersistedPlan>;
  updatePlanBlock: (
    blockId: number,
    updates: Partial<{
      status: GuidedPlanBlock["status"];
      title: string;
      startTime: string;
      endTime: string;
      energyMatch: string | null;
      reason: string | null;
      actualSeconds: number;
      syncStep: boolean;
    }>
  ) => Promise<PersistedPlan | null>;
  replanRemaining: (payload?: {
    planId?: number;
    currentHour?: number;
  }) => Promise<PersistedPlan | null>;
  getStepGuidance: (payload: {
    task?: Partial<Task> | number | null;
    step?: { id?: number | null; title: string } | string | null;
    blocker?: string;
  }) => Promise<StepGuidanceResult>;
  getStepCheckIn?: () => Promise<StepCheckInPrompt | null>;
  completeStepCheckIn?: (blockId: number) => Promise<StepCheckInCompleteResult>;
  extendStepCheckIn?: (
    blockId: number,
    extendMinutes: number
  ) => Promise<StepCheckInExtendResult>;
  dismissStepCheckIn?: (blockId?: number | null) => Promise<{ ok: boolean }>;
  onStepCheckInPrompt?: (
    callback: (prompt: StepCheckInPrompt | null) => void
  ) => () => void;
  onActivePlanUpdate?: (
    callback: (plan: PersistedPlan | null) => void
  ) => () => void;

  moveWidget?: (x: number, y: number) => void;
  setWidgetExpanded?: (expanded: boolean) => Promise<boolean>;
  onWidgetExpandedChanged?: (callback: (expanded: boolean) => void) => () => void;
  openMainApp?: () => Promise<void>;
  getExtensionStatus?: () => Promise<BrowserExtensionStatus>;
  openExtensionFolder?: () => Promise<OpenExtensionFolderResult>;
  getStartupSetting?: () => Promise<StartupSettingStatus>;
  setStartupSetting?: (openAtLogin: boolean) => Promise<StartupSettingStatus>;
  getDatabaseInfo?: () => Promise<DatabaseInfo>;
  exportDatabaseBackup?: () => Promise<DatabaseBackupResult>;
  restoreDatabaseBackup?: () => Promise<DatabaseBackupResult>;
  getUpdateStatus?: () => Promise<AppUpdateStatus>;
  checkForUpdates?: () => Promise<AppUpdateStatus>;
  downloadUpdate?: () => Promise<AppUpdateStatus>;
  installUpdate?: () => Promise<boolean>;
  onUpdateStatusChanged?: (
    callback: (status: AppUpdateStatus) => void
  ) => () => void;
  onKeyStatusUpdate?: (callback: (status: KeyStatus) => void) => () => void;
};

declare global {
  interface Window {
    liveOS: LiveOSApi;
  }
}

export {};
