import "server-only";
import { and, eq, gte } from "drizzle-orm";
import { db } from "@/db";
import { focusSessions, healthDays, settings } from "@/db/schema";
import { nightSummaries } from "./bedtime";
import {
  applyAction,
  BREAK_GEMS,
  PRICE_VERSION,
  reprice,
  CALORIE_GOAL,
  COINS_PER_FOCUS_MINUTE,
  GEMS_PER_BEDTIME_MADE,
  GEMS_PER_SLEEP_HOUR,
  GOAL_COINS,
  GOAL_GEMS,
  starterCity,
  START_COINS,
  STEP_GOAL,
  type CityAction,
  type CityState,
  type Wallet,
} from "./cityCatalog";
import { localDay } from "./time";

async function loadState(): Promise<CityState> {
  const [row] = await db.select().from(settings).where(eq(settings.key, "city"));
  if (row?.value && (row.value as CityState).v === 2) {
    const state = row.value as CityState;
    if ((state.pv ?? 1) >= PRICE_VERSION) return state;
    // Prices changed: charge what's built at the new prices, so the difference comes back.
    const repriced = reprice(state);
    await saveState(repriced);
    return repriced;
  }
  // No city yet, or one from an older version: start over with an empty island.
  const fresh = starterCity();
  await saveState(fresh);
  return fresh;
}

async function saveState(state: CityState) {
  await db
    .insert(settings)
    .values({ key: "city", value: state })
    .onConflictDoUpdate({ target: settings.key, set: { value: state, updatedAt: new Date() } });
}

/**
 * Everything earned since the city was founded, worked out from the history each time so nothing is counted
 * twice: a coin per minute of finished focus, a gem per hour slept, three per bedtime made, and for every day
 * the step or calorie goal was reached 25 coins and 2 gems.
 */
async function earnings(since: Date) {
  const sinceDay = localDay(since);
  const [sessions, health, nights] = await Promise.all([
    db
      .select({ minutes: focusSessions.plannedMinutes })
      .from(focusSessions)
      .where(and(eq(focusSessions.result, "completed"), gte(focusSessions.endedAt, since))),
    db.select().from(healthDays).where(gte(healthDays.day, sinceDay)),
    nightSummaries(366),
  ]);
  const today = localDay(new Date());
  const todayRow = health.find((h) => h.day === today);
  return {
    focusMinutes: sessions.reduce((sum, s) => sum + s.minutes, 0),
    // A day's sleep is the night before it, so the founding day's own sleep happened before the city existed.
    sleepHours: health.filter((h) => h.day > sinceDay).reduce((sum, h) => sum + Math.floor((h.sleepMinutes ?? 0) / 60), 0),
    bedtimesMade: nights.filter((n) => n.night >= sinceDay && n.result === "made").length,
    stepGoals: health.filter((h) => (h.steps ?? 0) >= STEP_GOAL).length,
    calorieGoals: health.filter((h) => (h.calories ?? 0) >= CALORIE_GOAL).length,
    today: { steps: todayRow?.steps ?? null, calories: todayRow?.calories ?? null },
  };
}

export async function getCity() {
  const state = await loadState();
  const earned = await earnings(new Date(state.createdAt));
  const goals = earned.stepGoals + earned.calorieGoals;
  const wallet: Wallet = {
    ...earned,
    coins: START_COINS + earned.focusMinutes * COINS_PER_FOCUS_MINUTE + goals * GOAL_COINS - state.spentCoins,
    gems: earned.sleepHours * GEMS_PER_SLEEP_HOUR + earned.bedtimesMade * GEMS_PER_BEDTIME_MADE + goals * GOAL_GEMS - state.spentGems,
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

/** Pays for a bought break. Returns why it can't, or null when paid. */
export async function spendBreakGems(): Promise<string | null> {
  const { state, wallet } = await getCity();
  if (wallet.gems < BREAK_GEMS) return `A break costs ${BREAK_GEMS} gems; you have ${wallet.gems}`;
  await saveState({ ...state, spentGems: state.spentGems + BREAK_GEMS, breakGems: (state.breakGems ?? 0) + BREAK_GEMS });
  return null;
}
