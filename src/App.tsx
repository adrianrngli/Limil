import { useCallback, useEffect, useState } from "react";
import type { Category } from "../shared/types";
import { api, type Stats } from "./api";
import Sidebar, { type View } from "./components/Sidebar";
import ProblemList from "./components/ProblemList";
import ProblemDetail from "./components/ProblemDetail";
import Home from "./components/Home";
import Suggestions from "./components/Suggestions";

export default function App() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [view, setView] = useState<View>({ kind: "home" });
  const [openProblemId, setOpenProblemId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [homeQuery, setHomeQuery] = useState("");

  // Category counts and stats change whenever a problem changes, so refresh both together.
  const refreshProgress = useCallback(async () => {
    try {
      const [cats, s] = await Promise.all([api.categories(), api.stats()]);
      setCategories(cats);
      setStats(s);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    refreshProgress();
  }, [refreshProgress]);

  return (
    <div className="app">
      <Sidebar
        categories={categories}
        stats={stats}
        view={view}
        onSelect={(v) => {
          setView(v);
          setOpenProblemId(null);
        }}
        onChanged={refreshProgress}
        onError={setError}
      />
      <main className="main">
        {error && (
          <div className="banner error" onClick={() => setError(null)}>
            {error} <span className="muted">(click to dismiss)</span>
          </div>
        )}
        {openProblemId === null && view.kind === "home" ? (
          <Home
            query={homeQuery}
            onQueryChange={setHomeQuery}
            categories={categories}
            onSelect={setView}
            onOpen={setOpenProblemId}
            onChanged={refreshProgress}
            onError={setError}
          />
        ) : openProblemId === null && view.kind === "suggest" ? (
          <Suggestions categories={categories} onSelect={setView} onOpen={setOpenProblemId} onChanged={refreshProgress} />
        ) : openProblemId === null ? (
          <ProblemList
            view={view}
            categories={categories}
            onOpen={setOpenProblemId}
            onChanged={refreshProgress}
            onError={setError}
          />
        ) : (
          <ProblemDetail
            key={openProblemId}
            problemId={openProblemId}
            categories={categories}
            onBack={() => setOpenProblemId(null)}
            onChanged={refreshProgress}
            onError={setError}
          />
        )}
      </main>
    </div>
  );
}
