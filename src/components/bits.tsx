import { MASTERY_LEVELS, type Category, type Difficulty, type Mastery, type Status } from "../../shared/types";

const NEXT_STATUS: Record<Status, Status> = { todo: "attempted", attempted: "solved", solved: "todo" };
const STATUS_LABEL: Record<Status, string> = { todo: "○ To do", attempted: "◐ Attempted", solved: "● Solved" };

/** Click to cycle todo → attempted → solved. */
export function StatusButton({ status, onChange }: { status: Status; onChange: (s: Status) => void }) {
  return (
    <button
      className={`status status-${status}`}
      title="Click to change status"
      onClick={() => onChange(NEXT_STATUS[status])}
    >
      {STATUS_LABEL[status]}
    </button>
  );
}

export function DifficultyTag({ difficulty }: { difficulty: Difficulty }) {
  return <span className={`diff diff-${difficulty.toLowerCase()}`}>{difficulty}</span>;
}

export function CategoryChips({ ids, categories }: { ids: number[]; categories: Category[] }) {
  return (
    <span className="chips">
      {ids.map((id) => {
        const c = categories.find((x) => x.id === id);
        return c ? (
          <span key={id} className="chip" style={{ borderColor: c.color, color: c.color }}>
            {c.name}
          </span>
        ) : null;
      })}
    </span>
  );
}

/** Toggleable chips for choosing categories. */
export function CategoryPicker({
  categories,
  value,
  onChange,
}: {
  categories: Category[];
  value: number[];
  onChange: (ids: number[]) => void;
}) {
  if (categories.length === 0) return <span className="muted small">Create categories in the sidebar first.</span>;
  return (
    <span className="chips">
      {categories.map((c) => {
        const on = value.includes(c.id);
        return (
          <button
            type="button"
            key={c.id}
            className={`chip toggle ${on ? "on" : ""}`}
            style={on ? { background: c.color, borderColor: c.color } : { borderColor: c.color, color: c.color }}
            onClick={() => onChange(on ? value.filter((v) => v !== c.id) : [...value, c.id])}
          >
            {c.name}
          </button>
        );
      })}
    </span>
  );
}

/** Self-rated mastery of a category, shown as a colored pill you can change. */
export function MasteryPicker({ value, onChange }: { value: Mastery; onChange: (m: Mastery) => void }) {
  return (
    <select
      className={`mastery mastery-${value}`}
      value={value}
      title="How well have you learned this category?"
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => onChange(e.target.value as Mastery)}
    >
      {MASTERY_LEVELS.map((m) => (
        <option key={m.value} value={m.value}>
          {m.label}
        </option>
      ))}
    </select>
  );
}
