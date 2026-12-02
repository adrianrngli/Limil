import { useCallback, useEffect, useRef, useState } from "react";
import type { Shape } from "../../shared/types";
import { api } from "../api";

type Tool = "select" | "pen" | "eraser" | "rect" | "ellipse" | "arrow" | "text";
type Pt = [number, number];

const TOOLS: { key: Tool; label: string; shortcut: string }[] = [
  { key: "select", label: "Select / pan", shortcut: "v" },
  { key: "pen", label: "Pen", shortcut: "p" },
  { key: "eraser", label: "Eraser", shortcut: "e" },
  { key: "rect", label: "Box", shortcut: "r" },
  { key: "ellipse", label: "Node", shortcut: "o" },
  { key: "arrow", label: "Arrow", shortcut: "a" },
  { key: "text", label: "Text", shortcut: "t" },
];
const COLORS = ["#1f2937", "#2563eb", "#dc2626", "#16a34a", "#d97706", "#9333ea"];
const CELL = 48;
const NODE = 44;

const uid = () => Math.random().toString(36).slice(2, 10);

// ---------- Geometry helpers ----------

function translate(s: Shape, dx: number, dy: number): Shape {
  switch (s.type) {
    case "stroke":
      return { ...s, points: s.points.map(([x, y]) => [x + dx, y + dy] as Pt) };
    case "arrow":
      return { ...s, x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy };
    default:
      return { ...s, x: s.x + dx, y: s.y + dy };
  }
}

function normRect(a: Pt, b: Pt) {
  return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) };
}

/** Arrow between two circle centers, trimmed so it starts/ends at the circles' edges. */
function edgeArrow(from: Pt, to: Pt, r: number, color: string): Shape {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  return {
    id: uid(),
    type: "arrow",
    x1: from[0] + ux * r,
    y1: from[1] + uy * r,
    x2: to[0] - ux * r,
    y2: to[1] - uy * r,
    color,
  };
}

const parseList = (s: string) =>
  s
    .split(/[,\s]+/)
    .map((v) => v.trim())
    .filter((v) => v.length > 0);

// ---------- Data structure templates ----------

function arrayTemplate(values: string[], at: Pt, color: string): Shape[] {
  const x0 = at[0] - (values.length * CELL) / 2;
  const y0 = at[1] - CELL / 2;
  return values.flatMap((v, i): Shape[] => [
    { id: uid(), type: "rect", x: x0 + i * CELL, y: y0, w: CELL, h: CELL, color, label: v },
    { id: uid(), type: "text", x: x0 + i * CELL + CELL / 2, y: y0 + CELL + 16, text: String(i), color: "#9ca3af", size: 12 },
  ]);
}

function linkedListTemplate(values: string[], at: Pt, color: string): Shape[] {
  const gap = 40;
  const step = NODE + gap;
  const x0 = at[0] - (values.length * step - gap) / 2;
  const shapes: Shape[] = [];
  values.forEach((v, i) => {
    shapes.push({ id: uid(), type: "ellipse", x: x0 + i * step, y: at[1] - NODE / 2, w: NODE, h: NODE, color, label: v });
    if (i > 0) {
      const y = at[1];
      shapes.push({ id: uid(), type: "arrow", x1: x0 + (i - 1) * step + NODE, y1: y, x2: x0 + i * step, y2: y, color });
    }
  });
  return shapes;
}

/** Level-order input, LeetCode style: "1,2,3,null,5". */
function treeTemplate(values: string[], at: Pt, color: string): Shape[] {
  type N = { val: string; depth: number; pos: number; left?: N; right?: N };
  if (values.length === 0 || values[0] === "null") return [];
  const root: N = { val: values[0], depth: 0, pos: 0 };
  const queue: N[] = [root];
  const nodes: N[] = [root];
  let i = 1;
  while (queue.length && i < values.length) {
    const node = queue.shift()!;
    for (const side of ["left", "right"] as const) {
      if (i >= values.length) break;
      const v = values[i++];
      if (v !== "null" && v !== "") {
        const child: N = { val: v, depth: node.depth + 1, pos: node.pos * 2 + (side === "right" ? 1 : 0) };
        node[side] = child;
        queue.push(child);
        nodes.push(child);
      }
    }
  }
  const maxDepth = Math.max(...nodes.map((n) => n.depth));
  const width = Math.pow(2, maxDepth) * (NODE + 12);
  const levelGap = 80;
  const center = (n: N): Pt => {
    const slots = Math.pow(2, n.depth);
    return [at[0] - width / 2 + ((n.pos + 0.5) * width) / slots, at[1] - (maxDepth * levelGap) / 2 + n.depth * levelGap];
  };
  const shapes: Shape[] = [];
  for (const n of nodes) {
    const c = center(n);
    shapes.push({ id: uid(), type: "ellipse", x: c[0] - NODE / 2, y: c[1] - NODE / 2, w: NODE, h: NODE, color, label: n.val });
    for (const child of [n.left, n.right]) if (child) shapes.push(edgeArrow(c, center(child), NODE / 2, color));
  }
  return shapes;
}

