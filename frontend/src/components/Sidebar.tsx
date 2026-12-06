import type { ReactNode } from "react";
import {
  BoltIcon,
  ClockLimitIcon,
  CompassIcon,
  DashboardIcon,
  ListStepsIcon,
  LogoIcon,
  PlannerRouteIcon,
  ShieldIcon,
  TargetIcon,
} from "./FigmaPrimitives";

type Section =
  | "activity"
  | "planner"
  | "gemini"
  | "goals"
  | "breakdown"
  | "context"
  | "constraints"
  | "energy";

const NAV_ITEMS: {
  id: Section;
  label: string;
  description: string;
  icon: (props: { className?: string }) => ReactNode;
}[] = [
  {
    id: "activity",
    label: "Dashboard",
    description: "Live tracking, timeline & blocks",
    icon: DashboardIcon,
  },
  {
    id: "planner",
    label: "Guided Planner",
    description: "Goal-to-schedule wizard & step coach",
    icon: PlannerRouteIcon,
  },
  {
    id: "gemini",
    label: "Gemini & Privacy",
    description: "AI ledger, proposals, plan & review",
    icon: ShieldIcon,
  },
  {
    id: "goals",
    label: "Goals",
    description: "Targets, estimates & Focus Guard",
    icon: TargetIcon,
  },
  {
    id: "breakdown",
    label: "Breakdown",
    description: "Granular steps & Gemini decompose",
    icon: ListStepsIcon,
  },
  {
    id: "context",
    label: "Context",
    description: "Work contexts & guidance",
    icon: CompassIcon,
  },
  {
    id: "constraints",
    label: "Constraints",
    description: "Fixed calendar & commitment blocks",
    icon: ClockLimitIcon,
  },
  {
    id: "energy",
    label: "Energy",
    description: "Peak focus windows & pacing",
    icon: BoltIcon,
  },
];

type Props = {
  active: Section;
  onChange: (section: Section) => void;
  trackingActive?: boolean;
};

export default function Sidebar({
  active,
  onChange,
  trackingActive = true,
}: Props) {
  return (
    <aside className="w-16 shrink-0 border-r border-[#30363D] bg-[#10151C] py-3 flex flex-col items-center justify-between select-none">
      <div className="flex flex-col items-center gap-3 w-full px-2">
        <button
          type="button"
          onClick={() => onChange("activity")}
          title="LiveOS — Google AI · Privacy-first"
          aria-label="LiveOS home"
          className="w-10 h-10 rounded-lg bg-[#58A6FF]/12 text-[#58A6FF] flex items-center justify-center hover:bg-[#58A6FF]/20 transition-colors"
        >
          <LogoIcon className="w-5 h-5" />
        </button>

        <div className="w-8 h-px bg-[#30363D]" />

        <nav className="flex flex-col items-center gap-1.5 w-full" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const isActive = active === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChange(item.id)}
                title={`${item.label} — ${item.description}`}
                aria-label={item.label}
                aria-current={isActive ? "page" : undefined}
                className={`group relative w-11 h-10 rounded-lg flex items-center justify-center transition-colors ${
                  isActive
                    ? "bg-[#161B22] text-[#58A6FF] shadow-[inset_2px_0_0_#58A6FF]"
                    : "text-[#8B949E] hover:bg-[#161B22]/70 hover:text-[#E6EDF3]"
                }`}
              >
                <Icon className="w-[18px] h-[18px]" />
                <span
                  role="tooltip"
                  className="pointer-events-none absolute left-full ml-2.5 z-40 hidden group-hover:flex group-focus-visible:flex flex-col whitespace-nowrap rounded-lg border border-[#30363D] bg-[#161B22] px-2.5 py-1.5 text-left shadow-xl"
                >
                  <span className="text-xs font-semibold text-[#E6EDF3]">
                    {item.label}
                  </span>
                  <span className="text-[11px] text-[#8B949E]">
                    {item.description}
                  </span>
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      <div
        className="flex flex-col items-center gap-2 pb-1"
        title={trackingActive ? "Passive window tracker active" : "Tracker idle"}
      >
        <span
          className={`w-2.5 h-2.5 rounded-full ${
            trackingActive
              ? "bg-[#3FB950] shadow-[0_0_8px_rgba(63,185,80,0.6)]"
              : "bg-[#6E7681]"
          }`}
        />
      </div>
    </aside>
  );
}

export { NAV_ITEMS };
export type { Section };
