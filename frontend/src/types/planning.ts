export type Priority = "High" | "Medium" | "Low";
export type Difficulty = "Easy" | "Medium" | "Hard";
export type TaskContext =
  | "College"
  | "Personal"
  | "Job"
  | "Research"
  | "Health";

export type Task = {
  id: number;
  title: string;
  deadline: string | null;
  expectedOutcome: string | null;
  estimatedHours: number | null;
  priority: Priority | null;
  difficulty: Difficulty | null;
  canBeSplit: boolean;
  preferredWorkSession: number | null;
  context: TaskContext | null;
  createdAt: string;
};

export type TaskInput = Omit<Task, "id" | "createdAt">;

export type TaskStep = {
  id: number;
  taskId: number;
  title: string;
  stepOrder: number;
  completed: boolean;
};

export type Constraint = {
  id: number;
  label: string;
  startTime: string | null;
  endTime: string | null;
  notes: string | null;
  source?: string;
  externalId?: string | null;
  calendarId?: string | null;
  eventDate?: string | null;
  createdAt: string;
};

export type ConstraintInput = Pick<
  Constraint,
  "label" | "startTime" | "endTime" | "notes"
> & {
  eventDate?: string | null;
};

export type EnergyPreference = {
  id?: number;
  timeOfDay: "Morning" | "Afternoon" | "Night";
  energyLevel: string;
  notes?: string | null;
};

export const PRIORITIES: Priority[] = ["High", "Medium", "Low"];
export const DIFFICULTIES: Difficulty[] = ["Easy", "Medium", "Hard"];
export const CONTEXTS: TaskContext[] = [
  "College",
  "Personal",
  "Job",
  "Research",
  "Health",
];
export const ENERGY_LEVELS = [
  "High focus",
  "Medium",
  "Creative",
  "Low energy",
] as const;

export const TIME_OF_DAY = ["Morning", "Afternoon", "Night"] as const;
