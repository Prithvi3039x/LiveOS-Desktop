import { useEffect, useState } from "react";
import type { Constraint, ConstraintInput } from "../types/planning";
import {
  buttonDanger,
  buttonPrimary,
  buttonSecondary,
  cardClass,
  eyebrowClass,
  inputClass,
  labelClass,
  pageSubtitleClass,
  pageTitleClass,
} from "./ui";

const SUGGESTIONS = [
  { label: "College 10–5", startTime: "10:00", endTime: "17:00" },
  { label: "Gym", startTime: "18:00", endTime: "19:30" },
  { label: "Exams", notes: "Block study time, no meetings" },
  { label: "Vacation", notes: "Unavailable for work tasks" },
  { label: "Meetings", startTime: "14:00", endTime: "16:00" },
];

const emptyForm: ConstraintInput = {
  label: "",
  startTime: "",
  endTime: "",
  notes: "",
};

export default function ConstraintsSection() {
  const [constraints, setConstraints] = useState<Constraint[]>([]);
  const [form, setForm] = useState<ConstraintInput>(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);

  async function load() {
    const data = await window.liveOS.getConstraints();
    setConstraints(data);
  }

  useEffect(() => {
    let active = true;
    window.liveOS.getConstraints().then((data) => {
      if (active) setConstraints(data);
    });
    return () => {
      active = false;
    };
  }, []);

  function applySuggestion(suggestion: (typeof SUGGESTIONS)[number]) {
    setForm({
      label: suggestion.label,
      startTime: suggestion.startTime ?? "",
      endTime: suggestion.endTime ?? "",
      notes: suggestion.notes ?? "",
    });
    setEditingId(null);
    setShowForm(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.label.trim()) return;

    const payload: ConstraintInput = {
      label: form.label.trim(),
      startTime: form.startTime || null,
      endTime: form.endTime || null,
      notes: form.notes || null,
    };

    if (editingId) {
      await window.liveOS.updateConstraint(editingId, payload);
    } else {
      await window.liveOS.createConstraint(payload);
    }

    setForm(emptyForm);
    setEditingId(null);
    setShowForm(false);
    load();
  }

  function startEdit(constraint: Constraint) {
    setEditingId(constraint.id);
    setForm({
      label: constraint.label,
      startTime: constraint.startTime ?? "",
      endTime: constraint.endTime ?? "",
      notes: constraint.notes ?? "",
    });
    setShowForm(true);
  }

  async function handleDelete(id: number) {
    await window.liveOS.deleteConstraint(id);
    load();
  }

  function formatTimeRange(c: Constraint) {
    if (c.startTime && c.endTime) return `${c.startTime} – ${c.endTime}`;
    if (c.startTime) return `from ${c.startTime}`;
    if (c.endTime) return `until ${c.endTime}`;
    return null;
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className={eyebrowClass}>PLANNING / SCHEDULE CONSTRAINTS</p>
          <h2 className={`${pageTitleClass} mt-1`}>Constraints</h2>
          <p className={pageSubtitleClass}>
            Fixed commitments that block scheduling. Without constraints,
            scheduling advice is useless.
          </p>
        </div>
        <button
          type="button"
          className={buttonPrimary}
          onClick={() => {
            setForm(emptyForm);
            setEditingId(null);
            setShowForm(true);
          }}
        >
          + Add Constraint
        </button>
      </header>

      <div className={`${cardClass} p-5`}>
        <p className="text-[10px] font-bold text-[#8B949E] uppercase tracking-[0.12em] mb-3">
          Quick add presets
        </p>
        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button
              key={s.label}
              type="button"
              className={buttonSecondary}
              onClick={() => applySuggestion(s)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {showForm && (
        <form onSubmit={handleSubmit} className={`${cardClass} p-5 space-y-4`}>
          <h3 className="text-base font-semibold text-[#E6EDF3]">
            {editingId ? "Edit Constraint" : "New Constraint"}
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label htmlFor="constraint-label" className={labelClass}>
                Label
              </label>
              <input
                id="constraint-label"
                className={inputClass}
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
                placeholder="College 10-5"
                required
              />
            </div>
            <div>
              <label htmlFor="constraint-start" className={labelClass}>
                Start time
              </label>
              <input
                id="constraint-start"
                type="time"
                className={inputClass}
                value={form.startTime ?? ""}
                onChange={(e) => setForm({ ...form, startTime: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="constraint-end" className={labelClass}>
                End time
              </label>
              <input
                id="constraint-end"
                type="time"
                className={inputClass}
                value={form.endTime ?? ""}
                onChange={(e) => setForm({ ...form, endTime: e.target.value })}
              />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="constraint-notes" className={labelClass}>
                Notes
              </label>
              <input
                id="constraint-notes"
                className={inputClass}
                value={form.notes ?? ""}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Optional details"
              />
            </div>
          </div>

          <div className="flex gap-2">
            <button type="submit" className={buttonPrimary}>
              {editingId ? "Save" : "Add"}
            </button>
            <button
              type="button"
              className={buttonSecondary}
              onClick={() => setShowForm(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {constraints.length === 0 && (
          <div className="lg:col-span-2 rounded-xl border border-dashed border-[#30363D] bg-[#161B22]/60 p-8 text-center text-sm text-[#8B949E]">
            No constraints defined. Add college hours, gym, exams, or meetings.
          </div>
        )}

        {constraints.map((c) => {
          const range = formatTimeRange(c);
          return (
            <div
              key={c.id}
              className={`${cardClass} p-5 flex flex-wrap justify-between items-start gap-4`}
            >
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="text-base font-semibold text-[#E6EDF3] break-words">
                    {c.label}
                  </h3>
                  {range && (
                    <span className="rounded-md border border-[#58A6FF]/35 bg-[#111E2E] px-2 py-0.5 text-xs font-medium text-[#58A6FF]">
                      {range}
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
                <button
                  type="button"
                  className={buttonSecondary}
                  onClick={() => startEdit(c)}
                >
                  Edit
                </button>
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
