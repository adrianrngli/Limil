import express, { type Request, type Response, type NextFunction } from "express";
import path from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { db, tx } from "./db.ts";
import { streamExplanation, describeLlmError } from "./llm.ts";
import { createRecommendation, latestRecommendation } from "./recommend.ts";
import {
  DIFFICULTIES,
  MASTERY_LEVELS,
  STATUSES,
  type Category,
  type ChatMessage,
  type Problem,
  type ProblemInput,
  type ScratchData,
} from "../shared/types.ts";

const app = express();
app.use(express.json({ limit: "10mb" }));

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const idParam = (req: Request, name = "id"): number => {
  const id = Number(req.params[name]);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, `Invalid ${name}`);
  return id;
};

// ---------- Row mapping ----------

type Row = Record<string, unknown>;

function toProblem(row: Row): Problem {
  return {
    id: row.id as number,
    title: row.title as string,
    url: row.url as string,
    difficulty: row.difficulty as Problem["difficulty"],
    status: row.status as Problem["status"],
    description: row.description as string,
    notes: row.notes as string,
    categoryIds: row.category_ids ? String(row.category_ids).split(",").map(Number) : [],
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    solvedAt: (row.solved_at as string | null) ?? null,
  };
}

const PROBLEM_SELECT = `
  SELECT p.*, (SELECT group_concat(category_id) FROM problem_categories pc WHERE pc.problem_id = p.id) AS category_ids
  FROM problems p`;

function getProblem(id: number): Problem {
  const row = db.prepare(`${PROBLEM_SELECT} WHERE p.id = ?`).get(id) as Row | undefined;
  if (!row) throw new HttpError(404, "Problem not found");
  return toProblem(row);
}

function validateProblemInput(body: unknown, requireTitle: boolean): ProblemInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const out: ProblemInput = {};
  if (b.title !== undefined) {
    if (typeof b.title !== "string" || !b.title.trim()) throw new HttpError(400, "Title is required");
    out.title = b.title.trim();
  } else if (requireTitle) {
    throw new HttpError(400, "Title is required");
  }
  for (const key of ["url", "description", "notes"] as const) {
    if (b[key] !== undefined) {
      if (typeof b[key] !== "string") throw new HttpError(400, `${key} must be a string`);
      out[key] = b[key] as string;
    }
  }
  if (b.difficulty !== undefined) {
    if (!DIFFICULTIES.includes(b.difficulty as never)) throw new HttpError(400, "Invalid difficulty");
    out.difficulty = b.difficulty as Problem["difficulty"];
  }
  if (b.status !== undefined) {
    if (!STATUSES.includes(b.status as never)) throw new HttpError(400, "Invalid status");
    out.status = b.status as Problem["status"];
  }
  if (b.categoryIds !== undefined) {
    if (!Array.isArray(b.categoryIds) || !b.categoryIds.every((n) => Number.isInteger(n)))
      throw new HttpError(400, "categoryIds must be an array of ids");
    out.categoryIds = [...new Set(b.categoryIds as number[])];
  }
  return out;
}

function setCategories(problemId: number, categoryIds: number[]) {
  db.prepare("DELETE FROM problem_categories WHERE problem_id = ?").run(problemId);
  const insert = db.prepare(
    "INSERT INTO problem_categories (problem_id, category_id) SELECT ?, id FROM categories WHERE id = ?",
  );
  for (const cid of categoryIds) insert.run(problemId, cid);
}

function logActivity(problemId: number, kind: "added" | "status", status: string) {
  db.prepare("INSERT INTO activity (problem_id, kind, status) VALUES (?, ?, ?)").run(problemId, kind, status);
}

// ---------- Categories ----------

app.get("/api/categories", (_req, res) => {
  const rows = db
    .prepare(
      `SELECT c.id, c.name, c.color, c.mastery,
              COUNT(p.id) AS total,
              COALESCE(SUM(p.status = 'solved'), 0) AS solved,
              COALESCE(SUM(p.status = 'attempted'), 0) AS attempted
       FROM categories c
       LEFT JOIN problem_categories pc ON pc.category_id = c.id
       LEFT JOIN problems p ON p.id = pc.problem_id
       GROUP BY c.id
       ORDER BY c.name COLLATE NOCASE`,
    )
    .all() as unknown as Category[];
  res.json(rows);
});

