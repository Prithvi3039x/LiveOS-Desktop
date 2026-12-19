import type {
  ClarifyingQuestion,
  GoalFeasibility,
  GuidedPlanBlockDraft,
  SuggestedStepDraft,
} from "../types/liveOS";
import type { TaskInput } from "../types/planning";

export type WizardStep = 1 | 2 | 3 | 4;

export const WIZARD_DRAFT_STORAGE_KEY = "liveos.guidedPlanWizardDraft.v1";
export const WIZARD_RETURN_FLAG_KEY = "liveos.guidedPlanWizardReturn.v1";

export type SavedWizardDraft = {
  step?: WizardStep;
  goalMode?: "new" | "existing";
  selectedTaskId?: number | null;
  goalForm?: TaskInput;
  questions?: ClarifyingQuestion[];
  answers?: Record<string, string>;
  stepsDraft?: SuggestedStepDraft[];
  newStepTitle?: string;
  newStepMins?: number;
  feasibility?: GoalFeasibility | null;
  clarifySource?: string;
  planSummary?: string;
  planSource?: string;
  blocksDraft?: GuidedPlanBlockDraft[];
};

export function readWizardDraft(): SavedWizardDraft | null {
  try {
    const raw = window.sessionStorage.getItem(WIZARD_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedWizardDraft;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function clearWizardDraft() {
  try {
    window.sessionStorage.removeItem(WIZARD_DRAFT_STORAGE_KEY);
    window.sessionStorage.removeItem(WIZARD_RETURN_FLAG_KEY);
  } catch {
    // Ignore storage unavailability
  }
}
