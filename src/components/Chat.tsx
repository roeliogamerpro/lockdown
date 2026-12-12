"use client";

import { useEffect, useRef, useState } from "react";
import { authHeaders } from "./useLive";

type Message = { role: "user" | "assistant"; content: string };

/**
 * The study helper. Each focus session has its own conversation, so `sessionId` reloads the history
 * when a new session starts or one ends.
 */
export function Chat({ token, sessionId, className = "" }: { token?: string; sessionId: string | null; className?: string }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const tokenQuery = token ? `?token=${encodeURIComponent(token)}` : "";

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/chat${tokenQuery}`, { headers: authHeaders(token) })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        setEnabled(Boolean(data.enabled));
        setMessages((data.messages ?? []).map((m: Message) => ({ role: m.role, content: m.content })));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [sessionId, token, tokenQuery]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    setError("");
    setBusy(true);
    setMessages((m) => [...m, { role: "user", content: text }, { role: "assistant", content: "" }]);

    try {
      const res = await fetch(`/api/chat${tokenQuery}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders(token) },
        body: JSON.stringify({ message: text }),
      });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.error ?? "Something went wrong");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        setMessages((m) => {
          const copy = [...m];
          copy[copy.length - 1] = { role: "assistant", content: copy[copy.length - 1].content + chunk };
          return copy;
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setMessages((m) => (m[m.length - 1]?.content === "" ? m.slice(0, -1) : m));
    } finally {
      setBusy(false);
    }
  }

  // No API key on the server: use Claude through your own subscription on claude.ai instead.
  if (!enabled) {
    return (
      <div className={`flex min-h-0 flex-col items-center justify-center gap-4 text-center ${className}`}>
        <p className="max-w-xs text-sm text-zinc-400">
          Use Claude with your own account. claude.ai is always allowed during a session, also in PC mode.
        </p>
        <a href="https://claude.ai/new" target="_blank" rel="noreferrer" className="btn-primary">
          Open Claude
        </a>
      </div>
    );
  }

  return (
    <div className={`flex min-h-0 flex-col ${className}`}>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
        {messages.length === 0 && (
          <p className="text-sm text-zinc-400">Stuck on something? Ask here. It explains, it doesn&apos;t just give the answer.</p>
        )}
        {messages.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <div
              className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap ${
                m.role === "user" ? "border border-accent-500/40 bg-accent-500/15 text-accent-50" : "bg-zinc-800 text-zinc-100"
              }`}
            >
              {m.content || <span className="animate-pulse text-zinc-400">…</span>}
            </div>
          </div>
        ))}
        <div ref={bottom} />
      </div>
      {error && <p className="mt-2 text-sm text-bad-300">{error}</p>}
      <form onSubmit={send} className="mt-3 flex gap-2">
        <textarea
          className="input max-h-40 min-h-[42px] resize-none"
          rows={1}
          placeholder="Ask about your work…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <button className="btn-primary" disabled={busy || !input.trim()}>
          Send
        </button>
      </form>
    </div>
  );
}
