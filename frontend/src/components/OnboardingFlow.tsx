import { useState } from "react";
import type { KeyStatus, LiveOSPermissions } from "../types/liveOS";
import BrowserExtensionCard from "./BrowserExtensionCard";
import { LogoIcon, ShieldIcon, SparkleIcon, TargetIcon } from "./FigmaPrimitives";
import { buttonPrimary, buttonSecondary, cardClass, eyebrowClass, infoCardClass } from "./ui";

type Props = {
  initialStatus: KeyStatus;
  onComplete: (nextStatus: KeyStatus) => void;
};

const DEFAULT_PERMISSIONS: LiveOSPermissions = {
  activityTracking: true,
  browserBridge: true,
  focusNotifications: true,
  floatingWidget: true,
  cloudClassification: true,
  cloudTaskMatching: true,
  cloudWeeklySummary: true,
  cloudPlanning: true,
  cloudCalendarSync: true,
};

const CLOUD_TOGGLES: {
  key: keyof Pick<
    LiveOSPermissions,
    | "cloudClassification"
    | "cloudTaskMatching"
    | "cloudWeeklySummary"
    | "cloudPlanning"
    | "cloudCalendarSync"
  >;
  label: string;
  description: string;
}[] = [
  {
    key: "cloudClassification",
    label: "Activity classification",
    description: "Disambiguate unknown titles when rules & Gemini Nano miss.",
  },
  {
    key: "cloudTaskMatching",
    label: "Task matching",
    description: "Propose linking grouped blocks to active goals.",
  },
  {
    key: "cloudWeeklySummary",
    label: "Weekly summaries",
    description: "Compare energy windows vs actual weekly focus patterns.",
  },
  {
    key: "cloudPlanning",
    label: "Planning suggestions",
    description: "Generate step breakdowns and daily focus schedules.",
  },
  {
    key: "cloudCalendarSync",
    label: "Read-only calendar sync",
    description: "Pull busy meetings from Google Calendar or HTTPS .ics feeds into Constraints.",
  },
];

const DEVICE_PERMISSIONS: {
  key: keyof Pick<
    LiveOSPermissions,
    | "activityTracking"
    | "browserBridge"
    | "focusNotifications"
    | "floatingWidget"
  >;
  label: string;
  description: string;
}[] = [
  {
    key: "activityTracking",
    label: "Desktop window & app tracking",
    description:
      "Read only the active foreground app name and cleaned window title every 3 seconds. Required for Dashboard Timeline & KPIs.",
  },
  {
    key: "browserBridge",
    label: "Chrome / Edge / Brave tab bridge",
    description:
      "Receive active tab domain and cleaned title over local loopback WebSocket (127.0.0.1:32145). Never scans background tabs.",
  },
  {
    key: "focusNotifications",
    label: "Focus Guard alerts",
    description:
      "Show calm OS notifications when you drift off a pinned goal longer than your threshold.",
  },
  {
    key: "floatingWidget",
    label: "Floating AssistiveTouch Orb",
    description:
      "Keep a small movable LiveOS orb on top of other windows to check what is active right now and open the app with one click.",
  },
];

