import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { ChatMessage } from "../../shared/types";
import { api } from "../api";

const PRESETS = [
  { label: "Explain the problem", text: "Explain what this problem is asking, with a small worked example." },
  { label: "Give me a hint", text: "Give me one hint toward the solution. Don't reveal the full approach." },
  { label: "Walk through the solution", text: "Walk me through the optimal solution step by step, with code and complexity." },
  { label: "Visualize it", text: "Show how the key data structure changes over a small example, using ASCII diagrams." },
];

export default function ExplainPanel({ problemId }: { problemId: number }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState<{ user: string; reply: string } | null>(null);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.chat(problemId).then(setMessages).catch((e) => setError(e.message));
    return () => abortRef.current?.abort();
  }, [problemId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, pending?.reply]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || pending) return;
    setInput("");
    setError(null);
    setPending({ user: message, reply: "" });
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await api.sendChat(problemId, message, (full) => setPending({ user: message, reply: full }), controller.signal);
      setMessages(await api.chat(problemId));
    } catch (e) {
      if (!controller.signal.aborted) {
        setError((e as Error).message);
        setInput(message);
      }
    } finally {
      setPending(null);
      abortRef.current = null;
    }
  }

  async function clear() {
    if (!confirm("Clear this conversation?")) return;
    await api.clearChat(problemId);
    setMessages([]);
  }

  return (
    <div className="chat">
      <div className="chat-log">
        {messages.length === 0 && !pending && (
          <div className="chat-empty">
            <p className="muted">Ask Claude about this problem. It sees the title, link, statement and your notes.</p>
          </div>
        )}
        {messages.map((m) => (
          <Bubble key={m.id} role={m.role} content={m.content} />
        ))}
        {pending && (
          <>
            <Bubble role="user" content={pending.user} />
            <Bubble role="assistant" content={pending.reply || "_Thinking…_"} />
          </>
        )}
        <div ref={endRef} />
      </div>

      {error && <div className="banner error">{error}</div>}

      <div className="presets">
        {PRESETS.map((p) => (
          <button key={p.label} className="btn small" disabled={!!pending} onClick={() => send(p.text)}>
            {p.label}
          </button>
        ))}
        {messages.length > 0 && !pending && (
          <button className="btn small ghost" onClick={clear}>
            Clear chat
          </button>
        )}
        {pending && (
          <button className="btn small danger" onClick={() => abortRef.current?.abort()}>
            Stop
          </button>
        )}
      </div>

      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <textarea
          rows={2}
          placeholder="Ask a follow-up… (Enter to send, Shift+Enter for newline)"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(input);
            }
          }}
        />
        <button className="btn primary" disabled={!!pending || !input.trim()}>
          Send
        </button>
      </form>
    </div>
  );
}

function Bubble({ role, content }: { role: "user" | "assistant"; content: string }) {
  return (
    <div className={`bubble ${role}`}>
      {role === "assistant" ? <Markdown remarkPlugins={[remarkGfm]}>{content}</Markdown> : content}
    </div>
  );
}