app.post("/api/categories", (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const color = typeof req.body?.color === "string" ? req.body.color : "#6366f1";
  if (!name) throw new HttpError(400, "Name is required");
  try {
    const r = db.prepare("INSERT INTO categories (name, color) VALUES (?, ?)").run(name, color);
    res.status(201).json({ id: Number(r.lastInsertRowid), name, color, mastery: "not_learned", total: 0, solved: 0, attempted: 0 });
  } catch (err) {
    if (String(err).includes("UNIQUE")) throw new HttpError(409, "A category with that name already exists");
    throw err;
  }
});

app.patch("/api/categories/:id", (req, res) => {
  const id = idParam(req);
  const { name, color, mastery } = req.body ?? {};
  if (mastery !== undefined) {
    if (!MASTERY_LEVELS.some((m) => m.value === mastery)) throw new HttpError(400, "Invalid mastery level");
    db.prepare("UPDATE categories SET mastery = ? WHERE id = ?").run(mastery, id);
  }
  if (name !== undefined) {
    if (typeof name !== "string" || !name.trim()) throw new HttpError(400, "Name is required");
    db.prepare("UPDATE categories SET name = ? WHERE id = ?").run(name.trim(), id);
  }
  if (typeof color === "string") db.prepare("UPDATE categories SET color = ? WHERE id = ?").run(color, id);
  res.json({ ok: true });
});

app.delete("/api/categories/:id", (req, res) => {
  db.prepare("DELETE FROM categories WHERE id = ?").run(idParam(req));
  res.status(204).end();
});

// ---------- Problems ----------

app.get("/api/problems", (req, res) => {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (req.query.category) {
    where.push("EXISTS (SELECT 1 FROM problem_categories pc WHERE pc.problem_id = p.id AND pc.category_id = ?)");
    params.push(Number(req.query.category));
  }
  if (req.query.uncategorized === "1") {
    where.push("NOT EXISTS (SELECT 1 FROM problem_categories pc WHERE pc.problem_id = p.id)");
  }
  if (typeof req.query.status === "string" && STATUSES.includes(req.query.status as never)) {
    where.push("p.status = ?");
    params.push(req.query.status);
  }
  if (typeof req.query.q === "string" && req.query.q.trim()) {
    where.push("(p.title LIKE ? OR p.notes LIKE ?)");
    const like = `%${req.query.q.trim()}%`;
    params.push(like, like);
  }
  const sql = `${PROBLEM_SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY p.updated_at DESC, p.id DESC`;
  const rows = db.prepare(sql).all(...params) as Row[];
  res.json(rows.map(toProblem));
});

app.get("/api/problems/:id", (req, res) => {
  res.json(getProblem(idParam(req)));
});

app.post("/api/problems", (req, res) => {
  const input = validateProblemInput(req.body, true);
  const id = tx(() => {
    const r = db
      .prepare(
        `INSERT INTO problems (title, url, difficulty, status, description, notes, solved_at)
         VALUES (?, ?, ?, ?, ?, ?, CASE WHEN ? = 'solved' THEN datetime('now') END)`,
      )
      .run(
        input.title!,
        input.url ?? "",
        input.difficulty ?? "Medium",
        input.status ?? "todo",
        input.description ?? "",
        input.notes ?? "",
        input.status ?? "todo",
      );
    const newId = Number(r.lastInsertRowid);
    setCategories(newId, input.categoryIds ?? []);
    logActivity(newId, "added", input.status ?? "todo");
    return newId;
  });
  res.status(201).json(getProblem(id));
});

app.patch("/api/problems/:id", (req, res) => {
  const id = idParam(req);
  const current = getProblem(id);
  const input = validateProblemInput(req.body, false);
  tx(() => {
    const sets: string[] = [];
    const params: (string | number)[] = [];
    for (const key of ["title", "url", "difficulty", "status", "description", "notes"] as const) {
      if (input[key] !== undefined) {
        sets.push(`${key} = ?`);
        params.push(input[key] as string);
      }
    }
    if (input.status && input.status !== current.status) {
      sets.push(input.status === "solved" ? "solved_at = datetime('now')" : "solved_at = NULL");
    }
    if (sets.length || input.categoryIds) {
      sets.push("updated_at = datetime('now')");
      db.prepare(`UPDATE problems SET ${sets.join(", ")} WHERE id = ?`).run(...params, id);
    }
    if (input.categoryIds) setCategories(id, input.categoryIds);
    if (input.status && input.status !== current.status) logActivity(id, "status", input.status);
  });
  res.json(getProblem(id));
});

