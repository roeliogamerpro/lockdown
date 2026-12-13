"use client";

import { useState } from "react";
import type { LiveSession } from "./useLive";
import { authHeaders } from "./useLive";

/** Pause the timer without leaving focus (the lock stays on), or carry on. */
export function PauseButton({ session, token, className = "" }: { session: LiveSession; token?: string; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const paused = Boolean(session.pausedAt);
  if (session.phase.kind === "break" && !paused) return null;

  async function toggle() {
    setBusy(true);
    setError(null);
    const q = token ? `?token=${encodeURIComponent(token)}` : "";
    const res = await fetch(`/api/session/pause${q}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(token) },
      body: JSON.stringify({ paused: !paused }),
    });
    setBusy(false);
    if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? "Something went wrong");
  }

  return (
    <div className={className}>
      <button className={paused ? "btn-primary w-full" : "btn-ghost w-full"} disabled={busy} onClick={toggle}>
        {paused ? "Resume" : "Pause timer"}
      </button>
      {error && <p className="mt-1 text-center text-xs text-bad-300">{error}</p>}
    </div>
  );
}