/** Rows separated by ";" or newlines, cells by commas or spaces. */
function gridTemplate(text: string, at: Pt, color: string): Shape[] {
  const rows = text
    .split(/[;\n]/)
    .map(parseList)
    .filter((r) => r.length > 0);
  const cols = Math.max(0, ...rows.map((r) => r.length));
  const x0 = at[0] - (cols * CELL) / 2;
  const y0 = at[1] - (rows.length * CELL) / 2;
  return rows.flatMap((r, ri) =>
    r.map((v, ci): Shape => ({ id: uid(), type: "rect", x: x0 + ci * CELL, y: y0 + ri * CELL, w: CELL, h: CELL, color, label: v })),
  );
}

// ---------- Rendering ----------

function ShapeView({ s, selected }: { s: Shape; selected: boolean }) {
  const sel = selected ? { filter: "drop-shadow(0 0 3px #3b82f6)" } : undefined;
  switch (s.type) {
    case "stroke": {
      const d = s.points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ");
      return (
        <g data-id={s.id} style={sel}>
          <path d={d} stroke="transparent" strokeWidth={14} fill="none" />
          <path d={d} stroke={s.color} strokeWidth={s.width} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );
    }
    case "rect":
    case "ellipse":
      return (
        <g data-id={s.id} style={sel}>
          {s.type === "rect" ? (
            <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={4} fill="white" stroke={s.color} strokeWidth={2} />
          ) : (
            <ellipse cx={s.x + s.w / 2} cy={s.y + s.h / 2} rx={s.w / 2} ry={s.h / 2} fill="white" stroke={s.color} strokeWidth={2} />
          )}
          {s.label && (
            <text x={s.x + s.w / 2} y={s.y + s.h / 2} fill={s.color} fontSize={16} textAnchor="middle" dominantBaseline="central">
              {s.label}
            </text>
          )}
        </g>
      );
    case "arrow": {
      const angle = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
      const head = 10;
      const p1: Pt = [s.x2 - head * Math.cos(angle - 0.4), s.y2 - head * Math.sin(angle - 0.4)];
      const p2: Pt = [s.x2 - head * Math.cos(angle + 0.4), s.y2 - head * Math.sin(angle + 0.4)];
      return (
        <g data-id={s.id} style={sel}>
          <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke="transparent" strokeWidth={14} />
          <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={s.color} strokeWidth={2} />
          <polygon points={`${s.x2},${s.y2} ${p1[0]},${p1[1]} ${p2[0]},${p2[1]}`} fill={s.color} />
        </g>
      );
    }
    case "text":
      return (
        <text data-id={s.id} style={sel} x={s.x} y={s.y} fill={s.color} fontSize={s.size} textAnchor="middle" dominantBaseline="central">
          {s.text}
        </text>
      );
  }
}

// ---------- Component ----------

type Interaction =
  | { kind: "none" }
  | { kind: "draw"; start: Pt }
  | { kind: "move"; id: string; start: Pt; before: Shape[] }
  | { kind: "pan"; startClient: Pt; startView: { x: number; y: number } }
  | { kind: "erase"; before: Shape[] };

