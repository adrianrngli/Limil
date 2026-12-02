// Types shared between the API server and the React client.

export type Difficulty = "Easy" | "Medium" | "Hard";
export type Status = "todo" | "attempted" | "solved";

export const DIFFICULTIES: Difficulty[] = ["Easy", "Medium", "Hard"];
export const STATUSES: Status[] = ["todo", "attempted", "solved"];

export type Mastery = "not_learned" | "in_progress" | "proficient" | "mastered";

export const MASTERY_LEVELS: { value: Mastery; label: string }[] = [
  { value: "not_learned", label: "Not Learned" },
  { value: "in_progress", label: "In progress" },
  { value: "proficient", label: "Proficient" },
  { value: "mastered", label: "Mastered" },
];

export interface Category {
  id: number;
  name: string;
  color: string;
  /** The user's own rating of how well they know this category. */
  mastery: Mastery;
  total: number;
  solved: number;
  attempted: number;
}

export interface Problem {
  id: number;
  title: string;
  url: string;
  difficulty: Difficulty;
  status: Status;
  description: string;
  notes: string;
  categoryIds: number[];
  createdAt: string;
  updatedAt: string;
  solvedAt: string | null;
}

export type ProblemInput = Partial<
  Pick<Problem, "title" | "url" | "difficulty" | "status" | "description" | "notes" | "categoryIds">
>;

export interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

// ---- Scratch pad ----

export type Shape =
  | { id: string; type: "stroke"; points: [number, number][]; color: string; width: number }
  | { id: string; type: "rect"; x: number; y: number; w: number; h: number; color: string; label?: string }
  | { id: string; type: "ellipse"; x: number; y: number; w: number; h: number; color: string; label?: string }
  | { id: string; type: "arrow"; x1: number; y1: number; x2: number; y2: number; color: string }
  | { id: string; type: "text"; x: number; y: number; text: string; color: string; size: number };

export interface ScratchData {
  shapes: Shape[];
}

// ---- AI suggestions ----

export interface Recommendation {
  id: number;
  createdAt: string;
  summary: string;
  focusAreas: { category: string; categoryId: number | null; priority: "high" | "medium" | "low"; reason: string }[];
  revisit: { problemId: number; title: string; reason: string }[];
  newProblems: {
    title: string;
    url: string;
    difficulty: Difficulty;
    category: string;
    categoryId: number | null;
    reason: string;
    /** True once a problem with this title is in the user's list. */
    added: boolean;
  }[];
}
