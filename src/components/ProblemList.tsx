import { useEffect, useState } from "react";
import { STATUSES, type Category, type Problem, type Status } from "../../shared/types";
import { api } from "../api";
import type { View } from "./Sidebar";
import ProblemForm from "./ProblemForm";
import ProblemTable from "./ProblemTable";
import { MasteryPicker } from "./bits";

interface Props {
  view: View;
  categories: Category[];
  onOpen: (id: number) => void;
  onChanged: () => void;
  onError: (msg: string) => void;
}

export default function ProblemList({ view, categories, onOpen, onChanged, onError }: Props) {
  const [problems, setProblems] = useState<Problem[] | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<Status | "">("");
  const [creating, setCreating] = useState(false);

  const category = view.kind === "category" ? categories.find((c) => c.id === view.id) : undefined;
  const title = view.kind === "all" || view.kind === "home" ? "All problems" : view.kind === "uncategorized" ? "Uncategorized" : category?.name ?? "";

  const filterKey = JSON.stringify({ view, q, status });
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const list = await api.problems({
          category: view.kind === "category" ? view.id : view.kind === "uncategorized" ? "uncategorized" : undefined,
          status: status || undefined,
          q: q || undefined,
        });
        if (!cancelled) setProblems(list);
      } catch (e) {
        onError((e as Error).message);
      }
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey]);

  async function setProblemStatus(p: Problem, next: Status) {
    try {
      const updated = await api.updateProblem(p.id, { status: next });
      setProblems((list) => list?.map((x) => (x.id === p.id ? updated : x)) ?? null);
      onChanged();
    } catch (e) {
      onError((e as Error).message);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>
            {category && <span className="dot big" style={{ background: category.color }} />}
            {title}
          </h1>
          {category && (
            <p className="muted cat-subhead">
              <MasteryPicker
                value={category.mastery}
                onChange={async (mastery) => {
                  try {
                    await api.updateCategory(category.id, { mastery });
                    onChanged();
                  } catch (e) {
                    onError((e as Error).message);
                  }
                }}
              />
              {category.solved} of {category.total} solved
              {category.total > 0 && ` · ${Math.round((category.solved / category.total) * 100)}%`}
            </p>
          )}
        </div>
        <button className="btn primary" onClick={() => setCreating(true)}>
          + Add problem
        </button>
      </header>

      <div className="toolbar">
        <input className="search" placeholder="Search titles and notes…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value as Status | "")}>
          <option value="">Any status</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {problems === null ? (
        <p className="muted">Loading…</p>
      ) : problems.length === 0 ? (
        <div className="empty">
          <p>No problems here yet.</p>
          <button className="btn" onClick={() => setCreating(true)}>
            Add your first problem
          </button>
        </div>
      ) : (
        <ProblemTable problems={problems} categories={categories} onOpen={onOpen} onStatus={setProblemStatus} />
      )}

      {creating && (
        <ProblemForm
          categories={categories}
          initialCategoryIds={view.kind === "category" ? [view.id] : []}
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
