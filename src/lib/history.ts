import "server-only";
import { desc, gte } from "drizzle-orm";
import { db } from "@/db";
import { focusSessions, healthDays } from "@/db/schema";
import { nightSummaries, type NightSummary } from "./bedtime";
import { addDays, localDay } from "./time";

export type DaySummary = {
  day: string;
  focusMinutes: number;
  completed: number;
  gaveUp: number;
  steps: number | null;
  calories: number | null;
  sleepMinutes: number | null;
  /** The bedtime of the night before this day, next to the sleep of that same night. */
  bedtime: NightSummary | null;
};

export async function getHistory(days = 14) {
  const since = new Date(Date.now() - days * 86_400_000);
  const [sessions, health, nights] = await Promise.all([
    db.select().from(focusSessions).where(gte(focusSessions.startedAt, since)).orderBy(desc(focusSessions.startedAt)),
    db.select().from(healthDays).where(gte(healthDays.day, localDay(since))),
    nightSummaries(days + 1),
  ]);

  const byDay = new Map<string, DaySummary>();
  for (let i = 0; i < days; i++) {
    const day = localDay(new Date(Date.now() - i * 86_400_000));
    byDay.set(day, { day, focusMinutes: 0, completed: 0, gaveUp: 0, steps: null, calories: null, sleepMinutes: null, bedtime: null });
  }
  for (const s of sessions) {
    const summary = byDay.get(localDay(s.startedAt));
    if (!summary) continue;
    // Like Forest: only a finished session counts as focus time.
    if (s.result === "completed") {
      summary.completed++;
      summary.focusMinutes += s.plannedMinutes;
    } else if (s.result === "gave_up") summary.gaveUp++;
  }
  for (const h of health) {
    const summary = byDay.get(h.day);
    if (!summary) continue;
    summary.steps = h.steps;
    summary.calories = h.calories;
    summary.sleepMinutes = h.sleepMinutes;
  }

  for (const n of nights) {
    const summary = byDay.get(addDays(n.night, 1));
    if (summary) summary.bedtime = n;
  }

  return {
    days: [...byDay.values()],
    sessions: sessions.slice(0, 30).map((s) => ({
      id: s.id,
      mode: s.mode,
      task: s.task,
      allowedSites: s.allowedSites,
      plannedMinutes: s.plannedMinutes,
      startedAt: s.startedAt.toISOString(),
      endedAt: s.endedAt?.toISOString() ?? null,
      result: s.result,
      endReason: s.endReason,
      rounds: s.rounds,
      workMinutes: s.workMinutes,
      breakMinutes: s.breakMinutes,
    })),
  };
}

export type History = Awaited<ReturnType<typeof getHistory>>;
