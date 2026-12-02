import { useState } from "react";
import { DIFFICULTIES, STATUSES, type Category, type Difficulty, type ProblemInput, type Status } from "../../shared/types";
import { CategoryPicker } from "./bits";

interface Props {
  categories: Category[];
  initialCategoryIds: number[];
  onCancel: () => void;
  onSubmit: (input: ProblemInput) => void | Promise<void>;
}

/** Guess a readable title from a LeetCode-style URL, e.g. /problems/two-sum/ → "Two Sum". */
function titleFromUrl(url: string): string {
  const m = url.match(/\/problems\/([a-z0-9-]+)/i);
  if (!m) return "";
  return m[1]
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export default function ProblemForm({ categories, initialCategoryIds, onCancel, onSubmit }: Props) {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty>("Medium");
  const [status, setStatus] = useState<Status>("todo");
  const [categoryIds, setCategoryIds] = useState<number[]>(initialCategoryIds);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    try {
      await onSubmit({ title: title.trim(), url: url.trim(), difficulty, status, categoryIds, description });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <form
        className="modal"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={submit}
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel();
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.requestSubmit();
        }}
      >
        <h2>Add problem</h2>

        <label>
          Link
          <input
            placeholder="https://leetcode.com/problems/two-sum/"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              if (!title) setTitle(titleFromUrl(e.target.value));
            }}
          />
        </label>

        <label>
          Title *
          <input autoFocus required value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>

        <div className="row">
          <label>
            Difficulty
            <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as Difficulty)}>
              {DIFFICULTIES.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          <label>
            Status
            <select value={status} onChange={(e) => setStatus(e.target.value as Status)}>
              {STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="field">
          <span className="field-label">Categories</span>
          <CategoryPicker categories={categories} value={categoryIds} onChange={setCategoryIds} />
        </div>

        <label>
          Problem statement <span className="muted">(optional, helps the AI explain it)</span>
          <textarea rows={6} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>

        <div className="modal-actions">
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy || !title.trim()} title="Confirm (⌘/Ctrl + Enter)">
            {busy ? "Adding…" : "✓ Confirm"}
          </button>
        </div>
      </form>
    </div>
  );
}
