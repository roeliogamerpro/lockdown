/**
 * Pomodoro: rounds of focus with a message break in between (default 30 + 5 minutes).
 * There is no break after the last round: the session ends there.
 * Breaks bought with gems are pauses: from that moment a break of a few minutes, after which everything
 * (the rest of the round, later breaks, the end) comes that much later.
 * Used on the server (when to notify devices) and in the browser (the countdown), so no server-only imports.
 * The same rules are in agent/lockdown_agent.py, the Android app (State.kt) and public/banner.js.
 */

export type PomodoroPlan = { workMinutes: number; breakMinutes: number; rounds: number };

/**
 * A bought break (the lock lifts) or a hold (paused: the timer stood still, the lock stayed on): from `at` (ms) for
 * `ms`. Both move the rest of the session on by that much.
 */
export type Pause = { at: number; ms: number; hold?: boolean };

export type Phase = {
  kind: "work" | "break";
  /** 1-based. */
  round: number;
  rounds: number;
  startsAt: number;
  endsAt: number;
  /** A break bought with gems (not one from the Pomodoro plan). */
  bought?: boolean;
};

export function totalMinutes(plan: PomodoroPlan) {
  return plan.rounds * plan.workMinutes + (plan.rounds - 1) * plan.breakMinutes;
}

/** The plan's phase at `now`, ignoring bought breaks. */
function planPhase(startedAt: number, endsAt: number, plan: PomodoroPlan | null, now: number): Phase {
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

/**
 * The phase at `now` (ms) for a session that started at `startedAt` and ends at `endsAt` (bought breaks included).
 * Without a plan: one long focus block.
 */
export function phaseAt(
  startedAt: number,
  endsAt: number,
  plan: PomodoroPlan | null,
  now: number,
  pauses: Pause[] = [],
  /** Paused right now: time stands still at this moment. */
  pausedAt: number | null = null,
): Phase {
  if (pausedAt !== null) now = Math.min(now, pausedAt);
  const sorted = [...pauses].sort((a, b) => a.at - b.at);
  const total = sorted.reduce((sum, p) => sum + p.ms, 0);
  // Time is "shifted" by every pause that is already over: the plan runs on the time spent outside pauses.
  let shift = 0;
  for (const p of sorted) {
    if (now < p.at) break;
    if (now < p.at + p.ms) {
      const base = planPhase(startedAt, endsAt - total, plan, p.at - shift);
      if (p.hold) return { ...base, startsAt: base.startsAt + shift, endsAt: base.endsAt + shift + p.ms };
      return { kind: "break", round: base.round, rounds: base.rounds, startsAt: p.at, endsAt: p.at + p.ms, bought: true };
    }
    shift += p.ms;
  }
  const v = planPhase(startedAt, endsAt - total, plan, now - shift);
  return { ...v, startsAt: v.startsAt + shift, endsAt: v.endsAt + shift };
}

export const toPauses = (list: { at: string; minutes: number; hold?: boolean }[] | undefined | null): Pause[] =>
  (list ?? []).map((p) => ({ at: new Date(p.at).getTime(), ms: Math.round(p.minutes * 60_000), hold: p.hold }));
