"use client";

import { phaseAt, toPauses } from "@/lib/pomodoro";
import type { LiveSession } from "./useLive";

export function formatClock(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(h ? 2 : 1, "0");
  return `${h ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

/** The phase right now, worked out in the browser so the countdown switches to the break on the second. */
export function currentPhase(session: LiveSession, now: number) {
  return phaseAt(
    new Date(session.startedAt).getTime(),
    new Date(session.endsAt).getTime(),
    session.pomodoro,
    now,
    toPauses(session.pauses),
    session.pausedAt ? new Date(session.pausedAt).getTime() : null,
  );
}

/** "Now" for the countdown: while paused, time stands still at the moment of pausing. */
export function timerNow(session: LiveSession, now: number) {
  return session.pausedAt ? Math.min(now, new Date(session.pausedAt).getTime()) : now;
}

/** Ring that empties during the current focus block or break, with the time left in the middle. */
export function Timer({ session, now: realNow, size = 260 }: { session: LiveSession; now: number; size?: number }) {
  const now = timerNow(session, realNow);
  const paused = Boolean(session.pausedAt);
  const phase = currentPhase(session, realNow);
  const isBreak = phase.kind === "break";
  const progress = Math.min(1, Math.max(0, (now - phase.startsAt) / (phase.endsAt - phase.startsAt)));
  const stroke = 10;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const label = paused
    ? "Paused · still in focus"
    : isBreak
    ? phase.bought
      ? "Bought break"
      : "Message break"
    : session.pomodoro
      ? `Focus · round ${phase.round}/${phase.rounds}`
      : session.mode === "pc"
        ? "PC mode"
        : "Desk mode";

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90 overflow-visible">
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
            className={`${isBreak ? "text-amber-400" : "text-accent-400"} neon-ring transition-[stroke-dashoffset] duration-1000 ease-linear`}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span
            className={`font-mono leading-none font-semibold tabular-nums ${paused ? "animate-pulse text-zinc-300" : ""}`}
            style={{ fontSize: Math.round(size * 0.17) }}
          >
            {formatClock(phase.endsAt - now)}
          </span>
          <span className={`mt-3 text-xs tracking-widest uppercase ${isBreak ? "text-amber-300" : "text-zinc-400"}`}>{label}</span>
        </div>
      </div>
      {session.pomodoro && (
        <span className="text-xs text-zinc-500">
          {isBreak ? "Messages are allowed. " : ""}
          {paused ? "Paused: " : ""}Session ends in {formatClock(new Date(session.endsAt).getTime() - now)}
        </span>
      )}
    </div>
  );
}
