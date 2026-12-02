import { useEffect, useState } from "react";
import type { Category, Recommendation } from "../../shared/types";
import { api } from "../api";
import { DifficultyTag } from "./bits";
import type { View } from "./Sidebar";

interface Props {
  categories: Category[];
  onSelect: (v: View) => void;
  onOpen: (id: number) => void;
  onChanged: () => void;
}

function timeAgo(sqliteTs: string): string {
  const then = new Date(sqliteTs.replace(" ", "T") + "Z").getTime();
  const mins = Math.round((Date.now() - then) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export default function Suggestions({ categories, onSelect, onOpen, onChanged }: Props) {
  const [rec, setRec] = useState<Recommendation | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .latestRecommendation()
      .then(setRec)
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!busy) return;
    setElapsed(0);
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      setRec(await api.createRecommendation());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function addProblem(i: number) {
    if (!rec) return;
    const n = rec.newProblems[i];
    try {
      await api.createProblem({
        title: n.title,
        url: n.url,
        difficulty: n.difficulty,
        status: "todo",
        categoryIds: n.categoryId ? [n.categoryId] : [],
      });
      setRec({ ...rec, newProblems: rec.newProblems.map((x, j) => (j === i ? { ...x, added: true } : x)) });
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const colorOf = (id: number | null) => categories.find((c) => c.id === id)?.color ?? "#9ca3af";

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>What to work on next</h1>
          <p className="muted">
            Claude looks at your categories, problem statuses, recent activity and notes, and suggests where to focus.
          </p>
        </div>
        <button className="btn primary" disabled={busy} onClick={generate}>
          {busy ? "Thinking…" : rec ? "Refresh suggestions" : "Get suggestions"}
        </button>
      </header>

      {error && <div className="banner error inline">{error}</div>}

      {busy && (
        <div className="suggest-loading">
          <span className="spinner" /> Reviewing your practice log… {elapsed}s
          <span className="muted small"> (usually under a minute)</span>
        </div>
      )}

      {rec === undefined ? (
        <p className="muted">Loading…</p>
      ) : rec === null ? (
        !busy && (
          <div className="empty">
            <p>No suggestions yet. Click “Get suggestions” to have Claude review your activity.</p>
          </div>
        )
      ) : (
        <div className={`suggest ${busy ? "stale" : ""}`}>
          <p className="muted small">Generated {timeAgo(rec.createdAt)}</p>
          <p className="suggest-summary">{rec.summary}</p>

          {rec.focusAreas.length > 0 && (
            <section>
              <h3>Focus areas</h3>
              <div className="focus-grid">
                {rec.focusAreas.map((f, i) => (
                  <button
                    key={i}
                    className="focus-card"
                    style={{ borderLeftColor: colorOf(f.categoryId) }}
                    disabled={f.categoryId === null}
                    onClick={() => f.categoryId !== null && onSelect({ kind: "category", id: f.categoryId })}
                  >
                    <div className="focus-head">
                      <strong>{f.category}</strong>
                      <span className={`prio prio-${f.priority}`}>{f.priority}</span>
                    </div>
                    <span className="muted">{f.reason}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {rec.revisit.length > 0 && (
            <section>
              <h3>Revisit from your list</h3>
              <ul className="suggest-list">
                {rec.revisit.map((r) => (
                  <li key={r.problemId}>
                    <button className="link-strong" onClick={() => onOpen(r.problemId)}>
                      {r.title}
                    </button>
                    <span className="muted"> · {r.reason}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {rec.newProblems.length > 0 && (
            <section>
              <h3>New problems to try</h3>
              <ul className="suggest-list">
                {rec.newProblems.map((n, i) => (
                  <li key={i} className="new-problem">
                    <div>
                      <div className="new-problem-title">
                        <strong>{n.title}</strong> <DifficultyTag difficulty={n.difficulty} />
                        <span className="chip" style={{ borderColor: colorOf(n.categoryId), color: colorOf(n.categoryId) }}>
                          {n.category}
                        </span>
                      </div>
                      <span className="muted">{n.reason}</span>
                    </div>
                    <div className="new-problem-actions">
                      {n.url && (
                        <a className="btn small" href={n.url} target="_blank" rel="noreferrer">
                          Open ↗
                        </a>
                      )}
                      {n.added ? (
                        <span className="added">✓ In your list</span>
                      ) : (
                        <button className="btn small primary" onClick={() => addProblem(i)}>
                          + Add to my list
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
