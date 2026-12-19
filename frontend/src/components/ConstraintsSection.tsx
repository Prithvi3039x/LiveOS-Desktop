import { useEffect, useState } from "react";
import type { CalendarSyncStatus } from "../types/liveOS";
import type { Constraint, ConstraintInput } from "../types/planning";
import { ClockLimitIcon, ShieldIcon } from "./FigmaPrimitives";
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

const SUGGESTIONS: Array<{
  label: string;
  startTime?: string;
  endTime?: string;
  isAllDay?: boolean;
  recurring?: boolean;
  notes?: string;
}> = [
  {
    label: "College Classes",
    startTime: "10:00",
    endTime: "17:00",
    recurring: true,
  },
  {
    label: "Work Shift",
    startTime: "09:00",
    endTime: "17:00",
    recurring: true,
  },
  {
    label: "Gym / Workout",
    startTime: "18:00",
    endTime: "19:30",
    recurring: true,
  },
  {
    label: "Team Meetings",
    startTime: "14:00",
    endTime: "15:30",
    recurring: false,
  },
  {
    label: "Exam / Focus Day",
    isAllDay: true,
    recurring: false,
    notes: "Blocked for exam prep — no extra tasks",
  },
  {
    label: "Day Off / Vacation",
    isAllDay: true,
    recurring: false,
    notes: "Unavailable for scheduled work",
  },
];

const emptyForm: ConstraintInput = {
  label: "",
  startTime: "09:00",
  endTime: "10:00",
  notes: "",
  eventDate: null,
};

