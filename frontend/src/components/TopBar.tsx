import { useEffect, useRef, useState } from "react";
import type { KeyStatus } from "../types/liveOS";
import type { Task } from "../types/planning";
import { formatDuration } from "../utils/formatTime";
import { LogoIcon, SearchIcon, ShieldIcon } from "./FigmaPrimitives";
import { NAV_ITEMS, type Section } from "./Sidebar";

type Props = {
  activeSection: Section;
  onNavigate: (section: Section) => void;
};

export default function TopBar({ activeSection, onNavigate }: Props) {
  const [trackedTodaySeconds, setTrackedTodaySeconds] = useState(0);
  const [keyStatus, setKeyStatus] = useState<KeyStatus | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    let active = true;
    const syncTopBar = () => {
      Promise.all([
        window.liveOS.getActivityAnalytics(1),
        window.liveOS.getKeyStatus(),
      ]).then(([analytics, status]) => {
        if (!active) return;
        setTrackedTodaySeconds(analytics.totals?.totalTrackedSeconds ?? 0);
        setKeyStatus(status);
      });
    };

    syncTopBar();
    const unsubStatus = window.liveOS.onKeyStatusUpdate?.((status) => {
      if (active) setKeyStatus(status);
    });
    const timer = setInterval(syncTopBar, 15000);
    return () => {
      active = false;
      unsubStatus?.();
      clearInterval(timer);
    };
  }, [activeSection]);

  async function handleToggleFloatingOrb() {
    const current = keyStatus?.permissions?.floatingWidget !== false;
    const next = await window.liveOS.saveAiSettings({
      permissions: { floatingWidget: !current },
    });
    setKeyStatus(next);
  }

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (searchOpen) {
      window.liveOS.getTasks().then(setTasks).catch(() => {});
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.returnValue = "";
      dialog.close();
    }
  }, [searchOpen]);

  const activeNav = NAV_ITEMS.find((n) => n.id === activeSection);
  const formattedDate = new Date().toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  const normalized = query.trim().toLowerCase();
  const matchedNav = NAV_ITEMS.filter(
    (item) =>
      !normalized ||
      item.label.toLowerCase().includes(normalized) ||
      item.description.toLowerCase().includes(normalized)
  );
  const matchedTasks = tasks
    .filter(
      (task) =>
        !normalized ||
        task.title.toLowerCase().includes(normalized) ||
        (task.context ?? "").toLowerCase().includes(normalized)
    )
    .slice(0, 5);

  const isLocalOnly = keyStatus?.aiMode === "local_only";
  const floatingOrbOn = keyStatus?.permissions?.floatingWidget !== false;

  return (
    <>
      <header className="h-[52px] shrink-0 border-b border-[#30363D] bg-[#0D1117] px-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-xs font-medium text-[#8B949E] hidden sm:inline whitespace-nowrap">
            {formattedDate}
          </span>
          <span className="text-[#30363D] hidden sm:inline">/</span>
          <span className="text-sm font-medium text-[#E6EDF3] truncate">
            {activeNav?.label ?? "Dashboard"}
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-[#30363D] bg-[#161B22] px-3 py-1.5 text-xs text-[#8B949E] hover:border-[#444C56] hover:text-[#E6EDF3] transition-colors"
            aria-label="Search sections and goals (Ctrl+K)"
          >
            <SearchIcon className="w-3.5 h-3.5 text-[#6E7681]" />
            <span className="hidden sm:inline">Search</span>
            <kbd className="rounded border border-[#30363D] bg-[#0D1117] px-1.5 py-0.5 text-[10px] font-mono text-[#8B949E]">
              Ctrl K
            </kbd>
          </button>

          <button
            type="button"
            onClick={handleToggleFloatingOrb}
            title={
              floatingOrbOn
                ? "Hide floating AssistiveTouch Orb"
                : "Show floating AssistiveTouch Orb on desktop"
            }
            aria-pressed={floatingOrbOn}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              floatingOrbOn
                ? "border-[#58A6FF]/40 bg-[#111E2E] text-[#58A6FF] hover:bg-[#182B42]"
                : "border-[#30363D] bg-[#161B22] text-[#8B949E] hover:text-[#E6EDF3]"
            }`}
          >
            <LogoIcon className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">
              {floatingOrbOn ? "Orb on" : "Orb off"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate("gemini")}
            title={
              isLocalOnly
                ? "Strict Local Mode active — zero cloud calls"
                : "Hybrid Google Mode — rules, cache, Gemini Nano & redacted Gemini"
            }
            className={`hidden md:inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              isLocalOnly
                ? "border-[#3FB950]/35 bg-[#1C4529]/50 text-[#3FB950] hover:bg-[#1C4529]/80"
                : "border-[#30363D] bg-[#161B22] text-[#8B949E] hover:text-[#E6EDF3]"
            }`}
          >
            <ShieldIcon className="w-3.5 h-3.5" />
            <span>
              {isLocalOnly
                ? "Local mode · Gemini Nano & Rules"
                : keyStatus?.configured
                  ? "Hybrid · Gemini Ready"
                  : "Local mode · Rules & Cache"}
            </span>
          </button>

          <div
            className="inline-flex items-center gap-1.5 rounded-md border border-[#30363D] bg-[#161B22] px-2.5 py-1.5 text-xs font-semibold tabular-nums text-[#3FB950]"
            title="Total activity tracked today"
          >
            <span className="text-[10px]">●</span>
            <span>{formatDuration(trackedTodaySeconds)}</span>
          </div>
        </div>
      </header>

      <dialog
        ref={dialogRef}
        closedby="any"
        aria-labelledby="quick-jump-title"
        onClose={() => {
          setSearchOpen(false);
          setQuery("");
        }}
        className="liveos-dialog w-[min(520px,calc(100vw-2rem))] p-0 overflow-hidden"
      >
        <div className="border-b border-[#30363D] px-4 py-3 flex items-center gap-2.5 bg-[#10151C]">
          <SearchIcon className="w-4 h-4 text-[#58A6FF] shrink-0" />
          <h1 id="quick-jump-title" className="sr-only">
            Quick navigation
          </h1>
          <input
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to view or goal..."
            aria-label="Filter views and goals"
            className="w-full bg-transparent text-sm text-[#E6EDF3] placeholder:text-[#6E7681] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setSearchOpen(false)}
            className="rounded border border-[#30363D] px-2 py-0.5 text-[11px] text-[#8B949E] hover:text-[#E6EDF3]"
          >
            Esc
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-3 space-y-4">
          <div className="space-y-1">
            <p className="px-2 text-[10px] font-bold uppercase tracking-[0.12em] text-[#6E7681]">
              Views
            </p>
            {matchedNav.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onNavigate(item.id);
                  setSearchOpen(false);
                }}
                className="w-full flex items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-[#E6EDF3] hover:bg-[#21262D] transition-colors"
              >
                <span className="font-medium">{item.label}</span>
                <span className="text-xs text-[#8B949E]">{item.description}</span>
              </button>
            ))}
          </div>

          {matchedTasks.length > 0 && (
            <div className="space-y-1 border-t border-[#30363D] pt-3">
              <p className="px-2 text-[10px] font-bold uppercase tracking-[0.12em] text-[#6E7681]">
                Goals
              </p>
              {matchedTasks.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => {
                    onNavigate("goals");
                    setSearchOpen(false);
                  }}
                  className="w-full flex items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-[#E6EDF3] hover:bg-[#21262D] transition-colors"
                >
                  <span className="truncate font-medium">{task.title}</span>
                  <span className="text-xs text-[#58A6FF] shrink-0 ml-2">
                    {task.context ?? "Goal"}
                  </span>
                </button>
              ))}
            </div>
          )}

          {matchedNav.length === 0 && matchedTasks.length === 0 && (
            <p className="py-6 text-center text-xs text-[#8B949E]">
              No matching views or goals.
            </p>
          )}
        </div>
      </dialog>
    </>
  );
}
