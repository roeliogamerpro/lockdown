/**
 * Pomodoro: rounds of focus with a message break in between (default 30 + 5 minutes).
 * There is no break after the last round: the session ends there.
 * Used on the server (when to notify devices) and in the browser (the countdown), so no server-only imports.
 */

export type PomodoroPlan = { workMinutes: number; breakMinutes: number; rounds: number };

export type Phase = {
  kind: "work" | "break";
  /** 1-based. */
  round: number;
  rounds: number;
  startsAt: number;
  endsAt: number;
};

export function totalMinutes(plan: PomodoroPlan) {
  return plan.rounds * plan.workMinutes + (plan.rounds - 1) * plan.breakMinutes;
}

/** The phase at `now` (ms) for a session that started at `startedAt` (ms). Without a plan: one long focus block. */
export function phaseAt(startedAt: number, endsAt: number, plan: PomodoroPlan | null, now: number): Phase {
  if (!plan || plan.rounds <= 1 || plan.breakMinutes <= 0) {
    return { kind: "work", round: 1, rounds: 1, startsAt: startedAt, endsAt };
  }
  const work = plan.workMinutes * 60_000;
  const brk = plan.breakMinutes * 60_000;
  const cycle = work + brk;
  const elapsed = Math.max(0, now - startedAt);
  const index = Math.min(plan.rounds - 1, Math.floor(elapsed / cycle));
  const cycleStart = startedAt + index * cycle;
  const inBreak = index < plan.rounds - 1 && now >= cycleStart + work;
  return inBreak
    ? { kind: "break", round: index + 1, rounds: plan.rounds, startsAt: cycleStart + work, endsAt: cycleStart + cycle }
    : { kind: "work", round: index + 1, rounds: plan.rounds, startsAt: cycleStart, endsAt: Math.min(endsAt, cycleStart + work) };
}
