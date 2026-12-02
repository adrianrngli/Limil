import type { Category, Problem, Status } from "../../shared/types";
import { CategoryChips, DifficultyTag, StatusButton } from "./bits";

interface Props {
  problems: Problem[];
  categories: Category[];
  onOpen: (id: number) => void;
  onStatus: (p: Problem, next: Status) => void;
}

export default function ProblemTable({ problems, categories, onOpen, onStatus }: Props) {
  return (
    <table className="problems">
      <thead>
        <tr>
          <th style={{ width: 110 }}>Status</th>
          <th>Title</th>
          <th style={{ width: 90 }}>Difficulty</th>
          <th>Categories</th>
        </tr>
      </thead>
      <tbody>
        {problems.map((p) => (
          <tr key={p.id} onClick={() => onOpen(p.id)}>
            <td onClick={(e) => e.stopPropagation()}>
              <StatusButton status={p.status} onChange={(s) => onStatus(p, s)} />
            </td>
            <td className="title-cell">{p.title}</td>
            <td>
              <DifficultyTag difficulty={p.difficulty} />
            </td>
            <td>
              <CategoryChips ids={p.categoryIds} categories={categories} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
