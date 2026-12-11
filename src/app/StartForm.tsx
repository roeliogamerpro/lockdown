"use client";

import { useEffect, useState } from "react";
import { totalMinutes } from "@/lib/pomodoro";

const PRESETS = [25, 45, 60, 90];
const SITES_KEY = "lockdown.sites";

export function StartForm() {
  const [mode, setMode] = useState<"pc" | "desk">("desk");
  const [minutes, setMinutes] = useState(45);
  const [task, setTask] = useState("");
  const [sites, setSites] = useState("");
  const [pomodoro, setPomodoro] = useState(true);
  const [rounds, setRounds] = useState(2);
  const [workMinutes, setWorkMinutes] = useState(30);
  const [breakMinutes, setBreakMinutes] = useState(5);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Remembers the last sites, so "wiskundeacademie.nl" doesn't have to be typed every time.
  useEffect(() => {
    try {
      setSites(localStorage.getItem(SITES_KEY) ?? "");
    } catch {}
  }, []);

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode,
        minutes,
        task,
        allowedSites: mode === "pc" ? sites : [],
        pomodoro: pomodoro ? { workMinutes, breakMinutes, rounds } : null,
      }),
    });
    if (!res.ok) setError((await res.json().catch(() => null))?.error ?? "Could not start");
    else {
      try {
        if (mode === "pc") localStorage.setItem(SITES_KEY, sites);
      } catch {}
    }
    setBusy(false);
  }

  return (
    <form onSubmit={start} className="w-full max-w-md space-y-5">
      <div>
        <span className="label">Where are you studying?</span>
        <div className="grid grid-cols-2 gap-2">
          <ModeButton active={mode === "desk"} onClick={() => setMode("desk")} title="At my desk" text="PC locked, only the timer and Claude" />
          <ModeButton active={mode === "pc"} onClick={() => setMode("pc")} title="On my PC" text="Only the sites you pick, apps blocked" />
        </div>
      </div>

      {mode === "pc" && (
        <div>
          <label className="label" htmlFor="sites">Sites you study on</label>
          <textarea
            id="sites"
            className="input"
            rows={2}
            placeholder="wiskundeacademie.nl, magister.net"
            value={sites}
            onChange={(e) => setSites(e.target.value)}
          />
          <p className="mt-1 text-xs text-zinc-500">Everything else in the browser is blocked. Separate with commas. claude.ai is always allowed.</p>
        </div>
      )}

      <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-zinc-700 p-3">
        <span>
          <span className="block text-sm font-medium">Pomodoro</span>
          <span className="block text-xs text-zinc-400">
            {workMinutes} min focus, then {breakMinutes} min message break
          </span>
        </span>
        <input type="checkbox" className="h-5 w-5 accent-rose-500" checked={pomodoro} onChange={(e) => setPomodoro(e.target.checked)} />
      </label>

      {pomodoro ? (
        <div>
          <span className="label">Rounds</span>
          <div className="flex flex-wrap items-center gap-2">
            {[1, 2, 3, 4, 6].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setRounds(n)}
                className={`btn ${rounds === n ? "bg-zinc-100 text-zinc-900" : "border border-zinc-700 text-zinc-300 hover:bg-zinc-800"}`}
              >
                {n}×
              </button>
            ))}
            <span className="ml-auto flex items-center gap-1 text-xs text-zinc-400">
              <input
                type="number"
                min={5}
                max={120}
                className="input w-16 px-2"
                value={workMinutes}
                onChange={(e) => setWorkMinutes(Math.max(5, Math.min(120, Number(e.target.value) || 5)))}
                aria-label="Focus minutes per round"
              />
              +
              <input
                type="number"
                min={1}
                max={30}
                className="input w-14 px-2"
                value={breakMinutes}
                onChange={(e) => setBreakMinutes(Math.max(1, Math.min(30, Number(e.target.value) || 1)))}
                aria-label="Break minutes"
              />
              min
            </span>
          </div>
          <p className="mt-1.5 text-xs text-zinc-500">
            {totalMinutes({ workMinutes, breakMinutes, rounds })} min in total, {rounds * workMinutes} min of focus.
          </p>
        </div>
      ) : (
        <div>
          <span className="label">How long?</span>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setMinutes(p)}
                className={`btn ${minutes === p ? "bg-zinc-100 text-zinc-900" : "border border-zinc-700 text-zinc-300 hover:bg-zinc-800"}`}
              >
                {p} min
              </button>
            ))}
            <input
              type="number"
              min={1}
              max={600}
              className="input w-24"
              value={minutes}
              onChange={(e) => setMinutes(Math.max(1, Math.min(600, Number(e.target.value) || 1)))}
              aria-label="Minutes"
            />
          </div>
        </div>
      )}

      <div>
        <label className="label" htmlFor="task">What are you working on? (optional)</label>
        <input id="task" className="input" placeholder="Wiskunde B, hoofdstuk 7" value={task} onChange={(e) => setTask(e.target.value)} maxLength={200} />
      </div>

      {error && <p className="text-sm text-accent-400">{error}</p>}
      <button className="btn-primary w-full py-3 text-base" disabled={busy}>
        {busy ? "Locking…" : "Lock down"}
      </button>
    </form>
  );
}

function ModeButton({ active, onClick, title, text }: { active: boolean; onClick: () => void; title: string; text: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl border p-3 text-left transition ${active ? "border-accent-500 bg-accent-500/10" : "border-zinc-700 hover:bg-zinc-800"}`}
    >
      <span className="block text-sm font-medium">{title}</span>
      <span className="mt-0.5 block text-xs text-zinc-400">{text}</span>
    </button>
  );
}
