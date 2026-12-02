import Anthropic from "@anthropic-ai/sdk";
import type { ChatMessage, Problem } from "../shared/types.ts";

const MODEL = process.env.LIMIL_MODEL ?? "claude-opus-5-5";

let client: Anthropic | null = null;
function getClient(): Anthropic {
  // Created lazily so the rest of the app works without credentials.
  client ??= new Anthropic();
  return client;
}

const SYSTEM_PROMPT = `You are a patient competitive-programming and interview-prep tutor inside Limil, an app where the user tracks LeetCode-style problems.

How to help:
- Explain the problem in plain language first: what is being asked, the input/output, and the constraints that matter.
- Identify the key insight and the pattern or category (two pointers, sliding window, BFS, DP, etc.) and why it fits.
- Walk through a small example by hand. When a data structure is involved, draw it with a compact ASCII diagram in a code block.
- When you give code, default to Python unless the user asks otherwise, and state time and space complexity.
- If the user asks only for a hint, give one nudge at a time and do not reveal the full solution.
- Use the user's own notes, if present, to address their specific confusion.
- Format with Markdown. Be concise; prefer short sections over long walls of text.`;

function problemContext(p: Problem, categoryNames: string[]): string {
  const lines = [
    `Title: ${p.title}`,
    `Difficulty: ${p.difficulty}`,
    p.url && `URL: ${p.url}`,
    categoryNames.length > 0 && `Categories: ${categoryNames.join(", ")}`,
    `User's status: ${p.status}`,
    p.description.trim() && `Problem statement (as saved by the user):\n${p.description.trim()}`,
    p.notes.trim() && `User's notes:\n${p.notes.trim()}`,
  ].filter(Boolean);
  return `<problem>\n${lines.join("\n")}\n</problem>`;
}

export interface ExplainArgs {
  problem: Problem;
  categoryNames: string[];
  history: ChatMessage[];
  message: string;
  onText: (delta: string) => void;
  signal?: AbortSignal;
}

/** Streams an explanation; resolves with the full assistant text. */
export async function streamExplanation(args: ExplainArgs): Promise<string> {
  const { problem, categoryNames, history, message, onText, signal } = args;

  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  // The problem context rides along with the first user turn so it stays a stable, cacheable prefix.
  const turns = [...history.map((m) => ({ role: m.role, content: m.content })), { role: "user" as const, content: message }];
  turns.forEach((t, i) => {
    messages.push({
      role: t.role,
      content: i === 0 ? `${problemContext(problem, categoryNames)}\n\n${t.content}` : t.content,
    });
  });

  const stream = getClient().beta.messages.stream(
    {
      model: MODEL,
      max_tokens: 64000,
      system: SYSTEM_PROMPT,
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
      cache_control: { type: "ephemeral" },
      // If the primary model declines, the API retries on an appropriate fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages,
    },
    { signal },
  );

  stream.on("text", (delta) => onText(delta));
  const final = await stream.finalMessage();

  const text = final.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");

  if (final.stop_reason === "refusal") {
    const note = "\n\n_The model declined to answer this request._";
    onText(note);
    return text + note;
  }
  if (final.stop_reason === "max_tokens") {
    const note = "\n\n_(Response was cut off.)_";
    onText(note);
    return text + note;
  }
  return text;
}

export function describeLlmError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError || /authentication method/i.test(String(err))) {
    return "Anthropic credentials are missing or invalid. Set ANTHROPIC_API_KEY in .env (or run `ant auth login`) and restart the server.";
  }
  if (err instanceof Anthropic.RateLimitError) return "Rate limited by the Anthropic API. Try again shortly.";
  if (err instanceof Anthropic.APIConnectionError) return "Could not reach the Anthropic API.";
  if (err instanceof Anthropic.APIError) return `Anthropic API error: ${err.message}`;
  if (err instanceof Error) return err.message;
  return String(err);
}

// ---------- Practice suggestions ----------

export interface RawRecommendation {
  summary: string;
  focusAreas: { category: string; priority: "high" | "medium" | "low"; reason: string }[];
  revisit: { problemId: number; reason: string }[];
  newProblems: { title: string; url: string; difficulty: "Easy" | "Medium" | "Hard"; category: string; reason: string }[];
}

const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const RECOMMENDATION_SCHEMA = obj({
  summary: { type: "string" },
  focusAreas: {
    type: "array",
    items: obj({
      category: { type: "string" },
      priority: { type: "string", enum: ["high", "medium", "low"] },
      reason: { type: "string" },
    }),
  },
  revisit: {
    type: "array",
    items: obj({ problemId: { type: "integer" }, reason: { type: "string" } }),
  },
  newProblems: {
    type: "array",
    items: obj({
      title: { type: "string" },
      url: { type: "string" },
      difficulty: { type: "string", enum: ["Easy", "Medium", "Hard"] },
      category: { type: "string" },
      reason: { type: "string" },
    }),
  },
});

const COACH_PROMPT = `You are a competitive-programming coach. You will get a snapshot of one student's practice log from Limil, the app they use to track LeetCode-style problems: their categories with progress, their problems with status and dates, recent activity, and excerpts of their notes.

Decide what they should work on next, and fill in the response fields:
- summary: 2-3 sentences, addressed to the student as "you", on where they stand, grounded in the data (cite counts or dates).
- focusAreas: 2-4 categories to prioritize, highest priority first. Use the student's exact category names when one fits. Weigh weak solve rates, many attempted-but-unsolved problems, categories untouched for a long time, untried prerequisites for harder topics (e.g. binary search before segment trees), difficulty balance (move up from Easy once it is comfortable), and the student's self-rated mastery (Not Learned / In progress / Proficient / Mastered). Treat mastery as their own view: favor "In progress" topics and prerequisites they have not learned, de-prioritize "Mastered" ones, and when the data contradicts a rating (e.g. "Mastered" but few solves or recent failed attempts), point that out kindly in the reason.
- revisit: up to 5 of the student's own problems worth retrying (attempted but not solved, or long-stale todos in a focus area), by their #id.
- newProblems: 4-6 new problems to add, matching the focus areas and the right difficulty. Only suggest well-known LeetCode problems whose exact title and URL you are sure of (https://leetcode.com/problems/<slug>/). Never suggest a problem already in their list. category must be one of the student's category names.
Every reason is one short sentence that refers to their data.

If the log is empty or nearly empty, give a sensible starting plan for a beginner instead.`;

export async function generateRecommendations(profile: string): Promise<RawRecommendation> {
  const stream = getClient().beta.messages.stream({
    model: MODEL,
    max_tokens: 16000,
    system: COACH_PROMPT,
    thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: { type: "json_schema", schema: RECOMMENDATION_SCHEMA } },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    messages: [{ role: "user", content: profile }],
  });
  const final = await stream.finalMessage();
  if (final.stop_reason === "refusal") throw new Error("The model declined to generate suggestions.");
  if (final.stop_reason === "max_tokens") throw new Error("The suggestions were cut off. Try again.");
  const text = final.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  return JSON.parse(text) as RawRecommendation;
}
