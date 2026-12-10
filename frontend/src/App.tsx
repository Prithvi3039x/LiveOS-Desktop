import { useEffect, useState } from "react";
import type { KeyStatus, StepCheckInPrompt } from "./types/liveOS";
import ActivityPanel from "./components/ActivityPanel";
import ConstraintsSection from "./components/ConstraintsSection";
import ContextSection from "./components/ContextSection";
import EnergySection from "./components/EnergySection";
import { LogoIcon } from "./components/FigmaPrimitives";
import FloatingWidget from "./components/FloatingWidget";
import FocusBanner from "./components/FocusBanner";
import GeminiSection from "./components/GeminiSection";
import GoalsSection from "./components/GoalsSection";
import OnboardingFlow from "./components/OnboardingFlow";
import PlannerSection from "./components/PlannerSection";
import Sidebar, { type Section } from "./components/Sidebar";
import StepCheckInModal from "./components/StepCheckInModal";
import TaskBreakdownSection from "./components/TaskBreakdownSection";
import TopBar from "./components/TopBar";

function MainAppShell() {
  const [section, setSection] = useState<Section>("activity");
  const [bootStatus, setBootStatus] = useState<KeyStatus | null>(null);
  const [stepCheckIn, setStepCheckIn] = useState<StepCheckInPrompt | null>(
    null
  );

  useEffect(() => {
    let active = true;
    window.liveOS.getKeyStatus().then((status) => {
      if (active) setBootStatus(status);
    });
    window.liveOS.getStepCheckIn?.().then((prompt) => {
      if (active && prompt) setStepCheckIn(prompt);
    });
    const unsubscribe = window.liveOS.onKeyStatusUpdate?.((status) => {
      if (active) setBootStatus(status);
    });
    const unsubCheckIn = window.liveOS.onStepCheckInPrompt?.((prompt) => {
      if (active) setStepCheckIn(prompt);
    });
    return () => {
      active = false;
      unsubscribe?.();
      unsubCheckIn?.();
    };
  }, []);

  if (!bootStatus) {
    return (
      <div className="min-h-screen bg-[#0D1117] text-[#E6EDF3] flex flex-col items-center justify-center p-6 gap-4">
        <div className="w-12 h-12 rounded-xl border border-[#294569] bg-[#111E2E] text-[#58A6FF] flex items-center justify-center animate-pulse">
          <LogoIcon className="w-6 h-6" />
        </div>
        <div className="text-center space-y-1">
          <p className="text-base font-bold tracking-tight">LiveOS</p>
          <p className="text-xs text-[#8B949E]">
            Loading local database & privacy controls...
          </p>
        </div>
      </div>
    );
  }

  if (!bootStatus.onboardingCompleted) {
    return (
      <OnboardingFlow
        initialStatus={bootStatus}
        onComplete={(nextStatus) => {
          setBootStatus(nextStatus);
          setSection("activity");
        }}
      />
    );
  }

  function renderSection(current: Section) {
    switch (current) {
      case "activity":
        return (
          <ActivityPanel
            onNavigate={setSection}
            trackingEnabled={
              bootStatus?.permissions?.activityTracking !== false
            }
          />
        );
      case "planner":
        return <PlannerSection onNavigate={setSection} />;
      case "gemini":
        return (
          <GeminiSection
            onRerunSetup={async () => {
              const reset = await window.liveOS.saveAiSettings({
                onboardingCompleted: false,
              });
              setBootStatus(reset);
            }}
            onStatusUpdated={(next) => setBootStatus(next)}
          />
        );
      case "goals":
        return <GoalsSection />;
      case "breakdown":
        return <TaskBreakdownSection />;
      case "context":
        return <ContextSection />;
      case "constraints":
        return <ConstraintsSection />;
      case "energy":
        return <EnergySection />;
    }
  }

  return (
    <div className="relative bg-[#0D1117] text-[#E6EDF3] h-screen flex overflow-clip">
      <Sidebar
        active={section}
        onChange={setSection}
        trackingActive={bootStatus.permissions?.activityTracking !== false}
      />
      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        <TopBar activeSection={section} onNavigate={setSection} />
        <main className="relative flex-1 min-w-0 min-h-0 overflow-y-auto main-scroll px-6 py-5">
          <div className="w-full">
            <FocusBanner
              trackingEnabled={
                bootStatus.permissions?.activityTracking !== false
              }
            />
            {renderSection(section)}
          </div>
        </main>
      </div>
      <StepCheckInModal
        prompt={stepCheckIn}
        onResolved={() => setStepCheckIn(null)}
      />
    </div>
  );
}

export default function App() {
  if (window.location.hash === "#widget") {
    return <FloatingWidget />;
  }
  return <MainAppShell />;
}
