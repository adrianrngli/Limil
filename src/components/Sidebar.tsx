import { useState } from "react";
import type { Category } from "../../shared/types";
import { api, type Stats } from "../api";
import ProgressBar from "./ProgressBar";

export type View = { kind: "home" } | { kind: "suggest" } | { kind: "all" } | { kind: "uncategorized" } | { kind: "category"; id: number };

const PALETTE = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#ec4899", "#8b5cf6", "#14b8a6"];

interface Props {
  categories: Category[];
  stats: Stats | null;
  view: View;
  onSelect: (v: View) => void;
  onChanged: () => void;
  onError: (msg: string) => void;
}

export default function Sidebar({ categories, stats, view, onSelect, onChanged, onError }: Props) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");

  async function addCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await api.createCategory(name.trim(), PALETTE[categories.length % PALETTE.length]);
      setName("");
      setAdding(false);
      onChanged();
    } catch (err) {
      onError((err as Error).message);
    }
  }

  async function renameCategory(c: Category) {
    const next = prompt("Rename category", c.name);
    if (!next?.trim() || next.trim() === c.name) return;
    try {
      await api.updateCategory(c.id, { name: next.trim() });
      onChanged();
    } catch (err) {
      onError((err as Error).message);
    }
  }

  async function deleteCategory(c: Category) {
    if (!confirm(`Delete category "${c.name}"? Problems in it are kept.`)) return;
    try {
      await api.deleteCategory(c.id);
      if (view.kind === "category" && view.id === c.id) onSelect({ kind: "all" });
      onChanged();
    } catch (err) {
      onError((err as Error).message);
    }
  }

  const isActive = (v: View) =>
    v.kind === view.kind && (v.kind !== "category" || (view.kind === "category" && v.id === view.id));

  return (
    <aside className="sidebar">
      <button className="brand" onClick={() => onSelect({ kind: "home" })}>
        Limil
      </button>

      {stats && (
        <div className="overall">
          <div className="overall-num">
            {stats.solved}
            <span className="muted"> / {stats.total} solved</span>
          </div>
          <ProgressBar solved={stats.solved} attempted={stats.attempted} total={stats.total} />
          <div className="diff-row">
            {(["Easy", "Medium", "Hard"] as const).map((d) => {
              const row = stats.byDifficulty.find((r) => r.difficulty === d);
              return (
                <span key={d} className={`diff diff-${d.toLowerCase()}`}>
                  {d} {row?.solved ?? 0}/{row?.total ?? 0}
                </span>
              );
            })}
          </div>
        </div>
      )}

      <nav className="nav">
        <button className={`nav-item ${isActive({ kind: "home" }) ? "active" : ""}`} onClick={() => onSelect({ kind: "home" })}>
          Home
        </button>
        <button
          className={`nav-item ${isActive({ kind: "suggest" }) ? "active" : ""}`}
          onClick={() => onSelect({ kind: "suggest" })}
        >
          ✦ AI suggestions
        </button>
        <button className={`nav-item ${isActive({ kind: "all" }) ? "active" : ""}`} onClick={() => onSelect({ kind: "all" })}>
          All problems
        </button>
        <button
          className={`nav-item ${isActive({ kind: "uncategorized" }) ? "active" : ""}`}
          onClick={() => onSelect({ kind: "uncategorized" })}
        >
          Uncategorized
        </button>
      </nav>

      <div className="section-title">
        Categories
        <button className="icon-btn" title="Add category" onClick={() => setAdding((a) => !a)}>
          +
        </button>
      </div>

      {adding && (
        <form className="add-cat" onSubmit={addCategory}>
          <input autoFocus placeholder="e.g. Sliding Window" value={name} onChange={(e) => setName(e.target.value)} />
        </form>
      )}

      <div className="cat-list">
        {categories.length === 0 && !adding && <p className="muted small">No categories yet. Add one with +.</p>}
        {categories.map((c) => (
          <div
            key={c.id}
            className={`cat ${isActive({ kind: "category", id: c.id }) ? "active" : ""}`}
            onClick={() => onSelect({ kind: "category", id: c.id })}
          >
            <div className="cat-head">
              <span className="dot" style={{ background: c.color }} />
              <span className="cat-name">{c.name}</span>
              <span className="cat-count muted">
                {c.solved}/{c.total}
              </span>
              <span className="cat-actions" onClick={(e) => e.stopPropagation()}>
                <button className="icon-btn" title="Rename" onClick={() => renameCategory(c)}>
                  ✎
                </button>
                <button className="icon-btn" title="Delete" onClick={() => deleteCategory(c)}>
                  ×
                </button>
              </span>
            </div>
            <ProgressBar solved={c.solved} attempted={c.attempted} total={c.total} color={c.color} />
          </div>
        ))}
      </div>
    </aside>
  );
}
