import { db } from "./db.ts";
import { generateRecommendations, type RawRecommendation } from "./llm.ts";
import { MASTERY_LEVELS, type Recommendation } from "../shared/types.ts";

type Row = Record<string, unknown>;

const MAX_PROBLEMS = 200;
const MAX_EVENTS = 100;
const NOTE_EXCERPT = 160;

const oneLine = (s: string, max: number) => {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length > max ? flat.slice(0, max) + "…" : flat;
};
const day = (ts: unknown) => (typeof ts === "string" ? ts.slice(0, 10) : "-");

/** A compact text snapshot of the user's practice log for the model. */
export function buildProfile(): string {
  const categories = db
    .prepare(
      `SELECT c.name, c.mastery,
              COUNT(p.id) AS total,
              COALESCE(SUM(p.status = 'solved'), 0) AS solved,
              COALESCE(SUM(p.status = 'attempted'), 0) AS attempted,
              MAX(p.updated_at) AS last_touched
       FROM categories c
       LEFT JOIN problem_categories pc ON pc.category_id = c.id
       LEFT JOIN problems p ON p.id = pc.problem_id
       GROUP BY c.id ORDER BY c.name COLLATE NOCASE`,
    )
    .all() as Row[];

  const totalProblems = (db.prepare("SELECT COUNT(*) AS n FROM problems").get() as Row).n as number;
  const problems = db
    .prepare(
      `SELECT p.id, p.title, p.difficulty, p.status, p.notes, p.created_at, p.updated_at, p.solved_at,
              (SELECT group_concat(c.name, ', ') FROM problem_categories pc JOIN categories c ON c.id = pc.category_id
               WHERE pc.problem_id = p.id) AS cats
       FROM problems p ORDER BY p.updated_at DESC LIMIT ?`,
    )
    .all(MAX_PROBLEMS) as Row[];

  const events = db
    .prepare(
      `SELECT a.at, a.kind, a.status, p.id, p.title FROM activity a JOIN problems p ON p.id = a.problem_id
       WHERE a.at >= datetime('now', '-30 days') ORDER BY a.at DESC LIMIT ?`,
    )
    .all(MAX_EVENTS) as Row[];

  const lines: string[] = [`Today: ${new Date().toISOString().slice(0, 10)}`, ""];

  lines.push("## Categories (self-rated mastery; solved / attempted / total, last touched)");
  for (const c of categories)
    lines.push(`- ${c.name} [${masteryLabel(c.mastery)}]: ${c.solved} / ${c.attempted} / ${c.total}, last touched ${day(c.last_touched)}`);

  lines.push("", `## Problems (${totalProblems} total${totalProblems > MAX_PROBLEMS ? `, ${MAX_PROBLEMS} most recent shown` : ""})`);
  if (problems.length === 0) lines.push("(none yet)");
  for (const p of problems) {
    const notes = typeof p.notes === "string" && p.notes.trim() ? ` | notes: ${oneLine(p.notes, NOTE_EXCERPT)}` : "";
    lines.push(
      `- #${p.id} ${p.title} | ${p.difficulty} | ${p.status} | ${p.cats ?? "uncategorized"} | added ${day(p.created_at)}` +
        ` | updated ${day(p.updated_at)}${p.solved_at ? ` | solved ${day(p.solved_at)}` : ""}${notes}`,
    );
  }

  lines.push("", "## Activity in the last 30 days (newest first)");
  if (events.length === 0) lines.push("(none)");
  for (const e of events)
    lines.push(`- ${day(e.at)}: ${e.kind === "added" ? `added #${e.id} ${e.title} as ${e.status}` : `marked #${e.id} ${e.title} ${e.status}`}`);

  return `<practice_log>\n${lines.join("\n")}\n</practice_log>\n\nWhat should I work on next?`;
}

const masteryLabel = (m: unknown) => MASTERY_LEVELS.find((l) => l.value === m)?.label ?? "Not Learned";

const norm = (s: string) => s.trim().toLowerCase();

/** Attach category ids, drop ids the model made up, and mark suggestions the user has since added. */
function resolve(id: number, createdAt: string, raw: RawRecommendation): Recommendation {
  const categoryIds = new Map(
    (db.prepare("SELECT id, name FROM categories").all() as Row[]).map((r) => [norm(r.name as string), r.id as number]),
  );
  const problemRows = db.prepare("SELECT id, title FROM problems").all() as Row[];
  const titles = new Map(problemRows.map((r) => [r.id as number, r.title as string]));
  const tracked = new Set(problemRows.map((r) => norm(r.title as string)));

  return {
    id,
    createdAt,
    summary: raw.summary,
    focusAreas: raw.focusAreas.map((f) => ({ ...f, categoryId: categoryIds.get(norm(f.category)) ?? null })),
    revisit: raw.revisit
      .filter((r) => titles.has(r.problemId))
      .map((r) => ({ problemId: r.problemId, title: titles.get(r.problemId)!, reason: r.reason })),
    newProblems: raw.newProblems.map((n) => ({
      ...n,
      categoryId: categoryIds.get(norm(n.category)) ?? null,
      added: tracked.has(norm(n.title)),
    })),
  };
}

export function latestRecommendation(): Recommendation | null {
  const row = db.prepare("SELECT id, data, created_at FROM recommendations ORDER BY id DESC LIMIT 1").get() as Row | undefined;
  if (!row) return null;
  return resolve(row.id as number, row.created_at as string, JSON.parse(row.data as string));
}

export async function createRecommendation(): Promise<Recommendation> {
  const raw = await generateRecommendations(buildProfile());
  db.prepare("INSERT INTO recommendations (data) VALUES (?)").run(JSON.stringify(raw));
  // Keep only a short history.
  db.prepare("DELETE FROM recommendations WHERE id NOT IN (SELECT id FROM recommendations ORDER BY id DESC LIMIT 10)").run();
  return latestRecommendation()!;
}
