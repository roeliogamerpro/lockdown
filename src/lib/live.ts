import "server-only";
import { EventEmitter } from "node:events";
import { and, desc, eq, lte, isNull } from "drizzle-orm";
import { db } from "@/db";
import { focusSessions, type EndReason, type Mode } from "@/db/schema";
import { currentBedtime, type BedtimeLive } from "./bedtime";
import { spendBreakGems } from "./city";
import { BREAK_GEMS, BREAK_MINUTES } from "./cityCatalog";
import { phaseAt, toPauses, totalMinutes, type Phase, type PomodoroPlan } from "./pomodoro";

/**
 * What every device needs to know: is there a session, which mode, until when, which sites.
 * Pushed over the stream on every change. Lockdown runs as one instance, so an in-memory emitter is enough;
 * with more instances it would have to go through Postgres LISTEN/NOTIFY.
 */
export type LiveState = {
  session: null | {
    id: string;
    mode: Mode;
    task: string;
    allowedSites: string[];
    startedAt: string;
    endsAt: string;
    plannedMinutes: number;
    pomodoro: PomodoroPlan | null;
    /** Breaks bought with gems and past holds. `endsAt` already includes them. */
    pauses: { at: string; minutes: number; hold?: boolean }[];
    /** On hold right now: the timer stands still from this moment, the lock stays on. */
    pausedAt: string | null;
    /** Focus or message break right now (with Pomodoro), so devices know what to lock. */
    phase: { kind: Phase["kind"]; round: number; rounds: number; endsAt: string; bought?: boolean };
  };
  /** Bedtime: "warning" in the minutes before it, "locked" from the bedtime until the unlock moment. */
  bedtime: BedtimeLive;
  /** So a device can correct for its own clock being off. */
  serverTime: string;
};

const globalForBus = globalThis as unknown as {
  lockdownBus?: EventEmitter;
  lockdownTimer?: NodeJS.Timeout;
  lockdownTicker?: NodeJS.Timeout;
  lockdownLastKey?: string;
};
const bus = globalForBus.lockdownBus ?? new EventEmitter();
bus.setMaxListeners(100);
globalForBus.lockdownBus = bus;

/** Marks a session whose time is up as completed. Called on every read, so a restart can't leave one running. */
async function finishExpired() {
  const done = await db
    .update(focusSessions)
    .set({ result: "completed", endedAt: focusSessions.endsAt })
    .where(and(eq(focusSessions.result, "running"), lte(focusSessions.endsAt, new Date()), isNull(focusSessions.pausedAt)))
    .returning({ id: focusSessions.id });
  return done.length > 0;
}

export async function getState(): Promise<LiveState> {
  startTicker();
  await finishExpired();
  const [running] = await db
    .select()
    .from(focusSessions)
    .where(eq(focusSessions.result, "running"))
    .orderBy(desc(focusSessions.startedAt))
    .limit(1);
  let session: LiveState["session"] = null;
  if (running) {
    const pomodoro =
      running.workMinutes && running.breakMinutes !== null && running.rounds
        ? { workMinutes: running.workMinutes, breakMinutes: running.breakMinutes, rounds: running.rounds }
        : null;
    const phase = phaseAt(running.startedAt.getTime(), running.endsAt.getTime(), pomodoro, Date.now(), toPauses(running.pauses), running.pausedAt?.getTime() ?? null);
    session = {
      id: running.id,
      mode: running.mode,
      task: running.task,
      allowedSites: running.allowedSites,
      startedAt: running.startedAt.toISOString(),
      endsAt: running.endsAt.toISOString(),
      plannedMinutes: running.plannedMinutes,
      pomodoro,
      pauses: running.pauses ?? [],
      pausedAt: running.pausedAt?.toISOString() ?? null,
      phase: { kind: phase.kind, round: phase.round, rounds: phase.rounds, endsAt: new Date(phase.endsAt).toISOString(), bought: phase.bought },
    };
  }
  return {
    session,
    bedtime: await currentBedtime(),
    serverTime: new Date().toISOString(),
  };
}

/** What makes a device act differently. When this changes, everyone gets the new state. */
function stateKey(state: LiveState) {
  const { phase, night, status, targetAt, unlockAt } = state.bedtime;
  const s = state.session;
  return JSON.stringify([s?.id ?? null, s?.phase.kind, s?.phase.round, phase, night, status, targetAt, unlockAt]);
}

/**
 * Bedtime phases change with the clock, not with a request. Every 15 seconds the state is compared with what was
 * sent last, and sent again when the warning starts, the lock starts or it ends.
 */
function startTicker() {
  if (globalForBus.lockdownTicker) return;
  globalForBus.lockdownTicker = setInterval(async () => {
    try {
      const state = await getState();
      if (stateKey(state) !== globalForBus.lockdownLastKey) {
        globalForBus.lockdownLastKey = stateKey(state);
        bus.emit("state", state);
        scheduleEnd(state);
      }
    } catch (error) {
      console.error("[ticker]", error);
    }
  }, 15_000);
}

/** Sends the current state to every connected device. */
export async function broadcast() {
  const state = await getState();
  globalForBus.lockdownLastKey = stateKey(state);
  bus.emit("state", state);
  scheduleEnd(state);
  return state;
}

