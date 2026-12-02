import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(here, "..", "data");
mkdirSync(dataDir, { recursive: true });

export const db = new DatabaseSync(process.env.LIMIL_DB ?? path.join(dataDir, "limil.db"));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS categories (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    color      TEXT NOT NULL DEFAULT '#6366f1',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS problems (
    id          INTEGER PRIMARY KEY,
    title       TEXT NOT NULL,
    url         TEXT NOT NULL DEFAULT '',
    difficulty  TEXT NOT NULL DEFAULT 'Medium' CHECK (difficulty IN ('Easy','Medium','Hard')),
    status      TEXT NOT NULL DEFAULT 'todo'   CHECK (status IN ('todo','attempted','solved')),
    description TEXT NOT NULL DEFAULT '',
    notes       TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
    solved_at   TEXT
  );

  -- A problem can belong to several categories (e.g. "Graphs" and "BFS").
  CREATE TABLE IF NOT EXISTS problem_categories (
    problem_id  INTEGER NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
    category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    PRIMARY KEY (problem_id, category_id)
  );

  CREATE TABLE IF NOT EXISTS scratchpads (
    problem_id INTEGER PRIMARY KEY REFERENCES problems(id) ON DELETE CASCADE,
    data       TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS chat_messages (
    id         INTEGER PRIMARY KEY,
    problem_id INTEGER NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
    role       TEXT NOT NULL CHECK (role IN ('user','assistant')),
    content    TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS chat_messages_problem ON chat_messages(problem_id, id);

  -- What the user did and when: the signal the AI suggestions are based on.
  CREATE TABLE IF NOT EXISTS activity (
    id         INTEGER PRIMARY KEY,
    problem_id INTEGER NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
    kind       TEXT NOT NULL CHECK (kind IN ('added','status')),
    status     TEXT NOT NULL,
    at         TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS activity_at ON activity(at);

  CREATE TABLE IF NOT EXISTS recommendations (
    id         INTEGER PRIMARY KEY,
    data       TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Columns added after the first release: add them to databases created before.
const categoryColumns = (db.prepare("PRAGMA table_info(categories)").all() as { name: string }[]).map((c) => c.name);
if (!categoryColumns.includes("mastery")) {
  db.exec(`ALTER TABLE categories ADD COLUMN mastery TEXT NOT NULL DEFAULT 'not_learned'
           CHECK (mastery IN ('not_learned','in_progress','proficient','mastered'))`);
}

const DEFAULT_CATEGORIES: [name: string, color: string][] = [
  ["Brute Force", "#64748b"],
  ["Sorting", "#0ea5e9"],
  ["Greedy", "#10b981"],
  ["Graphs", "#6366f1"],
  ["Math", "#f59e0b"],
  ["Prefix Sums", "#14b8a6"],
  ["Sliding Window", "#ec4899"],
  ["Binary Search", "#8b5cf6"],
  ["Trees", "#22c55e"],
  ["Dynamic Programming", "#ef4444"],
  ["Segment Trees", "#f97316"],
];

// Seed the default categories once per database (tracked with user_version), so a
// category the user deletes stays deleted. Existing names (case-insensitive) are skipped.
if ((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version < 1) {
  const insert = db.prepare("INSERT OR IGNORE INTO categories (name, color) VALUES (?, ?)");
  db.exec("BEGIN");
  for (const [name, color] of DEFAULT_CATEGORIES) insert.run(name, color);
  db.exec("PRAGMA user_version = 1");
  db.exec("COMMIT");
}

/** Run `fn` inside a transaction. */
export function tx<T>(fn: () => T): T {
  db.exec("BEGIN");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