export default function OnboardingFlow({ initialStatus, onComplete }: Props) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [permissions, setPermissions] = useState<LiveOSPermissions>({
    ...DEFAULT_PERMISSIONS,
    ...(initialStatus.permissions || {}),
  });
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const anyCloudEnabled =
    permissions.cloudClassification ||
    permissions.cloudTaskMatching ||
    permissions.cloudWeeklySummary ||
    permissions.cloudPlanning ||
    permissions.cloudCalendarSync;

  function togglePermission(key: keyof LiveOSPermissions) {
    setPermissions((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  }

  async function handleFinish() {
    setSaving(true);
    setSubmitError(null);
    const desiredMode = anyCloudEnabled ? "hybrid" : "local_only";

    try {
      if (typeof window.liveOS?.completeOnboarding === "function") {
        const next = await window.liveOS.completeOnboarding({
          aiMode: desiredMode,
          permissions,
        });
        onComplete({
          ...next,
          onboardingCompleted: true,
        });
        return;
      }

      if (typeof window.liveOS?.saveAiSettings === "function") {
        const next = await window.liveOS.saveAiSettings({
          aiMode: desiredMode,
          permissions,
          onboardingCompleted: true,
        });
        onComplete({
          ...next,
          aiMode: desiredMode,
          permissions,
          onboardingCompleted: true,
        });
        return;
      }

      onComplete({
        ...initialStatus,
        aiMode: desiredMode,
        permissions,
        onboardingCompleted: true,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not save onboarding state.";
      // Handle Vite HMR running against an older Electron main process before restart
      if (message.includes("No handler registered")) {
        onComplete({
          ...initialStatus,
          aiMode: desiredMode,
          permissions,
          onboardingCompleted: true,
        });
        return;
      }
      setSubmitError(message);
    } finally {
      setSaving(false);
    }
  }

  const headerMeta = {
    1: {
      eyebrow: "LIVEOS SETUP  /  01 OF 4",
      title: "What LiveOS sees",
      subtitle: "Just enough context to understand how you spend your time.",
      icon: <ShieldIcon className="w-5 h-5 text-[#58A6FF]" />,
    },
    2: {
      eyebrow: "LIVEOS SETUP  /  02 OF 4",
      title: "What LiveOS never sees",
      subtitle: "Built privacy-first so sensitive data never leaves your device.",
      icon: <LogoIcon className="w-5 h-5 text-[#58A6FF]" />,
    },
    3: {
      eyebrow: "LIVEOS SETUP  /  03 OF 4",
      title: "Where your data lives",
      subtitle: "Your activity stays on your device unless you choose to share it.",
      icon: <SparkleIcon className="w-5 h-5 text-[#58A6FF]" />,
    },
    4: {
      eyebrow: "LIVEOS SETUP  /  04 OF 4",
      title: "Device permissions",
      subtitle:
        "Grant the local permissions LiveOS needs to monitor active focus. You can change these anytime.",
      icon: <TargetIcon className="w-5 h-5 text-[#58A6FF]" />,
    },
  }[step];

  return (
    <div className="min-h-screen bg-[#0D1117] text-[#E6EDF3] flex items-center justify-center p-6 md:p-10">
      <div className="w-full max-w-3xl space-y-6">
        {/* Figma Onboarding Header */}
        <header className="space-y-3">
          <div className="w-11 h-11 rounded-full border border-[#294569] bg-[#111E2E] flex items-center justify-center">
            {headerMeta.icon}
          </div>
          <div className="space-y-1">
            <p className={eyebrowClass}>{headerMeta.eyebrow}</p>
            <h1 className="text-[28px] md:text-[32px] font-bold tracking-[-0.02em] text-[#E6EDF3]">
              {headerMeta.title}
            </h1>
            <p className="text-sm text-[#8B949E]">{headerMeta.subtitle}</p>
          </div>
        </header>

        {/* Step 1: What LiveOS sees (Figma 2:2) */}
        {step === 1 && (
          <section className={`${cardClass} p-6 space-y-4`}>
            <ul className="space-y-3.5 text-sm text-[#E6EDF3]">
              {[
                "The app you’re using",
                "Its window title (cleaned)",
                "The website domain in your browser",
              ].map((line) => (
                <li key={line} className="flex items-center gap-3">
                  <span className="w-6 h-6 rounded-full bg-[#1C4529] border border-[#3FB950]/40 text-[#3FB950] text-xs font-bold flex items-center justify-center shrink-0">
                    ✓
                  </span>
                  <span className="font-medium">{line}</span>
                </li>
              ))}
            </ul>
            <div className="border-t border-[#30363D] pt-3.5">
              <p className="text-sm text-[#8B949E]">Nothing else.</p>
            </div>
          </section>
        )}

        {/* Step 2: What LiveOS never sees */}
        {step === 2 && (
          <section className={`${cardClass} p-6 space-y-4`}>
            <ul className="space-y-3.5 text-sm text-[#E6EDF3]">
              {[
                "Keystrokes, passwords, or form contents",
                "Full webpage text or incognito / private browsing tabs",
                "Background minimized apps you aren’t actively focused on",
                "Password managers, vaults, and banking windows (auto-masked)",
                "Local directory paths, emails, or URL query strings before Gemini calls",
              ].map((line) => (
                <li key={line} className="flex items-center gap-3">
                  <span className="w-6 h-6 rounded-full bg-[#562527]/75 border border-[#F85149]/35 text-[#F85149] text-xs font-bold flex items-center justify-center shrink-0">
                    ×
                  </span>
                  <span className="font-medium">{line}</span>
                </li>
              ))}
            </ul>
            <div className="border-t border-[#30363D] pt-3.5">
              <p className="text-sm text-[#8B949E]">
                Everything stays in your local SQLite database unless you enable
                optional Gemini features in the next step.
              </p>
            </div>
          </section>
        )}

        {/* Step 3: Where your data lives + Cloud toggles (Figma 2:6) */}
        {step === 3 && (
          <div className="space-y-4">
            <section
              className={`${cardClass} grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#30363D] overflow-hidden`}
            >
              <div className="p-6 space-y-4">
                <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#3FB950]">
                  LOCAL (always)
                </p>
                <ul className="space-y-3 text-sm text-[#E6EDF3]">
                  {[
                    "Raw activity history",
                    "Cleaned window titles",
                    "Full website URLs and paths",
                    "Goals, tasks, and notes",
                  ].map((item) => (
                    <li key={item} className="flex items-center gap-3">
                      <span className="w-5 h-5 rounded-full bg-[#1C4529] border border-[#3FB950]/40 text-[#3FB950] text-[11px] font-bold flex items-center justify-center shrink-0">
                        ✓
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="p-6 space-y-4">
                <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#58A6FF]">
                  CLOUD (you choose)
                </p>
                <div className="space-y-3.5">
                  {CLOUD_TOGGLES.map((item) => (
                    <label
                      key={item.key}
                      className="flex items-start justify-between gap-3 cursor-pointer"
                    >
                      <span className="space-y-0.5">
                        <span className="block text-sm font-medium text-[#E6EDF3]">
                          {item.label}
                        </span>
                        <span className="block text-xs text-[#8B949E]">
                          {item.description}
                        </span>
                      </span>
                      <input
                        type="checkbox"
                        role="switch"
                        aria-label={item.label}
                        checked={permissions[item.key]}
                        onChange={() => togglePermission(item.key)}
                        className="liveos-switch mt-0.5"
                      />
                    </label>
                  ))}
                </div>
              </div>
            </section>

            <div className="border-l-2 border-[#58A6FF] bg-[#58A6FF]/[0.09] rounded-r-lg px-4 py-3 flex items-start gap-2.5 text-xs text-[#E6EDF3]">
              <span className="text-[#58A6FF] font-bold text-sm leading-tight">
                ⓘ
              </span>
              <span>
                LiveOS redacts personal names, email addresses, and file paths
                before sending permitted activity to Gemini.
              </span>
            </div>
          </div>
        )}

        {/* Step 4: Device permissions & Launch */}
        {step === 4 && (
          <div className="space-y-4">
            <section className={`${cardClass} divide-y divide-[#30363D]`}>
              {DEVICE_PERMISSIONS.map((perm) => (
                <label
                  key={perm.key}
                  className="p-5 flex items-start justify-between gap-4 cursor-pointer"
                >
                  <span className="space-y-1">
                    <span className="block text-sm font-semibold text-[#E6EDF3]">
                      {perm.label}
                    </span>
                    <span className="block text-xs text-[#8B949E] leading-relaxed">
                      {perm.description}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label={perm.label}
                    checked={permissions[perm.key]}
                    onChange={() => togglePermission(perm.key)}
                    className="liveos-switch mt-0.5"
                  />
                </label>
              ))}
            </section>

            <div className={`${infoCardClass} p-4 flex flex-wrap items-center justify-between gap-3 text-xs`}>
              <div className="space-y-0.5">
                <p className="font-semibold text-[#E6EDF3]">
                  {anyCloudEnabled
                    ? "Hybrid Google AI Mode Selected"
                    : "Strict Local Mode Selected"}
                </p>
                <p className="text-[#8B949E]">
                  {anyCloudEnabled
                    ? "Local rules + 24h signature cache + Gemini Nano handle routine work; only permitted tasks use redacted Gemini."
                    : "Zero cloud requests will leave this computer. Only local rules, cache, and Gemini Nano will run."}
                </p>
              </div>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] ${
                  anyCloudEnabled
                    ? "border-[#58A6FF]/40 bg-[#111E2E] text-[#58A6FF]"
                    : "border-[#3FB950]/40 bg-[#1C4529]/60 text-[#3FB950]"
                }`}
              >
                {anyCloudEnabled ? "HYBRID" : "LOCAL ONLY"}
              </span>
            </div>

            <BrowserExtensionCard compact />
          </div>
        )}

        {/* Onboarding Footer matching Figma */}
        {submitError && (
          <p
            role="alert"
            className="rounded-lg border border-[#F85149]/35 bg-[#562527]/50 px-3.5 py-2.5 text-xs text-[#F85149]"
          >
            {submitError}
          </p>
        )}
        <footer className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <div className="flex items-center gap-2.5">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((prev) => (prev - 1) as 1 | 2 | 3 | 4)}
                className={buttonSecondary}
              >
                ← Back
              </button>
            )}
            {step < 4 ? (
              <button
                type="button"
                onClick={() => setStep((prev) => (prev + 1) as 1 | 2 | 3 | 4)}
                className={buttonPrimary}
              >
                Continue →
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={handleFinish}
                className={buttonPrimary}
              >
                {saving ? "Starting LiveOS..." : "Finish & Open LiveOS →"}
              </button>
            )}
          </div>

          <div
            className="flex items-center gap-2"
            aria-label={`Step ${step} of 4`}
          >
            {([1, 2, 3, 4] as const).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setStep(n)}
                aria-label={`Go to setup step ${n}`}
                className={`w-2.5 h-2.5 rounded-full transition-colors ${
                  step === n
                    ? "bg-[#58A6FF]"
                    : n < step
                      ? "bg-[#58A6FF]/45"
                      : "bg-[#30363D]"
                }`}
              />
            ))}
          </div>
        </footer>
      </div>
    </div>
  );
}
