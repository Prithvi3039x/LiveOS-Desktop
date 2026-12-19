import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import BrowserExtensionCard from "../components/BrowserExtensionCard";
import DesktopAppSettingsCard from "../components/DesktopAppSettingsCard";
import StepCheckInModal from "../components/StepCheckInModal";
import type { StepCheckInPrompt } from "../types/liveOS";
import {
  clearWizardDraft,
  readWizardDraft,
  WIZARD_DRAFT_STORAGE_KEY,
  WIZARD_RETURN_FLAG_KEY,
} from "../utils/wizardDraft";

function setMockLiveOS(overrides: Record<string, unknown>) {
  Object.defineProperty(window, "liveOS", {
    configurable: true,
    writable: true,
    value: overrides,
  });
}

describe("StepCheckInModal", () => {
  const prompt: StepCheckInPrompt = {
    blockId: 42,
    planId: 7,
    taskId: 3,
    stepId: null,
    stepTitle: "Finish API integration",
    startTime: "10:00",
    endTime: "10:30",
    plannedDurationSeconds: 1800,
    trackedSeconds: 1800,
    triggerReason: "duration_reached",
    signature: "42:10:00-10:30",
    promptedAt: new Date().toISOString(),
  };

  it("completes active step and advances when user clicks Yes", async () => {
    const user = userEvent.setup();
    const completeStepCheckIn = vi.fn().mockResolvedValue({ ok: true });
    const onResolved = vi.fn();
    setMockLiveOS({ completeStepCheckIn });

    render(<StepCheckInModal prompt={prompt} onResolved={onResolved} />);
    expect(screen.getByText("Finish API integration")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Yes, completed & start next" })
    );

    await waitFor(() => {
      expect(completeStepCheckIn).toHaveBeenCalledWith(42);
      expect(onResolved).toHaveBeenCalledTimes(1);
    });
  });

  it("extends active step by selected preset minutes", async () => {
    const user = userEvent.setup();
    const extendStepCheckIn = vi.fn().mockResolvedValue({ ok: true });
    const onResolved = vi.fn();
    setMockLiveOS({ extendStepCheckIn });

    render(<StepCheckInModal prompt={prompt} onResolved={onResolved} />);
    await user.click(screen.getByRole("button", { name: "No, extend time" }));
    await user.click(screen.getByRole("button", { name: "+15m" }));
    await user.click(
      screen.getByRole("button", { name: "Extend +15m & Reschedule" })
    );

    await waitFor(() => {
      expect(extendStepCheckIn).toHaveBeenCalledWith(42, 15);
      expect(onResolved).toHaveBeenCalledTimes(1);
    });
  });
});

describe("BrowserExtensionCard", () => {
  it("displays connected status, folder path, and invokes openExtensionFolder", async () => {
    const user = userEvent.setup();
    const getExtensionStatus = vi.fn().mockResolvedValue({
      path: "C:\\LiveOS\\resources\\browser-extension",
      exists: true,
      listening: true,
      connected: true,
      clientCount: 1,
      browser: "Brave",
    });
    const openExtensionFolder = vi.fn().mockResolvedValue({
      ok: true,
      path: "C:\\LiveOS\\resources\\browser-extension",
    });
    setMockLiveOS({ getExtensionStatus, openExtensionFolder });

    render(<BrowserExtensionCard />);

    expect(await screen.findByText("Connected (Brave)")).toBeInTheDocument();
    expect(
      screen.getByText("C:\\LiveOS\\resources\\browser-extension")
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Open Extension Folder" })
    );
    expect(openExtensionFolder).toHaveBeenCalledTimes(1);
  });
});

describe("DesktopAppSettingsCard", () => {
  it("toggles startup setting, exports backup, and checks updates", async () => {
    const user = userEvent.setup();
    const getStartupSetting = vi.fn().mockResolvedValue({
      openAtLogin: false,
      supported: true,
      packaged: true,
    });
    const setStartupSetting = vi.fn().mockResolvedValue({
      openAtLogin: true,
      supported: true,
      packaged: true,
    });
    const getDatabaseInfo = vi.fn().mockResolvedValue({
      path: "C:\\LiveOS\\liveos.db",
      exists: true,
      sizeBytes: 204800,
      updatedAt: new Date().toISOString(),
    });
    const exportDatabaseBackup = vi.fn().mockResolvedValue({
      ok: true,
      path: "C:\\Backups\\liveos.db",
      sizeBytes: 204800,
      counts: { tasks: 3, sessions: 12, plans: 1, constraints: 2 },
    });
    const getUpdateStatus = vi.fn().mockResolvedValue({
      state: "idle",
      currentVersion: "1.1.0",
      availableVersion: null,
      downloadPercent: 0,
      error: null,
      packaged: true,
      lastCheckedAt: null,
    });
    const checkForUpdates = vi.fn().mockResolvedValue({
      state: "available",
      currentVersion: "1.1.0",
      availableVersion: "1.2.0",
      downloadPercent: 0,
      error: null,
      packaged: true,
      lastCheckedAt: new Date().toISOString(),
    });
    setMockLiveOS({
      getStartupSetting,
      setStartupSetting,
      getDatabaseInfo,
      exportDatabaseBackup,
      getUpdateStatus,
      checkForUpdates,
      onUpdateStatusChanged: () => () => {},
    });

    render(<DesktopAppSettingsCard />);

    const startupToggle = await screen.findByRole("switch", {
      name: "Launch LiveOS on system startup",
    });
    expect(startupToggle).not.toBeChecked();

    await user.click(startupToggle);
    await waitFor(() => expect(setStartupSetting).toHaveBeenCalledWith(true));

    await user.click(screen.getByRole("button", { name: "Export Backup" }));
    expect(await screen.findByText(/Backup saved/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Check for Updates" }));
    expect(
      await screen.findByText(/Version 1\.2\.0 is available/i)
    ).toBeInTheDocument();
  });
});

describe("wizardDraft sessionStorage helpers", () => {
  it("handles corrupt JSON gracefully and clears draft + return flag", () => {
    window.sessionStorage.setItem(WIZARD_DRAFT_STORAGE_KEY, "{not-valid-json");
    expect(readWizardDraft()).toBeNull();

    window.sessionStorage.setItem(
      WIZARD_DRAFT_STORAGE_KEY,
      JSON.stringify({ step: 3, planSummary: "Sprint Plan" })
    );
    window.sessionStorage.setItem(WIZARD_RETURN_FLAG_KEY, "1");
    expect(readWizardDraft()?.step).toBe(3);

    clearWizardDraft();
    expect(readWizardDraft()).toBeNull();
    expect(window.sessionStorage.getItem(WIZARD_RETURN_FLAG_KEY)).toBeNull();
  });
});