/**
 * Sends the new state at the exact moment something changes: a break starts or ends, the session ends,
 * the bedtime warning or lock starts or ends. (The 15-second ticker is the safety net.)
 */
function scheduleEnd(state: LiveState) {
  if (globalForBus.lockdownTimer) clearTimeout(globalForBus.lockdownTimer);
  const { bedtime, session } = state;
  const moments = [session?.phase.endsAt, session?.endsAt, bedtime.warnAt, bedtime.lockAt, bedtime.shutdownAt, bedtime.targetAt, bedtime.unlockAt]
    .filter((t): t is string => Boolean(t))
    .map((t) => new Date(t).getTime())
    .filter((t) => t > Date.now());
  if (!moments.length) return;
  const ms = Math.min(...moments) - Date.now() + 300;
  globalForBus.lockdownTimer = setTimeout(() => void broadcast().catch(console.error), Math.min(ms, 2 ** 31 - 1));
}

export function onState(listener: (state: LiveState) => void) {
  bus.on("state", listener);
  return () => bus.off("state", listener);
}

export async function startSession(input: { mode: Mode; minutes: number; task: string; allowedSites: string[]; pomodoro: PomodoroPlan | null }) {
  const current = await getState();
  if (current.session) return { error: "A session is already running" as const };
  if (current.bedtime.phase === "locked") return { error: "It's bedtime. Go to sleep." as const };
  const now = new Date();
  // With Pomodoro the length follows from the rounds; plannedMinutes stays the focus time (breaks don't count).
  const plan = input.pomodoro && input.pomodoro.rounds > 1 ? input.pomodoro : null;
  const length = plan ? totalMinutes(plan) : input.pomodoro ? input.pomodoro.workMinutes : input.minutes;
  const focus = plan ? plan.rounds * plan.workMinutes : length;
  await db.insert(focusSessions).values({
    mode: input.mode,
    task: input.task,
    // claude.ai is always allowed, so you can ask Claude for help with your own subscription.
    allowedSites: input.mode === "pc" ? [...new Set([...input.allowedSites, "claude.ai"])] : [],
    plannedMinutes: focus,
    startedAt: now,
    endsAt: new Date(now.getTime() + length * 60_000),
    workMinutes: plan?.workMinutes ?? null,
    breakMinutes: plan?.breakMinutes ?? null,
    rounds: plan?.rounds ?? null,
  });
  return { state: await broadcast() };
}

/**
 * A 5-minute break bought with gems, during focus: everything unlocks for 5 minutes and the session (with its
 * Pomodoro plan) continues 5 minutes later.
 */
export async function buyBreak() {
  await finishExpired();
  const state = await getState();
  const s = state.session;
  if (!s) return { error: "No session running" as const };
  if (s.phase.kind === "break") return { error: "You're already on a break" as const };
  if (s.pausedAt) return { error: "Resume the session first" as const };
  if (state.bedtime.phase === "locked") return { error: "Not during bedtime" as const };
  const unpaid = await spendBreakGems();
  if (unpaid) return { error: unpaid };
  const [row] = await db.select().from(focusSessions).where(eq(focusSessions.id, s.id));
  const now = new Date();
  await db
    .update(focusSessions)
    .set({
      pauses: [...(row.pauses ?? []), { at: now.toISOString(), minutes: BREAK_MINUTES }],
      endsAt: new Date(row.endsAt.getTime() + BREAK_MINUTES * 60_000),
    })
    .where(eq(focusSessions.id, s.id));
  return { state: await broadcast(), gems: BREAK_GEMS };
}

/**
 * Pause or resume. Paused, the timer stands still but you stay in focus (the lock stays on). On resume the session
 * (and its Pomodoro plan) moves on by however long it was paused.
 */
export async function setPaused(paused: boolean) {
  await finishExpired();
  const state = await getState();
  const s = state.session;
  if (!s) return { error: "No session running" as const };
  const [row] = await db.select().from(focusSessions).where(eq(focusSessions.id, s.id));
  const now = new Date();
  if (paused) {
    if (row.pausedAt) return { state };
    if (s.phase.kind === "break") return { error: "Pausing is for focus time, not breaks" as const };
    await db.update(focusSessions).set({ pausedAt: now }).where(eq(focusSessions.id, s.id));
  } else {
    if (!row.pausedAt) return { state };
    const ms = now.getTime() - row.pausedAt.getTime();
    await db
      .update(focusSessions)
      .set({
        pausedAt: null,
        pauses: [...(row.pauses ?? []), { at: row.pausedAt.toISOString(), minutes: ms / 60_000, hold: true }],
        endsAt: new Date(row.endsAt.getTime() + ms),
      })
      .where(eq(focusSessions.id, s.id));
  }
  return { state: await broadcast() };
}

/** Stopping early counts as giving up, just like a dead tree in Forest. `left_app`: the phone app was left. */
export async function giveUp(reason: EndReason = "gave_up") {
  await finishExpired();
  await db
    .update(focusSessions)
    .set({ result: "gave_up", endedAt: new Date(), endReason: reason })
    .where(eq(focusSessions.result, "running"));
  return broadcast();
}
