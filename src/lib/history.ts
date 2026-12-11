import "server-only";
import { desc, gte } from "drizzle-orm";
import { db } from "@/db";
import { focusSessions, healthDays } from "@/db/schema";

const TIME_ZONE = process.env.LOCKDOWN_TIMEZONE || "Europe/Amsterdam";

/** "2026-12-11" in your own time zone, not the server's. */
export function localDay(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export type DaySummary = {
  day: string;
  focusMinutes: number;
  completed: number;
  gaveUp: number;
  steps: number | null;
  calories: number | null;
  sleepMinutes: number | null;
};

export async function getHistory(days = 14) {
  const since = new Date(Date.now() - days * 86_400_000);
  const [sessions, health] = await Promise.all([
    db.select().from(focusSessions).where(gte(focusSessions.startedAt, since)).orderBy(desc(focusSessions.startedAt)),
    db.select().from(healthDays).where(gte(healthDays.day, localDay(since))),
  ]);

  const byDay = new Map<string, DaySummary>();
  for (let i = 0; i < days; i++) {
    const day = localDay(new Date(Date.now() - i * 86_400_000));
    byDay.set(day, { day, focusMinutes: 0, completed: 0, gaveUp: 0, steps: null, calories: null, sleepMinutes: null });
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
    })),
  };
}

export type History = Awaited<ReturnType<typeof getHistory>>;
