import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { focusSessions, healthDays, settings } from "@/db/schema";
import { nightSummaries } from "./bedtime";
import {
  applyAction,
  COINS_PER_FOCUS_MINUTE,
  GEMS_PER_BEDTIME_MADE,
  GEMS_PER_SLEEP_HOUR,
  starterCity,
  START_COINS,
  type CityAction,
  type CityState,
  type Wallet,
} from "./cityCatalog";

async function loadState(): Promise<CityState> {
  const [row] = await db.select().from(settings).where(eq(settings.key, "city"));
  if (row?.value && (row.value as CityState).v === 1) return row.value as CityState;
  const fresh = starterCity();
  await db.insert(settings).values({ key: "city", value: fresh }).onConflictDoNothing();
  return fresh;
}

async function saveState(state: CityState) {
  await db
    .insert(settings)
    .values({ key: "city", value: state })
    .onConflictDoUpdate({ target: settings.key, set: { value: state, updatedAt: new Date() } });
}

/**
 * Everything earned, worked out from the history each time, so nothing can be counted twice:
 * a coin per minute of finished focus, a gem per hour slept and three per bedtime made.
 */
async function earnings() {
  const [focus] = await db
    .select({ minutes: sql<number>`coalesce(sum(${focusSessions.plannedMinutes}), 0)::int` })
    .from(focusSessions)
    .where(and(eq(focusSessions.result, "completed")));
  const [sleep] = await db
    .select({ hours: sql<number>`coalesce(sum(floor(coalesce(${healthDays.sleepMinutes}, 0) / 60.0)), 0)::int` })
    .from(healthDays);
  const nights = await nightSummaries(366);
  const made = nights.filter((n) => n.result === "made").length;
  return { focusMinutes: Number(focus.minutes), sleepHours: Number(sleep.hours), bedtimesMade: made };
}

export async function getCity() {
  const [state, earned] = await Promise.all([loadState(), earnings()]);
  const wallet: Wallet = {
    ...earned,
    coins: START_COINS + earned.focusMinutes * COINS_PER_FOCUS_MINUTE - state.spentCoins,
    gems: earned.sleepHours * GEMS_PER_SLEEP_HOUR + earned.bedtimesMade * GEMS_PER_BEDTIME_MADE - state.spentGems,
  };
  return { state, wallet };
}

export async function cityAction(action: CityAction) {
  const { state, wallet } = await getCity();
  const result = applyAction(state, wallet, action);
  if ("error" in result) return result;
  await saveState(result.state);
  return { city: await getCity() };
}