app.delete("/api/problems/:id", (req, res) => {
  db.prepare("DELETE FROM problems WHERE id = ?").run(idParam(req));
  res.status(204).end();
});

// ---------- Stats ----------

app.get("/api/stats", (_req, res) => {
  const totals = db
    .prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(status = 'solved'), 0) AS solved,
              COALESCE(SUM(status = 'attempted'), 0) AS attempted
       FROM problems`,
    )
    .get();
  const byDifficulty = db
    .prepare(
      `SELECT difficulty, COUNT(*) AS total, COALESCE(SUM(status = 'solved'), 0) AS solved
       FROM problems GROUP BY difficulty`,
    )
    .all();
  res.json({ ...totals, byDifficulty });
});

// ---------- Scratch pad ----------

app.get("/api/problems/:id/scratch", (req, res) => {
  const id = idParam(req);
  getProblem(id);
  const row = db.prepare("SELECT data FROM scratchpads WHERE problem_id = ?").get(id) as Row | undefined;
  const data: ScratchData = row ? JSON.parse(row.data as string) : { shapes: [] };
  res.json(data);
});

app.put("/api/problems/:id/scratch", (req, res) => {
  const id = idParam(req);
  getProblem(id);
  if (!Array.isArray(req.body?.shapes)) throw new HttpError(400, "Expected { shapes: [] }");
  db.prepare(
    `INSERT INTO scratchpads (problem_id, data, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(problem_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
  ).run(id, JSON.stringify({ shapes: req.body.shapes }));
  res.json({ ok: true });
});

// ---------- AI explanation chat ----------

function getChat(problemId: number): ChatMessage[] {
  return db
    .prepare(
      "SELECT id, role, content, created_at AS createdAt FROM chat_messages WHERE problem_id = ? ORDER BY id",
    )
    .all(problemId) as unknown as ChatMessage[];
}

app.get("/api/problems/:id/chat", (req, res) => {
  res.json(getChat(idParam(req)));
});

app.delete("/api/problems/:id/chat", (req, res) => {
  db.prepare("DELETE FROM chat_messages WHERE problem_id = ?").run(idParam(req));
  res.status(204).end();
});

/** Streams the assistant reply as plain text; both turns are saved once it completes. */
app.post("/api/problems/:id/chat", async (req, res) => {
  const id = idParam(req);
  const problem = getProblem(id);
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  if (!message) throw new HttpError(400, "Message is required");

  const categoryNames = (
    db
      .prepare(
        "SELECT c.name FROM categories c JOIN problem_categories pc ON pc.category_id = c.id WHERE pc.problem_id = ?",
      )
      .all(id) as Row[]
  ).map((r) => r.name as string);

  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("X-Accel-Buffering", "no");

  try {
    const reply = await streamExplanation({
      problem,
      categoryNames,
      history: getChat(id),
      message,
      onText: (delta) => res.write(delta),
      signal: controller.signal,
    });
    tx(() => {
      const insert = db.prepare("INSERT INTO chat_messages (problem_id, role, content) VALUES (?, ?, ?)");
      insert.run(id, "user", message);
      insert.run(id, "assistant", reply);
    });
    res.end();
  } catch (err) {
    if (controller.signal.aborted) return;
    console.error("LLM error:", err);
    // Headers are already sent, so signal the failure in-band with a sentinel the client recognizes.
    res.write(`\n\n[[LIMIL_ERROR]]${describeLlmError(err)}`);
    res.end();
  }
});

// ---------- AI practice suggestions ----------

app.get("/api/recommendations/latest", (_req, res) => {
  res.json(latestRecommendation());
});

app.post("/api/recommendations", async (_req, res) => {
  try {
    res.status(201).json(await createRecommendation());
  } catch (err) {
    console.error("Recommendation error:", err);
    res.status(502).json({ error: describeLlmError(err) });
  }
});

// ---------- Static client (production) ----------

const here = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(here, "..", "dist");
if (process.env.NODE_ENV === "production" && existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(distDir, "index.html")));
}

// ---------- Errors ----------

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`Limil API listening on http://localhost:${port}`));
