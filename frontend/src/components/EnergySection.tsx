import { useEffect, useState } from "react";
import type { EnergyPreference } from "../types/planning";
import { ENERGY_LEVELS, TIME_OF_DAY } from "../types/planning";
import {
  buttonPrimary,
  cardClass,
  eyebrowClass,
  infoCardClass,
  labelClass,
  pageSubtitleClass,
  pageTitleClass,
  selectClass,
} from "./ui";

const DEFAULT_PREFERENCES: EnergyPreference[] = [
  { timeOfDay: "Morning", energyLevel: "High focus" },
  { timeOfDay: "Afternoon", energyLevel: "Medium" },
  { timeOfDay: "Night", energyLevel: "Creative" },
];

const TIME_DESCRIPTIONS: Record<string, string> = {
  Morning: "Early hours — best for deep, focused work",
  Afternoon: "Mid-day — moderate energy, good for collaboration",
  Night: "Evening — creative thinking and lighter tasks",
};

function energyPillClass(level?: string) {
  const val = String(level || "").toLowerCase();
  if (val.includes("high"))
    return "border-[#3FB950]/35 bg-[#1C4529]/60 text-[#3FB950]";
  if (val.includes("creative"))
    return "border-[#BC8CFF]/35 bg-[#35284E]/70 text-[#D2A8FF]";
  if (val.includes("low"))
    return "border-[#D29922]/35 bg-[#4A3B1A]/70 text-[#D29922]";
  return "border-[#58A6FF]/35 bg-[#111E2E] text-[#58A6FF]";
}

export default function EnergySection() {
  const [preferences, setPreferences] =
    useState<EnergyPreference[]>(DEFAULT_PREFERENCES);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    window.liveOS.getEnergyPreferences().then(setPreferences);
  }, []);

  function updatePreference(
    timeOfDay: EnergyPreference["timeOfDay"],
    energyLevel: string
  ) {
    setPreferences((prev) =>
      prev.map((p) =>
        p.timeOfDay === timeOfDay ? { ...p, energyLevel } : p
      )
    );
    setSaved(false);
  }

  async function handleSave() {
    const result = await window.liveOS.saveEnergyPreferences(preferences);
    setPreferences(result);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <div className="space-y-6">
      <header>
        <p className={eyebrowClass}>PLANNING / FOCUS ENERGY</p>
        <h2 className={`${pageTitleClass} mt-1`}>Energy Preference</h2>
        <p className={pageSubtitleClass}>
          Tell LiveOS when you focus best. Later, it can verify this against
          your actual behavior patterns.
        </p>
      </header>

      <div className={`${cardClass} overflow-hidden`}>
        {TIME_OF_DAY.map((time, index) => {
          const pref = preferences.find((p) => p.timeOfDay === time);
          return (
            <div
              key={time}
              className={`p-5 flex flex-col sm:flex-row sm:items-center gap-4 ${
                index < TIME_OF_DAY.length - 1
                  ? "border-b border-[#30363D]"
                  : ""
              }`}
            >
              <div className="sm:w-52 shrink-0">
                <h3 className="text-base font-semibold text-[#E6EDF3]">
                  {time}
                </h3>
                <p className="text-xs text-[#8B949E] mt-1">
                  {TIME_DESCRIPTIONS[time]}
                </p>
              </div>

              <div className="flex-1">
                <label htmlFor={`energy-select-${time}`} className={labelClass}>
                  Energy level
                </label>
                <select
                  id={`energy-select-${time}`}
                  className={selectClass}
                  value={pref?.energyLevel ?? "Medium"}
                  onChange={(e) => updatePreference(time, e.target.value)}
                >
                  {ENERGY_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:w-32 sm:text-right">
                <span
                  className={`inline-block text-xs font-medium px-2.5 py-1 rounded-full border ${energyPillClass(
                    pref?.energyLevel
                  )}`}
                >
                  {pref?.energyLevel}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-3">
        <button type="button" onClick={handleSave} className={buttonPrimary}>
          Save Preferences
        </button>
        {saved && (
          <span role="status" className="text-sm font-medium text-[#3FB950]">
            Saved to database
          </span>
        )}
      </div>

      <div className={`${infoCardClass} p-5 space-y-2.5`}>
        <h3 className="text-sm font-semibold text-[#E6EDF3]">
          How this is used
        </h3>
        <ul className="space-y-1.5 text-sm text-[#8B949E]">
          <li>· Schedule hard tasks during your high-focus windows</li>
          <li>· Place creative work in evening slots if that&apos;s your pattern</li>
          <li>· Cross-reference with passive activity data over time</li>
        </ul>
      </div>
    </div>
  );
}
