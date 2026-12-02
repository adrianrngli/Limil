// Types shared between the API server and the React client.

export type Difficulty = "Easy" | "Medium" | "Hard";
export type Status = "todo" | "attempted" | "solved";

export const DIFFICULTIES: Difficulty[] = ["Easy", "Medium", "Hard"];
export const STATUSES: Status[] = ["todo", "attempted", "solved"];

export interface Category {
  id: number;
  name: string;
  color: string;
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
