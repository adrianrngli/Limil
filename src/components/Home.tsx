import { useEffect, useState } from "react";
import type { Category, Problem, Status } from "../../shared/types";
import { api } from "../api";
import ProblemForm from "./ProblemForm";
import ProblemTable from "./ProblemTable";
import ProgressBar from "./ProgressBar";
import type { View } from "./Sidebar";

interface Props {
  query: string;
  onQueryChange: (q: string) => void;
  categories: Category[];
  onSelect: (v: View) => void;
  onOpen: (id: number) => void;
  onChanged: () => void;
  onError: (msg: string) => void;
}

/** Landing screen: a card per category, plus a search across all questions. */
export default function Home({ query: q, onQueryChange: setQ, categories, onSelect, onOpen, onChanged, onError }: Props) {
  const [results, setResults] = useState<Problem[] | null>(null);
  const [creating, setCreating] = useState(false);
  const query = q.trim();

  useEffect(() => {
    if (!query) {
      setResults(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const list = await api.problems({ q: query });
        if (!cancelled) setResults(list);
      } catch (e) {
        onError((e as Error).message);
      }
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, onError]);

  async function setStatus(p: Problem, next: Status) {
    try {
      const updated = await api.updateProblem(p.id, { status: next });
      setResults((list) => list?.map((x) => (x.id === p.id ? updated : x)) ?? null);
      onChanged();
    } catch (e) {
      onError((e as Error).message);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>Your categories</h1>
        <button className="btn primary" onClick={() => setCreating(true)}>
          + Add problem
        </button>
      </header>

      <div className="toolbar">
        <input
          className="search big"
          type="search"
          placeholder="Search questions by title or notes…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setQ("")}
        />
      </div>

      {query ? (
        results === null ? (
          <p className="muted">Searching…</p>
        ) : results.length === 0 ? (
          <div className="empty">
            <p>No questions match “{query}”.</p>
          </div>
        ) : (
          <>
            <p className="muted small">
              {results.length} question{results.length === 1 ? "" : "s"} found
            </p>
            <ProblemTable problems={results} categories={categories} onOpen={onOpen} onStatus={setStatus} />
          </>
        )
      ) : categories.length === 0 ? (
        <div className="empty">
          <p>No categories yet. Add one from the sidebar with +.</p>
        </div>
      ) : (
        <div className="cat-grid">
          {categories.map((c) => {
            const pct = c.total ? Math.round((c.solved / c.total) * 100) : 0;
            return (
              <button key={c.id} className="cat-card" onClick={() => onSelect({ kind: "category", id: c.id })}>
                <div className="cat-card-head">
                  <span className="dot" style={{ background: c.color }} />
                  <span className="cat-card-name">{c.name}</span>
                </div>
                <div className="cat-card-stats">
                  <span className="cat-card-num">
                    {c.solved}
                    <span className="muted"> / {c.total} solved</span>
                  </span>
                  <span className="muted">{c.total ? `${pct}%` : "Empty"}</span>
                </div>
                <ProgressBar solved={c.solved} attempted={c.attempted} total={c.total} color={c.color} />
                {c.attempted > 0 && <span className="muted small">{c.attempted} in progress</span>}
              </button>
            );
          })}
        </div>
      )}

      {creating && (
        <ProblemForm
          categories={categories}
          initialCategoryIds={[]}
          onCancel={() => setCreating(false)}
          onSubmit={async (input) => {
            try {
              const created = await api.createProblem(input);
              setCreating(false);
              onChanged();
              onOpen(created.id);
            } catch (e) {
              onError((e as Error).message);
            }
          }}
        />
      )}
    </div>
  );
}
