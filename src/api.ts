import type { Category, ChatMessage, Mastery, Problem, ProblemInput, Recommendation, ScratchData, Status } from "../shared/types";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? `Request failed (${res.status})`);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export interface Stats {
  total: number;
  solved: number;
  attempted: number;
  byDifficulty: { difficulty: string; total: number; solved: number }[];
}

export interface ProblemFilter {
  category?: number | "uncategorized";
  status?: Status;
  q?: string;
}

export const api = {
  categories: () => request<Category[]>("/api/categories"),
  createCategory: (name: string, color: string) => request<Category>("/api/categories", json("POST", { name, color })),
  updateCategory: (id: number, patch: { name?: string; color?: string; mastery?: Mastery }) =>
    request(`/api/categories/${id}`, json("PATCH", patch)),
  deleteCategory: (id: number) => request(`/api/categories/${id}`, { method: "DELETE" }),

  stats: () => request<Stats>("/api/stats"),

  problems: (f: ProblemFilter = {}) => {
    const qs = new URLSearchParams();
    if (f.category === "uncategorized") qs.set("uncategorized", "1");
    else if (f.category) qs.set("category", String(f.category));
    if (f.status) qs.set("status", f.status);
    if (f.q) qs.set("q", f.q);
    return request<Problem[]>(`/api/problems?${qs}`);
  },
  problem: (id: number) => request<Problem>(`/api/problems/${id}`),
  createProblem: (input: ProblemInput) => request<Problem>("/api/problems", json("POST", input)),
  updateProblem: (id: number, input: ProblemInput) => request<Problem>(`/api/problems/${id}`, json("PATCH", input)),
  deleteProblem: (id: number) => request(`/api/problems/${id}`, { method: "DELETE" }),

  scratch: (id: number) => request<ScratchData>(`/api/problems/${id}/scratch`),
  saveScratch: (id: number, data: ScratchData) => request(`/api/problems/${id}/scratch`, json("PUT", data)),

  latestRecommendation: () => request<Recommendation | null>("/api/recommendations/latest"),
  createRecommendation: () => request<Recommendation>("/api/recommendations", { method: "POST" }),

  chat: (id: number) => request<ChatMessage[]>(`/api/problems/${id}/chat`),
  clearChat: (id: number) => request(`/api/problems/${id}/chat`, { method: "DELETE" }),

  /** Sends a message and streams the reply text through `onText`. */
  async sendChat(id: number, message: string, onText: (full: string) => void, signal?: AbortSignal) {
    const res = await fetch(`/api/problems/${id}/chat`, { ...json("POST", { message }), headers: { "Content-Type": "application/json" }, signal });
    if (!res.ok || !res.body) {
      const body = await res.json().catch(() => null);
      throw new Error(body?.error ?? `Request failed (${res.status})`);
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let full = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      full += value;
      const errAt = full.indexOf("[[LIMIL_ERROR]]");
      if (errAt !== -1) throw new Error(full.slice(errAt + "[[LIMIL_ERROR]]".length));
      onText(full);
    }
    return full;
  },
};
