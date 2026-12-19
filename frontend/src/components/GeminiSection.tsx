import { useEffect, useState } from "react";
import type {
  DayPlan,
  KeyStatus,
  LiveOSPermissions,
  PrivacyLedgerEntry,
  TaskProposal,
  WeeklyReview,
} from "../types/liveOS";
import BrowserExtensionCard from "./BrowserExtensionCard";
import DesktopAppSettingsCard from "./DesktopAppSettingsCard";
import { DownloadIcon, ModelBadge, SparkleIcon } from "./FigmaPrimitives";
import {
  buttonDanger,
  buttonPrimary,
  buttonSecondary,
  cardClass,
  eyebrowClass,
  infoCardClass,
  inputClass,
  labelClass,
  pageSubtitleClass,
  pageTitleClass,
  subCardClass,
} from "./ui";

function formatJsonPayload(raw: string) {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

type Props = {
  onRerunSetup?: () => void;
  onStatusUpdated?: (next: KeyStatus) => void;
};

const PERMISSION_CONTROLS: {
  key: keyof LiveOSPermissions;
  label: string;
  hint: string;
  scope: "Device" | "Cloud";
}[] = [
  {
    key: "activityTracking",
    label: "Desktop window & app tracking",
    hint: "Active foreground window polling in local SQLite.",
    scope: "Device",
  },
  {
    key: "browserBridge",
    label: "Chrome / Edge / Brave tab bridge",
    hint: "Local WebSocket context from active browser tab.",
    scope: "Device",
  },
  {
    key: "focusNotifications",
    label: "Focus Guard alerts",
    hint: "OS notification nudges when drifting during Focus Mode.",
    scope: "Device",
  },
  {
    key: "floatingWidget",
    label: "Floating AssistiveTouch Orb",
    hint: "Movable always-on-top live orb with Open App shortcut.",
    scope: "Device",
  },
  {
    key: "cloudClassification",
    label: "Activity classification",
    hint: "Classify ambiguous uncached titles via Gemini Flash.",
    scope: "Cloud",
  },
  {
    key: "cloudTaskMatching",
    label: "Task matching",
    hint: "Propose linking grouped blocks to goals via Gemini.",
    scope: "Cloud",
  },
  {
    key: "cloudWeeklySummary",
    label: "Weekly summaries",
    hint: "Generate Weekly Review & energy reality check.",
    scope: "Cloud",
  },
  {
    key: "cloudPlanning",
    label: "Planning suggestions",
    hint: "Goal breakdown and Smart Day Plan scheduling.",
    scope: "Cloud",
  },
  {
    key: "cloudCalendarSync",
    label: "Read-only calendar sync",
    hint: "Read Google Calendar or HTTPS .ics busy blocks into Constraints.",
    scope: "Cloud",
  },
];

export default function GeminiSection({
  onRerunSetup,
  onStatusUpdated,
}: Props = {}) {
  const [keyStatus, setKeyStatus] = useState<KeyStatus | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [proposals, setProposals] = useState<TaskProposal[]>([]);
  const [ledger, setLedger] = useState<PrivacyLedgerEntry[]>([]);
  const [cacheCount, setCacheCount] = useState(0);
  const [dayPlan, setDayPlan] = useState<DayPlan | null>(null);
  const [generatingPlan, setGeneratingPlan] = useState(false);
  const [weeklyReview, setWeeklyReview] = useState<WeeklyReview | null>(null);
  const [generatingReview, setGeneratingReview] = useState(false);

  async function refreshAll() {
    const [status, pending, entries, stats] = await Promise.all([
      window.liveOS.getKeyStatus(),
      window.liveOS.getProposals("pending"),
      window.liveOS.getPrivacyLedger(50),
      window.liveOS.getCacheStats(),
    ]);
    setKeyStatus(status);
    setProposals(pending);
    setLedger(entries);
    setCacheCount(stats.signaturesCached);
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      window.liveOS.getKeyStatus(),
      window.liveOS.getProposals("pending"),
      window.liveOS.getPrivacyLedger(50),
      window.liveOS.getCacheStats(),
    ]).then(([status, pending, entries, stats]) => {
      if (!active) return;
      setKeyStatus(status);
      setProposals(pending);
      setLedger(entries);
      setCacheCount(stats.signaturesCached);
    });
    const unsubStatus = window.liveOS.onKeyStatusUpdate?.((status) => {
      if (active) setKeyStatus(status);
    });
    return () => {
      active = false;
      unsubStatus?.();
    };
  }, []);

  async function handleSaveKey(e: React.FormEvent) {
    e.preventDefault();
    if (!apiKeyInput.trim()) return;
    const next = await window.liveOS.setApiKey(apiKeyInput.trim());
    setKeyStatus(next);
    onStatusUpdated?.(next);
    setApiKeyInput("");
    setStatusMessage(
      next.safeStorageAvailable
        ? "Gemini API key encrypted in OS keychain via Electron safeStorage."
        : "Gemini API key stored in session memory only."
    );
  }

  async function handleClearKey() {
    const next = await window.liveOS.clearApiKey();
    setKeyStatus(next);
    onStatusUpdated?.(next);
    setStatusMessage("Stored Gemini API key removed.");
  }

  async function handleModeChange(mode: "hybrid" | "local_only") {
    const perms = keyStatus?.permissions;
    const allCloudWereOff =
      perms &&
      !perms.cloudClassification &&
      !perms.cloudTaskMatching &&
      !perms.cloudWeeklySummary &&
      !perms.cloudPlanning &&
      !perms.cloudCalendarSync;

    const payload: Parameters<typeof window.liveOS.saveAiSettings>[0] = {
      aiMode: mode,
    };

    if (mode === "hybrid" && allCloudWereOff) {
      payload.permissions = {
        cloudClassification: true,
        cloudTaskMatching: true,
        cloudWeeklySummary: true,
        cloudPlanning: true,
        cloudCalendarSync: true,
      };
    }

    const next = await window.liveOS.saveAiSettings(payload);
    setKeyStatus(next);
    onStatusUpdated?.(next);
    setStatusMessage(
      mode === "local_only"
        ? "Switched to Strict Local Mode — cloud Gemini calls disabled."
        : "Switched to Hybrid Google Mode — rules + cache + Gemini Nano + redacted Gemini."
    );
  }

  async function handlePermissionToggle(key: keyof LiveOSPermissions) {
    const currentVal = keyStatus?.permissions?.[key] !== false;
    const nextVal = !currentVal;
    const isCloudKey =
      key === "cloudClassification" ||
      key === "cloudTaskMatching" ||
      key === "cloudWeeklySummary" ||
      key === "cloudPlanning" ||
      key === "cloudCalendarSync";

    const next = await window.liveOS.saveAiSettings({
      ...(isCloudKey && nextVal ? { aiMode: "hybrid" as const } : {}),
      permissions: { [key]: nextVal },
    });
    setKeyStatus(next);
    onStatusUpdated?.(next);
  }

  async function handleResolveProposal(
    id: number,
    decision: "accepted" | "rejected"
  ) {
    await window.liveOS.resolveProposal(id, decision);
    await refreshAll();
  }

  async function handleGeneratePlan() {
    setGeneratingPlan(true);
    setStatusMessage(null);
    try {
      const plan = await window.liveOS.generateDayPlan();
      setDayPlan(plan);
      if (!isHybrid || keyStatus?.permissions?.cloudPlanning === false) {
        setStatusMessage(
          "Day plan generated offline using your goals, constraints, and energy windows (cloud planning is off)."
        );
      }
      await refreshAll();
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : "Failed to generate day plan."
      );
    } finally {
      setGeneratingPlan(false);
    }
  }

  async function handleGenerateReview() {
    setGeneratingReview(true);
    setStatusMessage(null);
    try {
      const review = await window.liveOS.generateWeeklyReview();
      setWeeklyReview(review);
      if (!isHybrid || keyStatus?.permissions?.cloudWeeklySummary === false) {
        setStatusMessage(
          "Weekly review generated offline from your local activity stats (cloud summaries are off)."
        );
      }
      await refreshAll();
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : "Failed to generate weekly review."
      );
    } finally {
      setGeneratingReview(false);
    }
  }

  async function handleClearLedger() {
    await window.liveOS.clearPrivacyLedger();
    setLedger([]);
  }

  function handleExportLedger() {
    const blob = new Blob([JSON.stringify(ledger, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `liveos-privacy-ledger-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const isHybrid = keyStatus?.aiMode !== "local_only";

  return (
    <div className="space-y-6">
      {/* Header matching Figma Privacy Ledger (2:17) */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className={eyebrowClass}>PRIVACY / TRANSPARENCY & AI</p>
          <h2 className={`${pageTitleClass} mt-1`}>Gemini & Privacy</h2>
          <p className={pageSubtitleClass}>
            {keyStatus?.configured
              ? "Google AI assistant configured, human-in-the-loop proposals, and verifiable Privacy Ledger."
              : "Privacy controls, optional Gemini API configuration, and verifiable Privacy Ledger."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {onRerunSetup && (
            <button
              type="button"
              onClick={onRerunSetup}
              className={buttonSecondary}
            >
              Setup Wizard
            </button>
          )}
          {ledger.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleExportLedger}
                className={buttonSecondary}
              >
                <DownloadIcon className="w-4 h-4 text-[#8B949E]" />
                <span>Export</span>
              </button>
              <button
                type="button"
                onClick={handleClearLedger}
                className={buttonDanger}
              >
                Clear Log
              </button>
            </>
          )}
        </div>
      </header>

      {statusMessage && (
        <p
          role="status"
          aria-live="polite"
          className="rounded-xl border border-[#294569] bg-[#111E2E] px-4 py-3 text-sm text-[#E6EDF3]"
        >
          {statusMessage}
        </p>
      )}

      {/* Figma Blue-Tinted Local-First Privacy Summary Banner (2:17) */}
      <section className={`${infoCardClass} p-5 flex flex-wrap items-center justify-between gap-4`}>
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3FB950]/40 bg-[#1C4529]/75 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[#3FB950]">
              <span>●</span>
              <span>LOCAL FIRST</span>
            </span>
            <h3 className="text-base font-bold text-[#E6EDF3]">
              {ledger.length} cloud call{ledger.length === 1 ? "" : "s"} logged ·{" "}
              {cacheCount} signature{cacheCount === 1 ? "" : "s"} cached
            </h3>
          </div>
          <p className="text-xs text-[#8B949E]">
            All raw window titles and URLs stay in local SQLite. Paths, emails,
            and URL query strings are stripped before any redacted Gemini call.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
              !isHybrid
                ? "border-[#30363D] bg-[#161B22] text-[#E6EDF3]"
                : keyStatus?.configured
                  ? "border-[#3FB950]/40 bg-[#1C4529]/60 text-[#3FB950]"
                  : "border-[#D29922]/40 bg-[#4A3B1A]/60 text-[#D29922]"
            }`}
          >
            {!isHybrid
              ? "Strict Local Mode"
              : keyStatus?.configured
                ? "Gemini Ready"
                : "Offline / Local"}
          </span>
        </div>
      </section>

      {/* Consent & Google AI Engine Controls (2:17 & 2:26 style) */}
      <section className={`${cardClass} p-5 space-y-5`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-[#E6EDF3]">
                Allow Gemini cloud requests
              </h3>
              <span className="rounded bg-[#21262D] border border-[#30363D] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[#8B949E]">
                MASTER SWITCH
              </span>
            </div>
            <p className="text-xs text-[#8B949E]">
              {!isHybrid
                ? "Running in Strict Local Mode (rules + local cache + Chrome Gemini Nano). Zero cloud calls."
                : keyStatus?.configured
                  ? `Hybrid Google Mode enabled (${keyStatus.fastModel} & ${keyStatus.reasoningModel}, store: false).`
                  : "Using local rules & Chrome Gemini Nano."}
            </p>
          </div>

          <label className="inline-flex items-center gap-3 cursor-pointer shrink-0">
            <span className="text-xs font-medium text-[#8B949E]">
              {isHybrid ? "Hybrid ON" : "Local ONLY"}
            </span>
            <input
              type="checkbox"
              role="switch"
              aria-label="Allow Gemini cloud requests"
              checked={isHybrid}
              onChange={(e) =>
                handleModeChange(e.target.checked ? "hybrid" : "local_only")
              }
              className="liveos-switch"
            />
          </label>
        </div>

        <fieldset className="border-t border-[#30363D] pt-4">
          <legend className="text-xs font-medium text-[#8B949E] mb-2.5">
            AI Execution Mode
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label
              className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition-colors ${
                isHybrid
                  ? "border-[#58A6FF]/50 bg-[#111E2E]/70"
                  : "border-[#30363D] bg-[#0D1117]"
              }`}
            >
              <input
                type="radio"
                name="aiMode"
                value="hybrid"
                checked={isHybrid}
                onChange={() => handleModeChange("hybrid")}
                className="mt-0.5 accent-[#58A6FF]"
              />
              <span>
                <span className="block text-sm font-medium text-[#E6EDF3]">
                  Hybrid Google AI
                </span>
                <span className="block text-xs text-[#8B949E] mt-0.5">
                  Rules + Cache + Gemini Nano + Redacted Gemini Flash/Pro
                </span>
              </span>
            </label>

            <label
              className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition-colors ${
                !isHybrid
                  ? "border-[#3FB950]/50 bg-[#1C4529]/30"
                  : "border-[#30363D] bg-[#0D1117]"
              }`}
            >
              <input
                type="radio"
                name="aiMode"
                value="local_only"
                checked={!isHybrid}
                onChange={() => handleModeChange("local_only")}
                className="mt-0.5 accent-[#3FB950]"
              />
              <span>
                <span className="block text-sm font-medium text-[#E6EDF3]">
                  Strict Local Mode
                </span>
                <span className="block text-xs text-[#8B949E] mt-0.5">
                  Zero cloud calls · Rules + Cache + Gemini Nano only
                </span>
              </span>
            </label>
          </div>
        </fieldset>

        <div className="border-t border-[#30363D] pt-4 space-y-3">
          <p className="text-xs font-medium text-[#8B949E]">
            Consent & Device Permissions
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {PERMISSION_CONTROLS.map((ctrl) => {
              const enabled = keyStatus?.permissions?.[ctrl.key] !== false;
              const cloudMuted = ctrl.scope === "Cloud" && !isHybrid;
              return (
                <label
                  key={ctrl.key}
                  className={`flex items-start justify-between gap-3 rounded-lg border border-[#30363D] bg-[#0D1117] px-3.5 py-2.5 cursor-pointer ${
                    cloudMuted ? "opacity-60" : ""
                  }`}
                >
                  <span className="space-y-0.5 min-w-0">
                    <span className="flex items-center gap-2 text-xs font-medium text-[#E6EDF3]">
                      <span>{ctrl.label}</span>
                      <span className="rounded bg-[#161B22] border border-[#30363D] px-1.5 py-px text-[9px] font-bold uppercase text-[#8B949E]">
                        {ctrl.scope}
                      </span>
                    </span>
                    <span className="block text-[11px] text-[#8B949E]">
                      {ctrl.hint}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label={ctrl.label}
                    checked={enabled}
                    onChange={() => handlePermissionToggle(ctrl.key)}
                    className="liveos-switch mt-0.5"
                  />
                </label>
              );
            })}
          </div>
        </div>

        <BrowserExtensionCard />
        <DesktopAppSettingsCard />

        <details className="border-t border-[#30363D] pt-3">
          <summary className="text-xs font-medium text-[#8B949E] cursor-pointer hover:text-[#E6EDF3] select-none">
            {keyStatus?.configured
              ? "Gemini API Key Configuration (Optional Override)"
              : "Gemini API Key Setup (Required for Cloud Hybrid Features)"}
          </summary>
          <form
            onSubmit={handleSaveKey}
            aria-labelledby="gemini-key-label"
            className="space-y-3 mt-3"
          >
            <div className="flex flex-col gap-1.5">
              <label
                id="gemini-key-label"
                htmlFor="gemini-api-key"
                className={labelClass}
              >
                Google AI Studio API Key (encrypted via safeStorage)
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id="gemini-api-key"
                  name="geminiApiKey"
                  type={showKey ? "text" : "password"}
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder={
                    keyStatus?.configured
                      ? "Optional override (API key configured)"
                      : "AIza... paste your Gemini API key"
                  }
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-describedby="gemini-key-help"
                  className={`${inputClass} flex-1 min-w-[200px]`}
                />
                <button
                  type="button"
                  aria-pressed={showKey}
                  onClick={() => setShowKey((prev) => !prev)}
                  className={buttonSecondary}
                >
                  {showKey ? "Hide" : "Show"}
                </button>
                <button type="submit" className={buttonPrimary}>
                  Save Key
                </button>
                {keyStatus?.configured && keyStatus.source === "safeStorage" && (
                  <button
                    type="button"
                    onClick={handleClearKey}
                    className={buttonDanger}
                  >
                    Reset to Default
                  </button>
                )}
              </div>
              <p id="gemini-key-help" className="text-xs text-[#6E7681]">
                Active key source:{" "}
                <code className="text-[#E6EDF3]">{keyStatus?.source || "none"}</code>.
                Never exposed to the renderer.
              </p>
            </div>
          </form>
        </details>
      </section>

      {/* Pending Task-Match Proposals (2:13) */}
      <section className={`${cardClass} p-5 space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#BC8CFF]">
                <SparkleIcon className="w-3.5 h-3.5" />
                <span>TASK INTELLIGENCE</span>
              </span>
            </div>
            <h3 className="text-base font-semibold text-[#E6EDF3] mt-0.5">
              Pending Task-Match Proposals ({proposals.length})
            </h3>
            <p className="text-xs text-[#8B949E] mt-0.5">
              Gemini proposes matches via function calling—your goals never
              update until you confirm.
            </p>
          </div>
          <button
            type="button"
            onClick={refreshAll}
            className={buttonSecondary}
          >
            Refresh
          </button>
        </div>

        {proposals.length === 0 ? (
          <div className={`${subCardClass} px-4 py-5 text-sm text-[#8B949E]`}>
            No pending proposals. Click Group & Analyze on the Dashboard after
            logging sessions.
          </div>
        ) : (
          <div className="space-y-3">
            {proposals.map((p) => (
              <div
                key={p.id}
                className={`${subCardClass} p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4`}
              >
                <div className="space-y-1.5 min-w-0">
                  <p className="text-sm font-semibold text-[#E6EDF3] break-words">
                    Link {p.blockApps.join(", ") || "session"} →{" "}
                    <span className="text-[#58A6FF]">{p.taskTitle}</span>
                  </p>
                  <p className="text-xs text-[#8B949E] break-words">
                    {p.evidence}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <span className="rounded bg-[#111E2E] border border-[#294569] px-2 py-0.5 text-[11px] font-medium text-[#58A6FF]">
                      {Math.round(p.confidence * 100)}% confidence
                    </span>
                    <ModelBadge source={p.model} />
                  </div>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleResolveProposal(p.id, "accepted")}
                    className={buttonPrimary}
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => handleResolveProposal(p.id, "rejected")}
                    className={buttonDanger}
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Smart Day Plan & Weekly Review (2:20 & 2:23) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className={`${cardClass} p-5 space-y-4`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className={eyebrowClass}>PLANNING / SCHEDULE</p>
              <h3 className="text-base font-semibold text-[#E6EDF3] mt-1">
                Smart Day Plan
              </h3>
              <p className="text-xs text-[#8B949E] mt-0.5">
                Combines Goals, Constraints & Energy via Gemini.
              </p>
            </div>
            <button
              type="button"
              onClick={handleGeneratePlan}
              disabled={generatingPlan}
              className={buttonPrimary}
            >
              {generatingPlan ? "Planning..." : "Generate Day Plan"}
            </button>
          </div>

          {dayPlan && (
            <div className="space-y-3">
              <p className="text-sm text-[#E6EDF3]">{dayPlan.summary}</p>
              <div className="space-y-2.5">
                {dayPlan.blocks.map((b, idx) => (
                  <div
                    key={`${b.start_time}-${idx}`}
                    className={`${subCardClass} px-3.5 py-3 flex items-start justify-between gap-3`}
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#58A6FF]">
                        {b.start_time} – {b.end_time}
                      </p>
                      <p className="text-sm font-medium text-[#E6EDF3] mt-0.5 break-words">
                        {b.title}
                      </p>
                      <p className="text-xs text-[#8B949E] mt-0.5 break-words">
                        {b.reason}
                      </p>
                    </div>
                    <span className="rounded-md border border-[#30363D] bg-[#161B22] px-2 py-0.5 text-[11px] text-[#8B949E] shrink-0">
                      {b.energy_match}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className={`${cardClass} p-5 space-y-4`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className={eyebrowClass}>INSIGHTS / WEEKLY REVIEW</p>
              <h3 className="text-base font-semibold text-[#E6EDF3] mt-1">
                Weekly Review & Reality Check
              </h3>
              <p className="text-xs text-[#8B949E] mt-0.5">
                Compares declared Energy windows against actual tracked hours.
              </p>
            </div>
            <button
              type="button"
              onClick={handleGenerateReview}
              disabled={generatingReview}
              className={buttonPrimary}
            >
              {generatingReview ? "Reviewing..." : "Weekly Review"}
            </button>
          </div>

          {weeklyReview && (
            <div className="space-y-3.5 text-sm">
              <p className="font-semibold text-[#E6EDF3]">
                {weeklyReview.headline}
              </p>
              <div className={`${infoCardClass} p-3 text-xs text-[#E6EDF3]`}>
                {weeklyReview.energy_reality_check}
              </div>

              {weeklyReview.top_wins.length > 0 && (
                <div className={`${subCardClass} p-3.5 space-y-1.5`}>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold text-[#3FB950]">
                      01
                    </span>
                    <p className="text-xs font-semibold text-[#3FB950] uppercase tracking-wide">
                      Top Wins
                    </p>
                  </div>
                  <ul className="space-y-1 text-xs text-[#E6EDF3] list-disc pl-4">
                    {weeklyReview.top_wins.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {weeklyReview.distraction_patterns.length > 0 && (
                <div className={`${subCardClass} p-3.5 space-y-1.5`}>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold text-[#F85149]">
                      02
                    </span>
                    <p className="text-xs font-semibold text-[#F85149] uppercase tracking-wide">
                      Distraction Patterns
                    </p>
                  </div>
                  <ul className="space-y-1 text-xs text-[#8B949E] list-disc pl-4">
                    {weeklyReview.distraction_patterns.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                </div>
              )}

              {weeklyReview.next_week_adjustments.length > 0 && (
                <div className={`${subCardClass} p-3.5 space-y-1.5`}>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold text-[#58A6FF]">
                      03
                    </span>
                    <p className="text-xs font-semibold text-[#58A6FF] uppercase tracking-wide">
                      Next Adjustments
                    </p>
                  </div>
                  <ul className="space-y-1 text-xs text-[#E6EDF3] list-disc pl-4">
                    {weeklyReview.next_week_adjustments.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}

              <p className="text-[11px] text-[#6E7681] pt-2 border-t border-[#30363D]">
                LiveOS offers productivity suggestions, not medical or
                psychological advice.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* AI Privacy Ledger Table (2:17) */}
      <section className={`${cardClass} p-5 space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3
              id="privacy-ledger-caption"
              className="text-base font-semibold text-[#E6EDF3]"
            >
              Recent cloud calls
            </h3>
            <p className="text-xs text-[#8B949E] mt-0.5">
              Exact redacted payload sent to Google Gemini and what sensitive
              data was withheld locally.
            </p>
          </div>
          <span className="text-xs text-[#8B949E]">
            Showing {ledger.length} call{ledger.length === 1 ? "" : "s"}
          </span>
        </div>

        {ledger.length === 0 ? (
          <div className={`${subCardClass} px-4 py-5 text-sm text-[#8B949E]`}>
            Zero cloud calls logged yet.
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="privacy-ledger-caption"
            className="table-wrapper border border-[#30363D] rounded-xl bg-[#0D1117]"
          >
            <table className="ledger-table text-left text-xs">
              <caption className="sr-only">
                Audit log of redacted data sent to Google Gemini
              </caption>
              <thead>
                <tr className="border-b border-[#30363D] text-[#8B949E]">
                  <th scope="col" className="p-3 font-semibold">
                    When
                  </th>
                  <th scope="col" className="p-3 font-semibold">
                    Type / Model
                  </th>
                  <th scope="col" className="p-3 font-semibold">
                    Sent (Redacted)
                  </th>
                  <th scope="col" className="p-3 font-semibold">
                    Withheld
                  </th>
                  <th scope="col" className="p-3 font-semibold">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((entry) => (
                  <tr
                    key={entry.id}
                    className="border-b border-[#30363D]/70 align-top last:border-0"
                  >
                    <th
                      scope="row"
                      className="p-3 font-normal text-[#8B949E] whitespace-nowrap"
                    >
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </th>
                    <td className="p-3 text-[#E6EDF3] space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <ModelBadge source={entry.model} />
                      </div>
                      <span className="block text-[11px] text-[#8B949E]">
                        {entry.reason}
                      </span>
                    </td>
                    <td className="p-3 text-[#8B949E] max-w-xs break-words">
                      <details>
                        <summary className="cursor-pointer font-medium text-[#58A6FF] hover:underline select-none">
                          View payload
                        </summary>
                        <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-[#30363D] bg-[#0D1117] p-2.5 text-[11px] text-[#E6EDF3] overflow-x-auto">
                          {formatJsonPayload(entry.payloadSent)}
                        </pre>
                      </details>
                    </td>
                    <td className="p-3 text-[#8B949E] max-w-xs break-words">
                      {entry.withheldFields}
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center rounded px-2 py-0.5 text-[11px] font-medium ${
                          entry.status.toLowerCase().includes("ok") ||
                          entry.status.toLowerCase().includes("success")
                            ? "bg-[#1C4529]/60 text-[#3FB950]"
                            : "bg-[#21262D] text-[#8B949E]"
                        }`}
                      >
                        {entry.status} ({entry.latencyMs}ms)
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
