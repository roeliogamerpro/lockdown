"use client";

import type { LiveSession } from "./useLive";

export function formatClock(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(h ? 2 : 1, "0");
  return `${h ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

/** Ring that empties as the session runs, with the time left in the middle. */
export function Timer({ session, now, size = 260 }: { session: LiveSession; now: number; size?: number }) {
  const start = new Date(session.startedAt).getTime();
  const end = new Date(session.endsAt).getTime();
  const left = end - now;
  const progress = Math.min(1, Math.max(0, (now - start) / (end - start)));
  const stroke = 10;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;

  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-zinc-800" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * progress}
          className="text-accent-500 transition-[stroke-dashoffset] duration-1000 ease-linear"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-5xl font-semibold tabular-nums">{formatClock(left)}</span>
        <span className="mt-2 text-xs tracking-widest text-zinc-400 uppercase">{session.mode === "pc" ? "PC mode" : "Desk mode"}</span>
      </div>
    </div>
  );
}
