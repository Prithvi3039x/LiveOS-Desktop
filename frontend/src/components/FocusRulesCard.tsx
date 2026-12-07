import { useEffect, useState } from "react";
import type {
  FocusGuardState,
  FocusRule,
  FocusRulesSet,
  FocusSaveStats,
} from "../types/liveOS";
import { ShieldIcon } from "./FigmaPrimitives";
import {
  buttonPrimary,
  buttonSecondary,
  cardClass,
  inputClass,
  selectClass,
  subCardClass,
} from "./ui";

type Props = {
  compact?: boolean;
  onUpdated?: (rules: FocusRulesSet, state: FocusGuardState) => void;
};

type RuleColumnConfig = {
  key: "allow" | "block";
  title: string;
  dotColor: string;
  textColor: string;
  moveLabel: string;
  emptyHint: string;
};

const RULE_COLUMNS: RuleColumnConfig[] = [
  {
    key: "allow",
    title: "Always Allow during Focus",
    dotColor: "bg-[#3FB950]",
    textColor: "text-[#3FB950]",
    moveLabel: "Move to Block",
    emptyHint:
      "No custom exceptions yet. Add a domain or app here if it is part of your workflow (for example, instagram.com or slack.com).",
  },
  {
    key: "block",
    title: "Strict Distractions",
    dotColor: "bg-[#F85149]",
    textColor: "text-[#F85149]",
    moveLabel: "Move to Allow",
    emptyHint:
      "Social feeds and Reels/Shorts are already blocked. Add extra temptations like reddit.com, x.com, or spotify here.",
  },
];

export default function FocusRulesCard({ compact = false, onUpdated }: Props) {
  const [rules, setRules] = useState<FocusRulesSet>({ allow: [], block: [] });
  const [stats, setStats] = useState<FocusSaveStats>({
    savesToday: 0,
    savesTotal: 0,
  });
  const [pattern, setPattern] = useState("");
  const [ruleType, setRuleType] = useState<"allow" | "block">("block");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      window.liveOS.getFocusRules?.() ?? Promise.resolve({ allow: [], block: [] }),
      window.liveOS.getFocusStats?.() ?? Promise.resolve({ savesToday: 0, savesTotal: 0 }),
    ]).then(([loadedRules, loadedStats]) => {
      if (!active) return;
      setRules(loadedRules);
      setStats(loadedStats);
    });

    const unsub = window.liveOS.onFocusGuardUpdate((state) => {
      if (!active) return;
      if (state.customRules) {
        setRules(state.customRules);
      }
      if (
        typeof state.savesToday === "number" ||
        typeof state.savesTotal === "number"
      ) {
        setStats({
          savesToday: state.savesToday ?? 0,
          savesTotal: state.savesTotal ?? 0,
        });
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  async function handleAddRule(e: React.FormEvent) {
    e.preventDefault();
    if (!pattern.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await window.liveOS.addFocusRule?.({
        pattern: pattern.trim(),
        ruleType,
      });
      if (res) {
        setRules(res.rules);
        setPattern("");
        onUpdated?.(res.rules, res.state);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save Focus Guard rule."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleMoveRule(rule: FocusRule) {
    const nextType = rule.ruleType === "allow" ? "block" : "allow";
    setError(null);
    try {
      const res = await window.liveOS.addFocusRule?.({
        pattern: rule.pattern,
        ruleType: nextType,
        label: rule.label,
      });
      if (res) {
        setRules(res.rules);
        onUpdated?.(res.rules, res.state);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update Focus Guard rule."
      );
    }
  }

  async function handleDeleteRule(id: number) {
    setError(null);
    try {
      const res = await window.liveOS.deleteFocusRule?.(id);
      if (res) {
        setRules(res.rules);
        onUpdated?.(res.rules, res.state);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not delete Focus Guard rule."
      );
    }
  }

  return (
    <section
      aria-label="Focus Guard custom rules"
      className={`${cardClass} ${compact ? "p-4 space-y-3" : "p-5 space-y-4"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ShieldIcon className="w-4 h-4 text-[#3FB950] shrink-0" />
            <h3 className="text-base font-semibold text-[#E6EDF3]">
              Focus Guard Custom Lists
            </h3>
          </div>
          <p className="text-xs text-[#8B949E] mt-0.5">
            Work & search tabs are allowed silently by default. Override specific
            domains or desktop apps below.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3FB950]/40 bg-[#1C4529]/55 px-2.5 py-1 text-xs font-semibold tabular-nums text-[#3FB950]">
            <span>{stats.savesToday} avoided today</span>
            <span className="text-[#8B949E] font-normal">
              ({stats.savesTotal} total)
            </span>
          </span>
        </div>
      </div>

      <form
        onSubmit={handleAddRule}
        className="flex flex-wrap items-center gap-2"
      >
        <input
          type="text"
          value={pattern}
          onChange={(e) => setPattern(e.target.value)}
          placeholder="Domain or app (e.g. reddit.com, x.com, spotify)"
          aria-label="Domain or app pattern"
          className={`${inputClass} flex-1 min-w-[200px]`}
        />
        <select
          value={ruleType}
          onChange={(e) =>
            setRuleType(e.target.value === "allow" ? "allow" : "block")
          }
          aria-label="Rule list type"
          className={`${selectClass} w-auto min-w-[168px]`}
        >
          <option value="block">Strict Distractions</option>
          <option value="allow">Always Allow</option>
        </select>
        <button
          type="submit"
          disabled={saving || !pattern.trim()}
          className={buttonPrimary}
        >
          {saving ? "Saving..." : "Add Rule"}
        </button>
      </form>

      {error && (
        <p className="text-xs text-[#F85149]" role="alert">
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {RULE_COLUMNS.map((col) => {
          const items = rules[col.key];
          return (
            <div key={col.key} className={`${subCardClass} p-3.5 space-y-2.5`}>
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold ${col.textColor}`}
                >
                  <span className={`w-2 h-2 rounded-full ${col.dotColor}`} />
                  <span>{col.title}</span>
                </span>
                <span className="text-[11px] tabular-nums text-[#8B949E]">
                  {items.length}
                </span>
              </div>

              {items.length === 0 ? (
                <p className="text-xs text-[#6E7681]">{col.emptyHint}</p>
              ) : (
                <ul className="space-y-1.5">
                  {items.map((rule) => (
                    <li
                      key={rule.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#30363D] bg-[#161B22] px-2.5 py-1.5"
                    >
                      <span className="text-xs font-medium text-[#E6EDF3] truncate">
                        {rule.pattern}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleMoveRule(rule)}
                          className={`${buttonSecondary} px-2 py-0.5 text-[11px]`}
                        >
                          {col.moveLabel}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRule(rule.id)}
                          aria-label={`Remove ${rule.pattern} from ${col.title}`}
                          className="rounded px-1.5 py-0.5 text-xs text-[#8B949E] hover:text-[#F85149] cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
