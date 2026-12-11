import "server-only";
import { EventEmitter } from "node:events";
import { and, desc, eq, lte } from "drizzle-orm";
import { db } from "@/db";
import { focusSessions, type Mode } from "@/db/schema";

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
  };
  /** So a device can correct for its own clock being off. */
  serverTime: string;
};

const globalForBus = globalThis as unknown as { lockdownBus?: EventEmitter; lockdownTimer?: NodeJS.Timeout };
const bus = globalForBus.lockdownBus ?? new EventEmitter();
bus.setMaxListeners(100);
globalForBus.lockdownBus = bus;

/** Marks a session whose time is up as completed. Called on every read, so a restart can't leave one running. */
async function finishExpired() {
  const done = await db
    .update(focusSessions)
    .set({ result: "completed", endedAt: focusSessions.endsAt })
    .where(and(eq(focusSessions.result, "running"), lte(focusSessions.endsAt, new Date())))
    .returning({ id: focusSessions.id });
  return done.length > 0;
}

export async function getState(): Promise<LiveState> {
  await finishExpired();
  const [running] = await db
    .select()
    .from(focusSessions)
    .where(eq(focusSessions.result, "running"))
    .orderBy(desc(focusSessions.startedAt))
    .limit(1);
  return {
    session: running
      ? {
          id: running.id,
          mode: running.mode,
          task: running.task,
          allowedSites: running.allowedSites,
          startedAt: running.startedAt.toISOString(),
          endsAt: running.endsAt.toISOString(),
          plannedMinutes: running.plannedMinutes,
        }
      : null,
    serverTime: new Date().toISOString(),
  };
}

/** Sends the current state to every connected device. */
export async function broadcast() {
  const state = await getState();
  bus.emit("state", state);
  scheduleEnd(state);
  return state;
}

/** Ends the session on time even when nobody asks for the state. */
function scheduleEnd(state: LiveState) {
  if (globalForBus.lockdownTimer) clearTimeout(globalForBus.lockdownTimer);
  if (!state.session) return;
  const ms = Math.max(0, new Date(state.session.endsAt).getTime() - Date.now()) + 500;
  globalForBus.lockdownTimer = setTimeout(() => void broadcast().catch(console.error), Math.min(ms, 2 ** 31 - 1));
}

export function onState(listener: (state: LiveState) => void) {
  bus.on("state", listener);
  return () => bus.off("state", listener);
}

export async function startSession(input: { mode: Mode; minutes: number; task: string; allowedSites: string[] }) {
  const current = await getState();
  if (current.session) return { error: "A session is already running" as const };
  const now = new Date();
  await db.insert(focusSessions).values({
    mode: input.mode,
    task: input.task,
    allowedSites: input.mode === "pc" ? input.allowedSites : [],
    plannedMinutes: input.minutes,
    startedAt: now,
    endsAt: new Date(now.getTime() + input.minutes * 60_000),
  });
  return { state: await broadcast() };
}

/** Stopping early counts as giving up, just like a dead tree in Forest. */
export async function giveUp() {
  await finishExpired();
  await db
    .update(focusSessions)
    .set({ result: "gave_up", endedAt: new Date() })
    .where(eq(focusSessions.result, "running"));
  return broadcast();
}