function parseTimeToMinutes(value?: string | null): number | null {
  if (!value || !/^\d{2}:\d{2}$/.test(value)) return null;
  const [hh, mm] = value.split(":").map(Number);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function addMinutesToTime(startTime: string, deltaMinutes: number): string {
  const base = parseTimeToMinutes(startTime) ?? 9 * 60;
  const clamped = Math.min(23 * 60 + 59, Math.max(0, base + deltaMinutes));
  const hh = String(Math.floor(clamped / 60)).padStart(2, "0");
  const mm = String(clamped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

function formatDurationBadge(
  startTime?: string | null,
  endTime?: string | null
): string | null {
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  if (start === null || end === null || end <= start) return null;
  const diff = end - start;
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins}m`;
}

function getTodayDateKey() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function getTomorrowDateKey() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function formatEventDateLabel(
  eventDate: string | null | undefined,
  todayKey: string,
  tomorrowKey: string
) {
  if (!eventDate) return null;
  if (eventDate === todayKey) return "Today";
  if (eventDate === tomorrowKey) return "Tomorrow";
  const parsed = new Date(`${eventDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return eventDate;
  return parsed.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function getSourceBadge(source?: string) {
  if (source === "gcal_oauth") {
    return {
      text: "Google Calendar",
      cls: "border-[#58A6FF]/40 bg-[#111E2E] text-[#58A6FF]",
    };
  }
  if (source === "gcal_ics") {
    return {
      text: "iCal Feed",
      cls: "border-[#3FB950]/40 bg-[#1C4529]/60 text-[#3FB950]",
    };
  }
  if (source === "ics_file") {
    return {
      text: "Imported .ics",
      cls: "border-[#BC8CFF]/40 bg-[#2C1E3D]/70 text-[#BC8CFF]",
    };
  }
  return null;
}

export default function ConstraintsSection() {
  const [constraints, setConstraints] = useState<Constraint[]>([]);
  const [calStatus, setCalStatus] = useState<CalendarSyncStatus | null>(null);
  const [form, setForm] = useState<ConstraintInput>(emptyForm);
  const [isAllDay, setIsAllDay] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [filterMode, setFilterMode] = useState<
    "all" | "manual" | "today" | "calendar"
  >("all");
  const [syncMethodTab, setSyncMethodTab] = useState<"oauth" | "ics">("oauth");
  const [icsUrlInput, setIcsUrlInput] = useState("");
  const [clientIdInput, setClientIdInput] = useState("");
  const [clientSecretInput, setClientSecretInput] = useState("");
  const [showOAuthSetup, setShowOAuthSetup] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  async function load() {
    const [data, status] = await Promise.all([
      window.liveOS.getConstraints(),
      window.liveOS.getCalendarStatus?.() ?? Promise.resolve(null),
    ]);
    setConstraints(data);
    if (status) {
      setCalStatus(status);
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      window.liveOS.getConstraints(),
      window.liveOS.getCalendarStatus?.() ?? Promise.resolve(null),
    ]).then(([data, status]) => {
      if (!active) return;
      setConstraints(data);
      if (status) {
        setCalStatus(status);
        if (status.provider === "ics_url" || status.provider === "ics_file") {
          setSyncMethodTab("ics");
        }
      }
    });

    const unsub = window.liveOS.onConstraintsUpdated?.((res) => {
      if (!active) return;
      if (Array.isArray(res?.constraints)) {
        setConstraints(res.constraints);
      }
      if (res?.status) {
        setCalStatus(res.status);
        if (!res.ok && res.status.lastSyncError) {
          setSyncNotice(null);
        }
      }
    });

    return () => {
      active = false;
      unsub?.();
    };
  }, []);

  function openNewForm() {
    setForm(emptyForm);
    setIsAllDay(false);
    setFormError(null);
    setEditingId(null);
    setShowForm(true);
  }

  function applySuggestion(suggestion: (typeof SUGGESTIONS)[number]) {
    const allDay = Boolean(suggestion.isAllDay);
    setForm({
      label: suggestion.label,
      startTime: allDay ? "" : (suggestion.startTime ?? "09:00"),
      endTime: allDay ? "" : (suggestion.endTime ?? "10:00"),
      notes: suggestion.notes ?? "",
      eventDate: suggestion.recurring === false ? getTodayDateKey() : null,
    });
    setIsAllDay(allDay);
    setFormError(null);
    setEditingId(null);
    setShowForm(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.label.trim()) {
      setFormError("Enter a label for this commitment.");
      return;
    }

    if (!isAllDay) {
      if (!form.startTime || !form.endTime) {
        setFormError(
          "Select both start and end times, or switch to All Day."
        );
        return;
      }
      const startMins = parseTimeToMinutes(form.startTime);
      const endMins = parseTimeToMinutes(form.endTime);
      if (startMins !== null && endMins !== null && endMins <= startMins) {
        setFormError("End time must be later than start time.");
        return;
      }
    }

    setFormError(null);
    const payload: ConstraintInput = {
      label: form.label.trim(),
      startTime: isAllDay ? null : form.startTime || null,
      endTime: isAllDay ? null : form.endTime || null,
      notes: form.notes?.trim() ? form.notes.trim() : null,
      eventDate: form.eventDate || null,
    };

    if (editingId) {
      await window.liveOS.updateConstraint(editingId, payload);
    } else {
      await window.liveOS.createConstraint(payload);
    }

    setForm(emptyForm);
    setIsAllDay(false);
    setEditingId(null);
    setShowForm(false);
    load();
  }

  function startEdit(constraint: Constraint) {
    const allDay = !constraint.startTime && !constraint.endTime;
    setEditingId(constraint.id);
    setForm({
      label: constraint.label,
      startTime: constraint.startTime ?? "",
      endTime: constraint.endTime ?? "",
      notes: constraint.notes ?? "",
      eventDate: constraint.eventDate ?? null,
    });
    setIsAllDay(allDay);
    setFormError(null);
    setShowForm(true);
  }

  async function handleDelete(id: number) {
    await window.liveOS.deleteConstraint(id);
    if (editingId === id) {
      setEditingId(null);
      setForm(emptyForm);
      setIsAllDay(false);
      setShowForm(false);
    }
    load();
  }

  async function handleConnectGoogle() {
    if (syncBusy) return;
    setSyncBusy(true);
    setSyncNotice(null);
    try {
      const res = await window.liveOS.connectGoogleCalendar?.();
      if (res?.status) setCalStatus(res.status);
      if (Array.isArray(res?.constraints)) setConstraints(res.constraints);
      if (res?.ok) {
        setSyncNotice({
          ok: true,
          message: `Connected Google Calendar and synced ${res.syncedCount ?? 0} busy slot${res.syncedCount === 1 ? "" : "s"} for the next 7 days.`,
        });
      } else {
        setSyncNotice({
          ok: false,
          message: res?.error || "Could not connect Google Calendar.",
        });
      }
    } catch (err) {
      setSyncNotice({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : "Could not connect Google Calendar.",
      });
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleSaveOAuthClient(e: React.FormEvent) {
    e.preventDefault();
    if (!clientIdInput.trim() || syncBusy) return;
    setSyncBusy(true);
    setSyncNotice(null);
    try {
      const status = await window.liveOS.saveGoogleCalendarClient?.({
        clientId: clientIdInput.trim(),
        clientSecret: clientSecretInput.trim(),
      });
      if (status) setCalStatus(status);
      setClientIdInput("");
      setClientSecretInput("");
      setShowOAuthSetup(false);
      setSyncNotice({
        ok: true,
        message:
          "Google OAuth Desktop Client ID saved locally in OS keychain encryption. Click Connect Google Calendar to sign in.",
      });
    } catch (err) {
      setSyncNotice({
        ok: false,
        message:
          err instanceof Error ? err.message : "Could not save Client ID.",
      });
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleSyncNow() {
    if (syncBusy) return;
    setSyncBusy(true);
    setSyncNotice(null);
    try {
      const res = await window.liveOS.syncCalendarNow?.();
      if (res?.status) setCalStatus(res.status);
      if (Array.isArray(res?.constraints)) setConstraints(res.constraints);
      if (res?.ok) {
        setSyncNotice({
          ok: true,
          message: `Synced ${res.syncedCount ?? 0} busy slot${res.syncedCount === 1 ? "" : "s"} into Constraints.`,
        });
      } else {
        setSyncNotice({
          ok: false,
          message: res?.error || "Calendar sync failed.",
        });
      }
    } catch (err) {
      setSyncNotice({
        ok: false,
        message: err instanceof Error ? err.message : "Calendar sync failed.",
      });
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleToggleCalendarSelection(calendarId: string) {
    if (!calStatus || syncBusy) return;
    const current = calStatus.selectedCalendarIds || ["primary"];
    const exists = current.includes(calendarId);
    const next = exists
      ? current.filter((id) => id !== calendarId)
      : [...current, calendarId];
    if (next.length === 0) return;

    setSyncBusy(true);
    setSyncNotice(null);
    try {
      const res = await window.liveOS.setSelectedCalendars?.(next);
      if (res?.status) setCalStatus(res.status);
      if (Array.isArray(res?.constraints)) setConstraints(res.constraints);
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleSaveIcsUrl(e: React.FormEvent) {
    e.preventDefault();
    if (!icsUrlInput.trim() || syncBusy) return;
    setSyncBusy(true);
    setSyncNotice(null);
    try {
      const res = await window.liveOS.saveCalendarIcsUrl?.(icsUrlInput.trim());
      if (res?.status) setCalStatus(res.status);
      if (Array.isArray(res?.constraints)) setConstraints(res.constraints);
      if (res?.ok) {
        setIcsUrlInput("");
        setSyncNotice({
          ok: true,
          message: `Saved encrypted HTTPS feed and synced ${res.syncedCount ?? 0} busy slot${res.syncedCount === 1 ? "" : "s"}.`,
        });
      } else {
        setSyncNotice({
          ok: false,
          message: res?.error || "Could not sync iCal feed.",
        });
      }
    } catch (err) {
      setSyncNotice({
        ok: false,
        message: err instanceof Error ? err.message : "Could not sync feed.",
      });
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleImportIcsFile() {
    if (syncBusy) return;
    setSyncBusy(true);
    setSyncNotice(null);
    try {
      const res = await window.liveOS.importCalendarIcsFile?.();
      if (res?.canceled) return;
      if (res?.status) setCalStatus(res.status);
      if (Array.isArray(res?.constraints)) setConstraints(res.constraints);
      if (res?.ok) {
        setSyncNotice({
          ok: true,
          message: `Imported ${res.syncedCount ?? 0} busy slot${res.syncedCount === 1 ? "" : "s"} offline from .ics file.`,
        });
      } else {
        setSyncNotice({
          ok: false,
          message: res?.error || "Could not import .ics file.",
        });
      }
    } catch (err) {
      setSyncNotice({
        ok: false,
        message:
          err instanceof Error ? err.message : "Could not import .ics file.",
      });
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleToggleAutoSync() {
    if (!calStatus) return;
    const status = await window.liveOS.setCalendarSyncPreferences?.({
      autoSyncEnabled: !calStatus.autoSyncEnabled,
    });
    if (status) setCalStatus(status);
  }

  async function handleDisconnect() {
    if (syncBusy) return;
    setSyncBusy(true);
    setSyncNotice(null);
    try {
      const res = await window.liveOS.disconnectCalendar?.({
        clearEvents: true,
      });
      if (res?.status) setCalStatus(res.status);
      if (Array.isArray(res?.constraints)) setConstraints(res.constraints);
      setSyncNotice({
        ok: true,
        message:
          "Disconnected read-only calendar sync and cleared imported calendar slots (manual constraints preserved).",
      });
    } finally {
      setSyncBusy(false);
    }
  }

  function formatTimeRange(c: Constraint) {
    if (c.startTime && c.endTime) return `${c.startTime} – ${c.endTime}`;
    if (c.startTime) return `from ${c.startTime}`;
    if (c.endTime) return `until ${c.endTime}`;
    return null;
  }

  const todayKey = getTodayDateKey();
  const tomorrowKey = getTomorrowDateKey();
  const filteredConstraints = constraints.filter((c) => {
    const isSynced = Boolean(c.source && c.source !== "manual");
    if (filterMode === "manual") return !isSynced;
    if (filterMode === "calendar") return isSynced;
    if (filterMode === "today") return !c.eventDate || c.eventDate === todayKey;
    return true;
  });

  const isConnected = calStatus && calStatus.provider !== "none";
  const syncedCountTotal = constraints.filter(
    (c) => c.source && c.source !== "manual"
  ).length;
  const manualCountTotal = constraints.length - syncedCountTotal;
  const draftDuration = !isAllDay
    ? formatDurationBadge(form.startTime, form.endTime)
    : "All day";

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className={eyebrowClass}>PLANNING / SCHEDULE CONSTRAINTS</p>
          <h2 className={`${pageTitleClass} mt-1`}>Constraints</h2>
          <p className={pageSubtitleClass}>
            Fixed commitments and synced calendar meetings that block Guided
            Planner scheduling.
          </p>
        </div>
        <button
          type="button"
          className={buttonPrimary}
          onClick={openNewForm}
        >
          + Add Constraint
        </button>
      </header>

      {showForm && (
        <form onSubmit={handleSubmit} className={`${cardClass} p-5 space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[#E6EDF3]">
                {editingId ? "Edit Constraint" : "New Constraint"}
              </h3>
              <p className="text-xs text-[#8B949E]">
                Guided Planner routes work around these blocked times.
              </p>
            </div>
            {!editingId && (
              <div className="flex flex-wrap items-center gap-1.5">
                {SUGGESTIONS.slice(0, 4).map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => applySuggestion(s)}
                    className="rounded-md border border-[#30363D] bg-[#0D1117] px-2.5 py-1 text-[11px] font-medium text-[#8B949E] hover:text-[#E6EDF3] hover:border-[#58A6FF]/50 transition-colors"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label htmlFor="constraint-label" className={labelClass}>
                Commitment Name
              </label>
              <input
                id="constraint-label"
                autoFocus
                className={inputClass}
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
                placeholder="e.g., CS Lecture, Gym session, Team standup"
                required
              />
            </div>

            {/* Schedule Type: Daily Recurring vs Specific Date */}
            <div className="space-y-2">
              <span className={labelClass}>Schedule</span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setForm({ ...form, eventDate: null })}
                  className={
                    !form.eventDate
                      ? `${buttonPrimary} py-1.5 px-3 text-xs`
                      : `${buttonSecondary} py-1.5 px-3 text-xs`
                  }
                >
                  Every day
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setForm({ ...form, eventDate: form.eventDate || todayKey })
                  }
                  className={
                    form.eventDate
                      ? `${buttonPrimary} py-1.5 px-3 text-xs`
                      : `${buttonSecondary} py-1.5 px-3 text-xs`
                  }
                >
                  Specific date
                </button>
              </div>
              {form.eventDate && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, eventDate: todayKey })}
                    className={
                      form.eventDate === todayKey
                        ? "rounded-md border border-[#58A6FF]/60 bg-[#111E2E] px-2.5 py-1 text-xs font-medium text-[#58A6FF]"
                        : "rounded-md border border-[#30363D] bg-[#0D1117] px-2.5 py-1 text-xs text-[#8B949E] hover:text-[#E6EDF3]"
                    }
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, eventDate: tomorrowKey })}
                    className={
                      form.eventDate === tomorrowKey
                        ? "rounded-md border border-[#58A6FF]/60 bg-[#111E2E] px-2.5 py-1 text-xs font-medium text-[#58A6FF]"
                        : "rounded-md border border-[#30363D] bg-[#0D1117] px-2.5 py-1 text-xs text-[#8B949E] hover:text-[#E6EDF3]"
                    }
                  >
                    Tomorrow
                  </button>
                  <input
                    type="date"
                    aria-label="Specific constraint date"
                    className={`${inputClass} w-auto py-1 text-xs`}
                    value={form.eventDate}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        eventDate: e.target.value || todayKey,
                      })
                    }
                  />
                </div>
              )}
            </div>

            {/* Block Mode: Time Window vs All Day */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className={labelClass}>Duration</span>
                {draftDuration && (
                  <span className="text-[11px] font-medium text-[#58A6FF]">
                    {draftDuration}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsAllDay(false);
                    setForm((prev) => ({
                      ...prev,
                      startTime: prev.startTime || "09:00",
                      endTime: prev.endTime || "10:00",
                    }));
                  }}
                  className={
                    !isAllDay
                      ? `${buttonPrimary} py-1.5 px-3 text-xs`
                      : `${buttonSecondary} py-1.5 px-3 text-xs`
                  }
                >
                  Time window
                </button>
                <button
                  type="button"
                  onClick={() => setIsAllDay(true)}
                  className={
                    isAllDay
                      ? `${buttonPrimary} py-1.5 px-3 text-xs`
                      : `${buttonSecondary} py-1.5 px-3 text-xs`
                  }
                >
                  All day
                </button>
              </div>
            </div>

            {!isAllDay && (
              <>
                <div>
                  <label htmlFor="constraint-start" className={labelClass}>
                    Start time
                  </label>
                  <input
                    id="constraint-start"
                    type="time"
                    className={inputClass}
                    value={form.startTime ?? ""}
                    onChange={(e) =>
                      setForm({ ...form, startTime: e.target.value })
                    }
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="constraint-end" className={`${labelClass} mb-0`}>
                      End time
                    </label>
                    <div className="flex gap-1">
                      {[
                        { label: "+30m", mins: 30 },
                        { label: "+1h", mins: 60 },
                        { label: "+2h", mins: 120 },
                        { label: "+3h", mins: 180 },
                      ].map((chip) => (
                        <button
                          key={chip.label}
                          type="button"
                          onClick={() => {
                            const base = form.startTime || "09:00";
                            setForm({
                              ...form,
                              startTime: base,
                              endTime: addMinutesToTime(base, chip.mins),
                            });
                          }}
                          className="rounded border border-[#30363D] bg-[#0D1117] px-1.5 py-0.5 text-[10px] font-medium text-[#8B949E] hover:text-[#E6EDF3] hover:border-[#58A6FF]/50"
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    id="constraint-end"
                    type="time"
                    className={inputClass}
                    value={form.endTime ?? ""}
                    onChange={(e) =>
                      setForm({ ...form, endTime: e.target.value })
                    }
                  />
                </div>
              </>
            )}

            <div className="md:col-span-2">
              <label htmlFor="constraint-notes" className={labelClass}>
                Notes (optional)
              </label>
              <input
                id="constraint-notes"
                className={inputClass}
                value={form.notes ?? ""}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Room number, prep notes, or flexibility"
              />
            </div>
          </div>

          {formError && (
            <p
              role="alert"
              className="text-xs rounded-lg border border-[#F85149]/45 bg-[#49191B]/55 px-3 py-2 text-[#F85149]"
            >
              {formError}
            </p>
          )}

          <div className="flex gap-2">
            <button type="submit" className={buttonPrimary}>
              {editingId ? "Save Changes" : "Add Constraint"}
            </button>
            <button
              type="button"
              className={buttonSecondary}
              onClick={() => {
                setShowForm(false);
                setFormError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Read-Only Calendar Sync Card */}
      <section className={`${infoCardClass} p-5 space-y-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <ClockLimitIcon className="w-4 h-4 text-[#58A6FF] shrink-0" />
              <h3 className="text-base font-semibold text-[#E6EDF3]">
                Read-Only Calendar Sync
              </h3>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] ${
                  isConnected
                    ? "border-[#3FB950]/40 bg-[#1C4529]/75 text-[#3FB950]"
                    : "border-[#30363D] bg-[#161B22] text-[#8B949E]"
                }`}
              >
                {calStatus?.provider === "google_oauth"
                  ? "Google OAuth Active"
                  : calStatus?.provider === "ics_url"
                    ? "iCal Feed Active"
                    : calStatus?.provider === "ics_file"
                      ? "Imported .ics"
                      : "Not Connected"}
              </span>
            </div>
            <p className="text-xs text-[#8B949E]">
              Pulls busy slots for the next 7 days strictly read-only into
              Constraints. Never modifies your calendar or touches manual
              commitments.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isConnected && calStatus.provider !== "ics_file" && (
              <button
                type="button"
                disabled={syncBusy}
                onClick={handleSyncNow}
                className={buttonSecondary}
              >
                {syncBusy ? "Syncing..." : "Sync Now"}
              </button>
            )}
            {isConnected && (
              <button
                type="button"
                disabled={syncBusy}
                onClick={handleDisconnect}
                className={buttonDanger}
              >
                Disconnect
              </button>
            )}
          </div>
        </div>

        {/* Status Bar */}
        {isConnected && calStatus && (
          <div className={`${subCardClass} px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs`}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#8B949E]">
              {calStatus.accountEmail && (
                <span>
                  Account:{" "}
                  <strong className="text-[#E6EDF3]">
                    {calStatus.accountEmail}
                  </strong>
                </span>
              )}
              <span>
                Synced slots:{" "}
                <strong className="text-[#E6EDF3] tabular-nums">
                  {syncedCountTotal}
                </strong>
              </span>
              {calStatus.lastSyncAt && (
                <span>
                  Last sync:{" "}
                  <strong className="text-[#E6EDF3]">
                    {new Date(calStatus.lastSyncAt).toLocaleTimeString([], {
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </strong>
                </span>
              )}
            </div>

            {calStatus.provider !== "ics_file" && (
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-[#8B949E]">
                <span>Auto-sync ({calStatus.syncIntervalMinutes}m)</span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label="Enable automatic calendar sync"
                  checked={calStatus.autoSyncEnabled}
                  onChange={handleToggleAutoSync}
                  className="liveos-switch"
                />
              </label>
            )}
          </div>
        )}

        {calStatus && !calStatus.remoteSyncAllowed && (
          <div className="rounded-lg border border-[#D29922]/45 bg-[#4A3B1A]/40 px-3.5 py-2.5 text-xs text-[#E6EDF3] flex items-center gap-2">
            <ShieldIcon className="w-4 h-4 text-[#D29922] shrink-0" />
            <span>
              Remote network sync is paused (Strict Local Mode or Calendar Sync
              permission is off). Offline <strong>.ics file import</strong>{" "}
              still works below.
            </span>
          </div>
        )}

        {/* Sync Method Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-[#30363D] pb-2.5">
          <button
            type="button"
            onClick={() => setSyncMethodTab("oauth")}
            className={
              syncMethodTab === "oauth"
                ? `${buttonPrimary} py-1 px-3 text-xs`
                : `${buttonSecondary} py-1 px-3 text-xs`
            }
          >
            Google Calendar (OAuth 2.0)
          </button>
          <button
            type="button"
            onClick={() => setSyncMethodTab("ics")}
            className={
              syncMethodTab === "ics"
                ? `${buttonPrimary} py-1 px-3 text-xs`
                : `${buttonSecondary} py-1 px-3 text-xs`
            }
          >
            HTTPS iCal URL / Local .ics File
          </button>
        </div>

        {syncMethodTab === "oauth" ? (
          <div className="space-y-3">
            {calStatus?.provider === "google_oauth" ? (
              <div className="space-y-2.5">
                {calStatus.calendars.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-[#8B949E]">
                      Calendars included in sync
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {calStatus.calendars.map((cal) => {
                        const checked =
                          calStatus.selectedCalendarIds.includes(cal.id) ||
                          (cal.primary &&
                            calStatus.selectedCalendarIds.includes("primary"));
                        return (
                          <label
                            key={cal.id}
                            className="inline-flex items-center gap-2 rounded-lg border border-[#30363D] bg-[#0D1117] px-3 py-1.5 text-xs text-[#E6EDF3] cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={syncBusy}
                              onChange={() =>
                                handleToggleCalendarSelection(cal.id)
                              }
                              className="accent-[#58A6FF]"
                            />
                            <span>{cal.summary}</span>
                            {cal.primary && (
                              <span className="text-[10px] text-[#58A6FF]">
                                Primary
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-[#8B949E] space-y-1">
                    <p>
                      Connect your Google account to mirror upcoming meetings and
                      busy slots into Constraints. Strictly read-only — your
                      events are never modified.
                    </p>
                    {calStatus?.oauthConfigured && (
                      <button
                        type="button"
                        onClick={() => setShowOAuthSetup((prev) => !prev)}
                        className="text-[11px] text-[#6E7681] hover:text-[#8B949E] underline underline-offset-2"
                      >
                        {showOAuthSetup
                          ? "Hide custom OAuth settings"
                          : "Use custom OAuth credentials"}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={syncBusy || !calStatus?.oauthConfigured}
                      onClick={handleConnectGoogle}
                      className={buttonPrimary}
                    >
                      {syncBusy
                        ? "Waiting for sign-in..."
                        : "Connect Google Calendar"}
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-[#6E7681]">
                  Until Google finishes app verification, non-test accounts may
                  see an &ldquo;unverified app&rdquo; notice — you can also sync
                  without OAuth using the{" "}
                  <strong className="text-[#8B949E]">
                    HTTPS iCal URL / Local .ics File
                  </strong>{" "}
                  tab.
                </p>

                {(showOAuthSetup || !calStatus?.oauthConfigured) && (
                  <form
                    onSubmit={handleSaveOAuthClient}
                    className={`${subCardClass} p-3.5 space-y-3`}
                  >
                    <p className="text-xs text-[#8B949E]">
                      Self-hosting setup: enter a Google Cloud OAuth{" "}
                      <strong>Desktop App</strong> Client ID (stored encrypted
                      on this device).
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={clientIdInput}
                        onChange={(e) => setClientIdInput(e.target.value)}
                        placeholder="xxxx.apps.googleusercontent.com"
                        aria-label="Google OAuth Client ID"
                        className={inputClass}
                        required
                      />
                      <input
                        type="password"
                        value={clientSecretInput}
                        onChange={(e) => setClientSecretInput(e.target.value)}
                        placeholder="Client secret (optional for PKCE)"
                        aria-label="Google OAuth Client Secret"
                        className={inputClass}
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="submit"
                        disabled={syncBusy || !clientIdInput.trim()}
                        className={buttonSecondary}
                      >
                        Save OAuth Client ID
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <form
              onSubmit={handleSaveIcsUrl}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="url"
                value={icsUrlInput}
                onChange={(e) => setIcsUrlInput(e.target.value)}
                placeholder="https://calendar.google.com/calendar/ical/.../basic.ics"
                aria-label="HTTPS iCal feed URL"
                className={`${inputClass} flex-1 min-w-[240px]`}
              />
              <button
                type="submit"
                disabled={syncBusy || !icsUrlInput.trim()}
                className={buttonPrimary}
              >
                {syncBusy ? "Syncing..." : "Save & Sync Feed"}
              </button>
              <button
                type="button"
                disabled={syncBusy}
                onClick={handleImportIcsFile}
                className={buttonSecondary}
              >
                Import .ics File
              </button>
            </form>
            <p className="text-[11px] text-[#6E7681]">
              Supports Google Calendar &ldquo;Secret address in iCal
              format&rdquo;, Outlook 365, Apple iCloud HTTPS feeds (encrypted on
              disk), or local <code className="text-[#8B949E]">.ics</code>{" "}
              exports offline.
            </p>
          </div>
        )}

        {(syncNotice || calStatus?.lastSyncError) && (
          <p
            role="status"
            aria-live="polite"
            className={`text-xs rounded-lg border px-3 py-2 ${
              syncNotice?.ok
                ? "border-[#3FB950]/40 bg-[#1C4529]/45 text-[#3FB950]"
                : "border-[#F85149]/45 bg-[#49191B]/55 text-[#F85149]"
            }`}
          >
            {syncNotice?.message || calStatus?.lastSyncError}
          </p>
        )}
      </section>

      {/* Quick Presets & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {constraints.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {[
              { id: "all" as const, label: `All (${constraints.length})` },
              {
                id: "manual" as const,
                label: `Manual (${manualCountTotal})`,
              },
              {
                id: "today" as const,
                label: "Active Today & Daily",
              },
              {
                id: "calendar" as const,
                label: `Calendar Events (${syncedCountTotal})`,
              },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={
                  filterMode === tab.id
                    ? `${buttonPrimary} py-1 px-3 text-xs`
                    : `${buttonSecondary} py-1 px-3 text-xs`
                }
              >
                {tab.label}
              </button>
            ))}
          </div>
        ) : (
          <div />
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-[#6E7681] mr-1">
            Quick add:
          </span>
          {SUGGESTIONS.map((s) => (
            <button
              key={s.label}
              type="button"
              className="rounded-lg border border-[#30363D] bg-[#161B22] px-2.5 py-1 text-xs font-medium text-[#8B949E] hover:text-[#E6EDF3] hover:border-[#58A6FF]/50 transition-colors"
              onClick={() => applySuggestion(s)}
            >
              + {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {filteredConstraints.length === 0 && (
          <div className="lg:col-span-2 rounded-xl border border-dashed border-[#30363D] bg-[#161B22]/60 p-8 text-center text-sm text-[#8B949E]">
            {constraints.length === 0
              ? "No constraints defined yet. Click + Add Constraint above, choose a Quick add preset, or connect your calendar."
              : "No constraints match this filter."}
          </div>
        )}

        {filteredConstraints.map((c) => {
          const range = formatTimeRange(c);
          const duration = formatDurationBadge(c.startTime, c.endTime);
          const sourceBadge = getSourceBadge(c.source);
          const dateLabel = formatEventDateLabel(
            c.eventDate,
            todayKey,
            tomorrowKey
          );
          const isSynced = Boolean(sourceBadge);

          return (
            <div
              key={c.id}
              className={`${cardClass} p-5 flex flex-wrap justify-between items-start gap-4`}
            >
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-[#E6EDF3] break-words">
                    {c.label}
                  </h3>
                  {dateLabel ? (
                    <span className="rounded-md border border-[#30363D] bg-[#0D1117] px-2 py-0.5 text-[11px] font-medium text-[#E6EDF3]">
                      {dateLabel}
                    </span>
                  ) : (
                    !isSynced && (
                      <span className="rounded-md border border-[#30363D] bg-[#0D1117] px-2 py-0.5 text-[11px] font-medium text-[#8B949E]">
                        Daily
                      </span>
                    )
                  )}
                  {range ? (
                    <span className="rounded-md border border-[#58A6FF]/35 bg-[#111E2E] px-2 py-0.5 text-xs font-medium text-[#58A6FF]">
                      {range}
                      {duration ? ` · ${duration}` : ""}
                    </span>
                  ) : (
                    <span className="rounded-md border border-[#D29922]/35 bg-[#4A3B1A]/40 px-2 py-0.5 text-[11px] font-medium text-[#D29922]">
                      All day
                    </span>
                  )}
                  {sourceBadge && (
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] ${sourceBadge.cls}`}
                    >
                      {sourceBadge.text}
                    </span>
                  )}
                </div>
                {c.notes && (
                  <p className="text-sm text-[#8B949E] break-words">
                    {c.notes}
                  </p>
                )}
              </div>
              <div className="flex gap-2 shrink-0">
                {!isSynced && (
                  <button
                    type="button"
                    className={buttonSecondary}
                    onClick={() => startEdit(c)}
                  >
                    Edit
                  </button>
                )}
                <button
                  type="button"
                  className={buttonDanger}
                  onClick={() => handleDelete(c.id)}
                >
                  Delete
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