export default function ScratchPad({ problemId, onError }: { problemId: number; onError: (msg: string) => void }) {
  const [shapes, setShapes] = useState<Shape[] | null>(null);
  const [draft, setDraftState] = useState<Shape | null>(null);
  const draftRef = useRef<Shape | null>(null);
  const setDraft = (next: Shape | null | ((d: Shape | null) => Shape | null)) => {
    draftRef.current = typeof next === "function" ? next(draftRef.current) : next;
    setDraftState(draftRef.current);
  };
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState(COLORS[0]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  const [undoStack, setUndo] = useState<Shape[][]>([]);
  const [redoStack, setRedo] = useState<Shape[][]>([]);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "dirty">("saved");

  const svgRef = useRef<SVGSVGElement>(null);
  const interaction = useRef<Interaction>({ kind: "none" });
  const shapesRef = useRef<Shape[]>([]);
  shapesRef.current = shapes ?? [];
  const dirtyRef = useRef(false);

  // ---- Load & autosave ----
  useEffect(() => {
    api
      .scratch(problemId)
      .then((d) => setShapes(d.shapes))
      .catch((e) => onError(e.message));
  }, [problemId, onError]);

  const save = useCallback(async () => {
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    setSaveState("saving");
    try {
      await api.saveScratch(problemId, { shapes: shapesRef.current });
      setSaveState(dirtyRef.current ? "dirty" : "saved");
    } catch (e) {
      dirtyRef.current = true;
      setSaveState("dirty");
      onError((e as Error).message);
    }
  }, [problemId, onError]);

  useEffect(() => {
    if (!dirtyRef.current) return;
    const t = setTimeout(save, 700);
    return () => clearTimeout(t);
  }, [shapes, save]);

  // Flush pending edits when leaving the tab.
  useEffect(() => () => void save(), [save]);

  /** Replace shapes and record an undo step. */
  const commit = useCallback((next: Shape[], before: Shape[] = shapesRef.current) => {
    setUndo((u) => [...u.slice(-99), before]);
    setRedo([]);
    shapesRef.current = next;
    dirtyRef.current = true;
    setSaveState("dirty");
    setShapes(next);
  }, []);

  /** Replace shapes without an undo step (live drag / erase previews). */
  const setLive = (next: Shape[]) => {
    shapesRef.current = next;
    dirtyRef.current = true;
    setShapes(next);
  };

  const restore = (next: Shape[]) => {
    shapesRef.current = next;
    dirtyRef.current = true;
    setSaveState("dirty");
    setShapes(next);
    setSelectedId(null);
  };

  const undo = useCallback(() => {
    if (!undoStack.length) return;
    setRedo((r) => [...r, shapesRef.current]);
    setUndo(undoStack.slice(0, -1));
    restore(undoStack[undoStack.length - 1]);
  }, [undoStack]);

  const redo = useCallback(() => {
    if (!redoStack.length) return;
    setUndo((u) => [...u, shapesRef.current]);
    setRedo(redoStack.slice(0, -1));
    restore(redoStack[redoStack.length - 1]);
  }, [redoStack]);

  // ---- Coordinates ----
  const toWorld = (clientX: number, clientY: number): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    return [(clientX - r.left) / view.scale + view.x, (clientY - r.top) / view.scale + view.y];
  };
  const viewCenter = (): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    return [view.x + r.width / 2 / view.scale, view.y + r.height / 2 / view.scale];
  };
  const hitId = (clientX: number, clientY: number): string | null =>
    (document.elementFromPoint(clientX, clientY) as Element | null)?.closest("[data-id]")?.getAttribute("data-id") ?? null;

  // ---- Keyboard ----
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
        e.preventDefault();
        commit(shapesRef.current.filter((s) => s.id !== selectedId));
        setSelectedId(null);
      } else if (!mod) {
        const t = TOOLS.find((t) => t.shortcut === e.key.toLowerCase());
        if (t) setTool(t.key);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo, commit, selectedId]);

  // ---- Pointer handling ----
  function onPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 && e.button !== 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toWorld(e.clientX, e.clientY);

    // Middle mouse always pans.
    if (e.button === 1 || tool === "select") {
      const id = e.button === 0 ? hitId(e.clientX, e.clientY) : null;
      if (id) {
        setSelectedId(id);
        interaction.current = { kind: "move", id, start: p, before: shapesRef.current };
      } else {
        setSelectedId(null);
        interaction.current = { kind: "pan", startClient: [e.clientX, e.clientY], startView: { x: view.x, y: view.y } };
      }
      return;
    }

    setSelectedId(null);
    switch (tool) {
      case "pen":
        setDraft({ id: uid(), type: "stroke", points: [p], color, width: 2.5 });
        interaction.current = { kind: "draw", start: p };
        break;
      case "rect":
      case "ellipse":
        setDraft({ id: uid(), type: tool, x: p[0], y: p[1], w: 0, h: 0, color });
        interaction.current = { kind: "draw", start: p };
        break;
      case "arrow":
        setDraft({ id: uid(), type: "arrow", x1: p[0], y1: p[1], x2: p[0], y2: p[1], color });
        interaction.current = { kind: "draw", start: p };
        break;
      case "eraser": {
        interaction.current = { kind: "erase", before: shapesRef.current };
        const id = hitId(e.clientX, e.clientY);
        if (id) setLive(shapesRef.current.filter((s) => s.id !== id));
        break;
      }
      case "text": {
        interaction.current = { kind: "none" };
        const text = prompt("Text");
        if (text?.trim()) commit([...shapesRef.current, { id: uid(), type: "text", x: p[0], y: p[1], text: text.trim(), color, size: 18 }]);
        break;
      }
    }
  }

  function onPointerMove(e: React.PointerEvent<SVGSVGElement>) {
    const it = interaction.current;
    if (it.kind === "none") return;
    const p = toWorld(e.clientX, e.clientY);

    if (it.kind === "pan") {
      setView((v) => ({
        ...v,
        x: it.startView.x - (e.clientX - it.startClient[0]) / v.scale,
        y: it.startView.y - (e.clientY - it.startClient[1]) / v.scale,
      }));
    } else if (it.kind === "move") {
      const dx = p[0] - it.start[0];
      const dy = p[1] - it.start[1];
      setLive(it.before.map((s) => (s.id === it.id ? translate(s, dx, dy) : s)));
    } else if (it.kind === "erase") {
      const id = hitId(e.clientX, e.clientY);
      if (id) setLive(shapesRef.current.filter((s) => s.id !== id));
    } else if (it.kind === "draw") {
      setDraft((d) => {
        if (!d) return d;
        if (d.type === "stroke") return { ...d, points: [...d.points, p] };
        if (d.type === "arrow") return { ...d, x2: p[0], y2: p[1] };
        if (d.type === "rect" || d.type === "ellipse") return { ...d, ...normRect(it.start, p) };
        return d;
      });
    }
  }

  function onPointerUp() {
    const it = interaction.current;
    interaction.current = { kind: "none" };

    if (it.kind === "move" || it.kind === "erase") {
      if (shapesRef.current !== it.before) commit(shapesRef.current, it.before);
      return;
    }
    const draft = draftRef.current;
    if (it.kind !== "draw" || !draft) return;

    let shape: Shape | null = draft;
    if ((draft.type === "rect" || draft.type === "ellipse") && draft.w < 6 && draft.h < 6) {
      // A click (no drag) drops a default-sized box/node and asks for its value.
      const size = draft.type === "rect" ? CELL : NODE;
      const label = prompt("Value (optional)") ?? undefined;
      shape = { ...draft, x: it.start[0] - size / 2, y: it.start[1] - size / 2, w: size, h: size, label: label || undefined };
    } else if (draft.type === "arrow" && Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) < 6) {
      shape = null;
    }
    setDraft(null);
    if (shape) commit([...shapesRef.current, shape]);
  }

  function onDoubleClick(e: React.MouseEvent) {
    const id = hitId(e.clientX, e.clientY);
    const s = shapesRef.current.find((x) => x.id === id);
    if (!s) return;
    if (s.type === "rect" || s.type === "ellipse") {
      const label = prompt("Value", s.label ?? "");
      if (label !== null) commit(shapesRef.current.map((x) => (x.id === s.id ? { ...s, label: label || undefined } : x)));
    } else if (s.type === "text") {
      const text = prompt("Text", s.text);
      if (text !== null)
        commit(text.trim() ? shapesRef.current.map((x) => (x.id === s.id ? { ...s, text } : x)) : shapesRef.current.filter((x) => x.id !== s.id));
    }
  }

  function onWheel(e: React.WheelEvent) {
    if (e.ctrlKey || e.metaKey) {
      // Pinch / ctrl+wheel zooms around the cursor.
      const [wx, wy] = toWorld(e.clientX, e.clientY);
      setView((v) => {
        const scale = Math.min(4, Math.max(0.25, v.scale * Math.exp(-e.deltaY * 0.01)));
        const r = svgRef.current!.getBoundingClientRect();
        return { scale, x: wx - (e.clientX - r.left) / scale, y: wy - (e.clientY - r.top) / scale };
      });
    } else {
      setView((v) => ({ ...v, x: v.x + e.deltaX / v.scale, y: v.y + e.deltaY / v.scale }));
    }
  }

  // Block the page from scrolling/zooming while the cursor is over the canvas.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const stop = (e: WheelEvent) => e.preventDefault();
    el.addEventListener("wheel", stop, { passive: false });
    return () => el.removeEventListener("wheel", stop);
  }, [shapes === null]);

  // ---- Templates ----
  function insert(kind: "array" | "list" | "tree" | "grid") {
    const examples = { array: "3, 1, 4, 1, 5, 9", list: "1, 2, 3, 4", tree: "1, 2, 3, null, 5, 6, 7", grid: "1 0 1; 0 1 0; 1 1 0" };
    const questions = {
      array: "Array values (comma separated)",
      list: "Linked list values (comma separated)",
      tree: "Binary tree in level order (use null for gaps)",
      grid: "Grid rows separated by ';' (cells by spaces or commas)",
    };
    const input = prompt(questions[kind], examples[kind]);
    if (!input?.trim()) return;
    const at = viewCenter();
    const made =
      kind === "array"
        ? arrayTemplate(parseList(input), at, color)
        : kind === "list"
          ? linkedListTemplate(parseList(input), at, color)
          : kind === "tree"
            ? treeTemplate(parseList(input), at, color)
            : gridTemplate(input, at, color);
    if (made.length) commit([...shapesRef.current, ...made]);
  }

  if (shapes === null) return <p className="muted">Loading scratch pad…</p>;

  const cursor = tool === "select" ? "grab" : tool === "eraser" ? "cell" : tool === "text" ? "text" : "crosshair";

  return (
    <div className="scratch">
      <div className="scratch-toolbar">
        <div className="tool-group">
          {TOOLS.map((t) => (
            <button
              key={t.key}
              className={`tool ${tool === t.key ? "active" : ""}`}
              title={`${t.label} (${t.shortcut.toUpperCase()})`}
              onClick={() => setTool(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="tool-group">
          {COLORS.map((c) => (
            <button
              key={c}
              className={`swatch ${color === c ? "active" : ""}`}
              style={{ background: c }}
              title={c}
              onClick={() => {
                setColor(c);
                if (selectedId)
                  commit(shapesRef.current.map((s) => (s.id === selectedId ? ({ ...s, color: c } as Shape) : s)));
              }}
            />
          ))}
        </div>
        <div className="tool-group">
          <span className="muted small">Insert:</span>
          <button className="tool" onClick={() => insert("array")}>
            Array
          </button>
          <button className="tool" onClick={() => insert("list")}>
            Linked list
          </button>
          <button className="tool" onClick={() => insert("tree")}>
            Binary tree
          </button>
          <button className="tool" onClick={() => insert("grid")}>
            Grid
          </button>
        </div>
        <div className="tool-group">
          <button className="tool" disabled={!undoStack.length} onClick={undo} title="Undo (⌘Z)">
            ↶
          </button>
          <button className="tool" disabled={!redoStack.length} onClick={redo} title="Redo (⇧⌘Z)">
            ↷
          </button>
          <button
            className="tool"
            onClick={() => {
              if (shapes.length && confirm("Clear the whole scratch pad?")) commit([]);
            }}
          >
            Clear
          </button>
          <button className="tool" title="Reset view" onClick={() => setView({ x: 0, y: 0, scale: 1 })}>
            {Math.round(view.scale * 100)}%
          </button>
          <span className="muted small save-state">{saveState === "saved" ? "Saved" : "Saving…"}</span>
        </div>
      </div>

      <svg
        ref={svgRef}
        className="canvas"
        style={{ cursor }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
        onWheel={onWheel}
        onContextMenu={(e) => e.preventDefault()}
      >
        <defs>
          <pattern id="dots" width={24} height={24} patternUnits="userSpaceOnUse">
            <circle cx={1} cy={1} r={1} fill="#d1d5db" />
          </pattern>
        </defs>
        <g transform={`scale(${view.scale}) translate(${-view.x} ${-view.y})`}>
          <rect x={-50000} y={-50000} width={100000} height={100000} fill="url(#dots)" />
          {shapes.map((s) => (
            <ShapeView key={s.id} s={s} selected={s.id === selectedId} />
          ))}
          {draft && <ShapeView s={draft} selected={false} />}
        </g>
      </svg>
      <p className="muted small hint">
        Click with Box/Node to drop one and type its value · drag to size · double-click a shape to edit · Select tool:
        drag shapes or empty space to pan · scroll to pan, ⌘/Ctrl + scroll to zoom · Delete removes the selection
      </p>
    </div>
  );
}
