# Limil

Track competitive-programming / LeetCode problems by category, see your progress per category, ask Claude to explain a problem, and sketch data structures on a per-problem scratch pad.

## Run it

```bash
npm install
cp .env.example .env   # add ANTHROPIC_API_KEY (only needed for "Ask AI")
npm run dev            # API on :3001, web app on http://localhost:5173
```

Production build: `npm run build && npm start` (serves the built client from the API server on `PORT`).

Data lives in `data/limil.db` (SQLite through Node's built-in `node:sqlite`; Node 22.13+ required). Override with `LIMIL_DB=/path/to.db`.

## Features

- **Categories**: create, rename and delete them in the sidebar. Each shows solved/total and a progress bar (solid = solved, faded = attempted).
- **Problems**: title, link, difficulty, status (to do → attempted → solved), statement and notes. A problem can be in several categories. Pasting a LeetCode URL fills in the title.
- **Ask AI**: a chat per problem, streamed from Claude (`claude-opus-5-5` by default; override with `LIMIL_MODEL`). Claude sees the title, link, categories, statement and your notes. Presets: explain, hint, full solution, visualize. History is saved.
- **Scratch pad**: an SVG whiteboard per problem with pen, eraser, boxes, nodes, arrows and text, plus one-click templates for arrays, linked lists, binary trees (LeetCode level-order input like `1,2,3,null,5`) and grids. Undo/redo, pan and zoom, and autosave.

## Layout

```
server/     Express API (index.ts), SQLite schema (db.ts), Claude integration (llm.ts)
shared/     Types shared by server and client
src/        React client (Vite)
```
