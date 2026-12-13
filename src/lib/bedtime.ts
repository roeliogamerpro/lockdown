import "server-only";
import { and, eq, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { bedtimeNights, healthDays, settings, type NightStatus } from "@/db/schema";
import { addDays, localDay, weekday, zonedTime } from "./time";

const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const BedtimeSettingsSchema = z.object({
  enabled: z.boolean(),
  graceMinutes: z.number().int().min(0).max(120),
  warnMinutes: z.number().int().min(0).max(60),
  /** Index 0 = the night from Sunday to Monday … 6 = Saturday to Sunday. null = no bedtime that night. */
  days: z.array(z.object({ bedtime: Time, unlock: Time }).nullable()).length(7),
});

export type BedtimeSettings = z.infer<typeof BedtimeSettingsSchema>;

const school = { bedtime: "23:30", unlock: "07:00" };
const weekend = { bedtime: "01:00", unlock: "09:00" };
export const DEFAULT_BEDTIME: BedtimeSettings = {
  enabled: false,
  graceMinutes: 30,
  warnMinutes: 15,
  days: [school, school, school, school, school, weekend, weekend],
};

export async function getBedtimeSettings(): Promise<BedtimeSettings> {
  const [row] = await db.select().from(settings).where(eq(settings.key, "bedtime"));
  const parsed = BedtimeSettingsSchema.safeParse(row?.value);
  return parsed.success ? parsed.data : DEFAULT_BEDTIME;
}

export async function saveBedtimeSettings(value: BedtimeSettings) {
  await db
    .insert(settings)
    .values({ key: "bedtime", value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}

export type Night = {
  night: string;
  targetAt: Date;
  unlockAt: Date;
  graceMinutes: number;
  status: NightStatus;
  stored: boolean;
};

/**
 * Bedtime and unlock moment for the night that starts on the evening of `night`.
 * A bedtime before noon ("00:30") is after midnight, so on the next calendar day. Unlocking is always the next morning.
 */
export function nightTimes(night: string, day: { bedtime: string; unlock: string }) {
  const afterMidnight = Number(day.bedtime.slice(0, 2)) < 12;
  const targetAt = zonedTime(afterMidnight ? addDays(night, 1) : night, day.bedtime);
  let unlockAt = zonedTime(addDays(night, 1), day.unlock);
  // An unlock time that would come before the bedtime: then the lock lasts at least until the bedtime + 6 hours.
  if (unlockAt <= targetAt) unlockAt = new Date(targetAt.getTime() + 6 * 3_600_000);
  return { targetAt, unlockAt };
}

/** The stored night, or what the current schedule says for it. null = no bedtime that night. */
async function getNights(from: string, to: string, config: BedtimeSettings): Promise<Map<string, Night>> {
  const rows = await db
    .select()
    .from(bedtimeNights)
    .where(and(gte(bedtimeNights.night, from), lte(bedtimeNights.night, to)));
  const stored = new Map(rows.map((r) => [r.night, r]));
  const result = new Map<string, Night>();
  for (let night = from; night <= to; night = addDays(night, 1)) {
    const row = stored.get(night);
    if (row) {
      result.set(night, { ...row, stored: true });
      continue;
    }
    const day = config.enabled ? config.days[weekday(night)] : null;
    if (!day) continue;
    result.set(night, { night, ...nightTimes(night, day), graceMinutes: config.graceMinutes, status: "scheduled", stored: false });
  }
  return result;
}

/**
 * The sleep sequence: the last 15 minutes before the bedtime. The PC locks (sleep mode) and the lamp dims, the PC
 * shuts down 5 minutes before, and exactly at the bedtime the smart socket and then the lamp switch off.
 */
export const SEQUENCE_MINUTES = 15;
export const SHUTDOWN_BEFORE_MINUTES = 5;

export type BedtimePhase = "off" | "warning" | "locked";

export type BedtimeLive = {
  phase: BedtimePhase;
  /** The night that is coming up or running now, for the dashboard. */
  night: string | null;
  /** The bedtime: socket and lamp off. */
  targetAt: string | null;
  unlockAt: string | null;
  warnAt: string | null;
  /** Start of the sleep sequence (the lock), 15 minutes before the bedtime. */
  lockAt: string | null;
  /** When the PC shuts down, 5 minutes before the bedtime. */
  shutdownAt: string | null;
  status: NightStatus | null;
};

/** Which night matters right now: last night until its unlock moment has passed, otherwise tonight. */
export async function currentBedtime(now = new Date()): Promise<BedtimeLive> {
  const config = await getBedtimeSettings();
  const today = localDay(now);
  const nights = await getNights(addDays(today, -1), today, config);
  const yesterday = nights.get(addDays(today, -1));
  const night = yesterday && now < yesterday.unlockAt ? yesterday : nights.get(today) ?? null;
  if (!night) return { phase: "off", night: null, targetAt: null, unlockAt: null, warnAt: null, lockAt: null, shutdownAt: null, status: null };

  const lockAt = new Date(night.targetAt.getTime() - SEQUENCE_MINUTES * 60_000);
  const warnAt = new Date(lockAt.getTime() - config.warnMinutes * 60_000);
  let phase: BedtimePhase = "off";
  if (night.status === "scheduled") {
    if (now >= lockAt && now < night.unlockAt) phase = "locked";
    else if (now >= warnAt && now < lockAt) phase = "warning";
  }
  // From the warning on, the night is fixed: changing the schedule later doesn't move tonight's goal.
  if (phase !== "off" && !night.stored) {
    await db
      .insert(bedtimeNights)
      .values({ night: night.night, targetAt: night.targetAt, unlockAt: night.unlockAt, graceMinutes: night.graceMinutes })
      .onConflictDoNothing();
  }
  return {
    phase,
    night: night.night,
    targetAt: night.targetAt.toISOString(),
    unlockAt: night.unlockAt.toISOString(),
    warnAt: warnAt.toISOString(),
    lockAt: lockAt.toISOString(),
    shutdownAt: new Date(night.targetAt.getTime() - SHUTDOWN_BEFORE_MINUTES * 60_000).toISOString(),
    status: night.status,
  };
}

/**
 * "I'm going to bed now": the sleep sequence starts right away, so tonight's bedtime becomes 15 minutes from now.
 * The unlock moment stays what the schedule says (08:00 when there is no schedule for tonight).
 */
export async function goToBedNow(now = new Date()) {
  const config = await getBedtimeSettings();
  const today = localDay(now);
  const nights = await getNights(addDays(today, -1), today, config);
  const yesterday = nights.get(addDays(today, -1));
  const current = yesterday && now < yesterday.unlockAt ? yesterday : null;
  const night = current?.night ?? today;
  const scheduled = current ?? nights.get(today) ?? null;
  const targetAt = new Date(now.getTime() + SEQUENCE_MINUTES * 60_000);
  let unlockAt = scheduled?.unlockAt ?? nightTimes(night, { bedtime: "23:00", unlock: "08:00" }).unlockAt;
  if (unlockAt.getTime() < targetAt.getTime() + 4 * 3_600_000) unlockAt = new Date(targetAt.getTime() + 6 * 3_600_000);
  const values = { night, targetAt, unlockAt, graceMinutes: config.graceMinutes, status: "scheduled" as NightStatus, unlockedAt: null };
  await db.insert(bedtimeNights).values(values).onConflictDoUpdate({ target: bedtimeNights.night, set: values });
  return currentBedtime(now);
}

/** Unlock during the bedtime lock. Allowed, but the night counts as missed. */
export async function unlockEarly(now = new Date()) {
  const live = await currentBedtime(now);
  if (live.phase !== "locked" || !live.night) return { error: "There is no bedtime lock right now" as const };
  await db.update(bedtimeNights).set({ status: "unlocked", unlockedAt: now }).where(eq(bedtimeNights.night, live.night));
  return { ok: true as const };
}

/**
 * Turn the bedtime off for one night (a late hockey match, a late shift), or back on.
 * Only before the warning starts, so it can't be used to escape a lock that is already coming.
 */
export async function setSkipped(night: string, skipped: boolean, now = new Date()) {
  const config = await getBedtimeSettings();
  const n = (await getNights(night, night, config)).get(night);
  if (!n) return { error: "There is no bedtime that night" as const };
  const warnAt = new Date(n.targetAt.getTime() - config.warnMinutes * 60_000);
  if (now >= warnAt) return { error: "Too late: the bedtime warning has already started" as const };
  const status: NightStatus = skipped ? "skipped" : "scheduled";
  await db
    .insert(bedtimeNights)
    .values({ night, targetAt: n.targetAt, unlockAt: n.unlockAt, graceMinutes: n.graceMinutes, status })
    .onConflictDoUpdate({ target: bedtimeNights.night, set: { status } });
  return { ok: true as const };
}

export type NightResult = "made" | "missed" | "unlocked" | "skipped" | "pending" | "no_data" | "upcoming";

export type NightSummary = {
  night: string;
  targetAt: string;
  graceMinutes: number;
  /** When the band says you fell asleep. */
  sleepStart: string | null;
  /** Minutes after the bedtime you fell asleep (negative = before). */
  lateBy: number | null;
  result: NightResult;
};

/**
 * Made or not, per night, from the band's sleep data. The sleep of the night of the 11th is on the health row
 * of the 12th (the day you wake up), which is how Health Connect reports it.
 */
export async function nightSummaries(days = 14, now = new Date()): Promise<NightSummary[]> {
  const config = await getBedtimeSettings();
  const today = localDay(now);
  const from = addDays(today, -(days - 1));
  const [nights, health] = await Promise.all([
    getNights(from, today, config),
    db.select().from(healthDays).where(gte(healthDays.day, addDays(from, 1))),
  ]);
  const healthByDay = new Map(health.map((h) => [h.day, h]));

  const result: NightSummary[] = [];
  for (const n of [...nights.values()].reverse()) {
    const sleepStart = healthByDay.get(addDays(n.night, 1))?.sleepStart ?? null;
    const lateBy = sleepStart ? Math.round((sleepStart.getTime() - n.targetAt.getTime()) / 60_000) : null;
    let outcome: NightResult;
    if (n.status === "skipped") outcome = "skipped";
    else if (n.status === "unlocked") outcome = "unlocked";
    else if (now < n.targetAt) outcome = "upcoming";
    else if (lateBy !== null) outcome = lateBy <= n.graceMinutes ? "made" : "missed";
    // The band syncs some time after you wake up; until the evening after, the night is still waiting for data.
    else outcome = now.getTime() < n.unlockAt.getTime() + 12 * 3_600_000 ? "pending" : "no_data";
    result.push({ night: n.night, targetAt: n.targetAt.toISOString(), graceMinutes: n.graceMinutes, sleepStart: sleepStart?.toISOString() ?? null, lateBy, result: outcome });
  }
  return result;
}
