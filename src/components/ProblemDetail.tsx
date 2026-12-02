import { useEffect, useState } from "react";
import { DIFFICULTIES, type Category, type Difficulty, type Problem, type ProblemInput } from "../../shared/types";
import { api } from "../api";
import { CategoryPicker, StatusButton } from "./bits";
import ExplainPanel from "./ExplainPanel";
import ScratchPad from "./ScratchPad";

type Tab = "notes" | "ai" | "scratch";

interface Props {
  problemId: number;
  categories: Category[];
  onBack: () => void;
  onChanged: () => void;
  onError: (msg: string) => void;
}

export default function ProblemDetail({ problemId, categories, onBack, onChanged, onError }: Props) {
  const [problem, setProblem] = useState<Problem | null>(null);
  const [tab, setTab] = useState<Tab>("notes");
  const [draft, setDraft] = useState({ description: "", notes: "" });
  const [saved, setSaved] = useState(true);

  useEffect(() => {
    api
      .problem(problemId)
      .then((p) => {
        setProblem(p);
        setDraft({ description: p.description, notes: p.notes });
      })
      .catch((e) => onError(e.message));
  }, [problemId, onError]);

  async function update(input: ProblemInput) {
    try {
      const p = await api.updateProblem(problemId, input);
      setProblem(p);
      onChanged();
    } catch (e) {
      onError((e as Error).message);
    }
  }

  // Autosave the text fields shortly after typing stops.
  useEffect(() => {
    if (!problem || (draft.description === problem.description && draft.notes === problem.notes)) {
      setSaved(true);
      return;
    }
    setSaved(false);
    const t = setTimeout(async () => {
      try {
        const p = await api.updateProblem(problemId, draft);
        setProblem(p);
        setSaved(true);
      } catch (e) {
        onError((e as Error).message);
      }
    }, 600);
    return () => clearTimeout(t);
  }, [draft, problem, problemId, onError]);

  /** Save anything still pending (text fields, a title/link being edited), then go back. */
  async function done() {
    (document.activeElement as HTMLElement | null)?.blur();
    if (problem && (draft.description !== problem.description || draft.notes !== problem.notes)) {
      try {
        await api.updateProblem(problemId, draft);
      } catch (e) {
        onError((e as Error).message);
        return;
      }
    }
    onChanged();
    onBack();
  }

  async function remove() {
    if (!problem || !confirm(`Delete "${problem.title}"? This also deletes its scratch pad and AI chat.`)) return;
    try {
      await api.deleteProblem(problemId);
      onChanged();
      onBack();
    } catch (e) {
      onError((e as Error).message);
    }
  }

  if (!problem) return <div className="page muted">Loading…</div>;

  return (
    <div className={`page detail ${tab === "scratch" ? "wide" : ""}`}>
      <div className="detail-top">
        <button className="link-btn" onClick={onBack}>
          ← Back
        </button>
        <button className="btn primary small" onClick={done}>
          ✓ Done
        </button>
      </div>

      <header className="detail-head">
        <input
          className="title-input"
          defaultValue={problem.title}
          onBlur={(e) => {
            const t = e.target.value.trim();
            if (t && t !== problem.title) update({ title: t });
            else e.target.value = problem.title;
          }}
        />
        <div className="detail-meta">
          <StatusButton status={problem.status} onChange={(status) => update({ status })} />
          <select
            className={`diff-select diff-${problem.difficulty.toLowerCase()}`}
            value={problem.difficulty}
            onChange={(e) => update({ difficulty: e.target.value as Difficulty })}
          >
            {DIFFICULTIES.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
          <input
            className="url-input"
            placeholder="Problem link"
            defaultValue={problem.url}
            onBlur={(e) => e.target.value.trim() !== problem.url && update({ url: e.target.value.trim() })}
          />
          {problem.url && (
            <a className="btn small" href={problem.url} target="_blank" rel="noreferrer">
              Open ↗
            </a>
          )}
          <button className="btn small danger" onClick={remove}>
            Delete
          </button>
        </div>
        <CategoryPicker categories={categories} value={problem.categoryIds} onChange={(categoryIds) => update({ categoryIds })} />
      </header>

      <div className="tabs">
        {(
          [
            ["notes", "Notes"],
            ["ai", "Ask AI"],
            ["scratch", "Scratch pad"],
          ] as const
        ).map(([key, label]) => (
          <button key={key} className={`tab ${tab === key ? "active" : ""}`} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
        {tab === "notes" && <span className="save-state muted">{saved ? "Saved" : "Saving…"}</span>}
      </div>

      {tab === "notes" && (
        <div className="notes">
          <label>
            Problem statement
            <textarea
              rows={8}
              placeholder="Paste the problem statement here. The AI uses it when explaining."
              value={draft.description}
              onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
            />
          </label>
          <label>
            My notes
            <textarea
              rows={12}
              placeholder="Approach, edge cases, complexity, mistakes you made…"
              value={draft.notes}
              onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))}
            />
          </label>
        </div>
      )}
      {tab === "ai" && <ExplainPanel problemId={problemId} />}
      {tab === "scratch" && <ScratchPad problemId={problemId} onError={onError} />}
    </div>
  );
}
