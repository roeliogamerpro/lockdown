/**
 * The city game's rules, shared by the server (which checks every action) and the browser (which shows prices).
 * Money (coins) comes from focus, gems come from sleep.
 */

export const GRID = 12;
export const START_COINS = 30;
export const COINS_PER_FOCUS_MINUTE = 1;
/** Gems are rare: only for going to bed on time and reaching your daily goals. */
export const GEMS_PER_BEDTIME_MADE = 2;
/** Daily goals from the band: each one reached pays out once per day. */
export const STEP_GOAL = 10_000;
export const CALORIE_GOAL = 600;
export const GOAL_COINS = 25;
export const GOAL_GEMS = 1;
/** A break bought during focus. */
export const BREAK_GEMS = 3;
export const BREAK_MINUTES = 5;
/** Bump when prices change: what's built is then charged again at the new prices (the difference comes back). */
export const PRICE_VERSION = 3;

export type Kind = "road" | "house" | "shop" | "office" | "park";
export type Tile = { k: Kind; l: number } | null;

export type CityState = {
  /** Bumping this starts everyone over with a fresh city. */
  v: 2;
  era: number;
  grid: Tile[][];
  spentCoins: number;
  spentGems: number;
  /** Gems spent on breaks (part of spentGems). */
  breakGems?: number;
  /** The prices `spentCoins` was worked out with. */
  pv?: number;
  createdAt: string;
};

export const ERAS = [
  { era: 1, name: "Village", gems: 0, population: 0 },
  { era: 2, name: "Town", gems: 5, population: 6 },
  { era: 3, name: "City", gems: 15, population: 20 },
  { era: 4, name: "Metropolis", gems: 35, population: 50 },
  { era: 5, name: "Neon Tokyo", gems: 70, population: 110 },
] as const;

export const KINDS: Record<Kind, { name: string; cost: number; maxLevel: number; levels: string[]; about: string }> = {
  road: { name: "Road", cost: 1, maxLevel: 1, levels: ["Road"], about: "Cars drive on connected roads" },
  house: {
    name: "Homes",
    cost: 5,
    maxLevel: 5,
    levels: ["Cottage", "Townhouse", "Apartments", "Residential tower", "Neon tower"],
    about: "People live here: population unlocks new eras",
  },
  shop: {
    name: "Shop",
    cost: 8,
    maxLevel: 5,
    levels: ["Market stall", "Corner shop", "Department store", "Mall", "Neon arcade"],
    about: "Awnings, shop windows and later billboards",
  },
  office: {
    name: "Office",
    cost: 10,
    maxLevel: 5,
    levels: ["Workshop", "Office", "Business center", "Skyscraper", "Megacorp HQ"],
    about: "Grows into the tallest towers of the skyline",
  },
  park: {
    name: "Park",
    cost: 6,
    maxLevel: 5,
    levels: ["Garden", "Fountain park", "Plaza", "Sky garden", "Neon garden"],
    about: "Trees, fountains and lights",
  },
};

/** Coins to go from `level` to `level + 1`. */
export function upgradeCost(kind: Kind, level: number) {
  return Math.round(KINDS[kind].cost * Math.pow(1.7, level));
}

/** Coins put into a tile in total; half comes back when it is demolished. */
export function tileValue(tile: NonNullable<Tile>) {
  let total = KINDS[tile.k].cost;
  for (let l = 1; l < tile.l; l++) total += upgradeCost(tile.k, l);
  return total;
}

const HOUSE_POPULATION = [2, 6, 16, 40, 100];

export function population(state: CityState) {
  let total = 0;
  for (const row of state.grid) for (const tile of row) if (tile?.k === "house") total += HOUSE_POPULATION[tile.l - 1];
  return total;
}

export function eraInfo(era: number) {
  return ERAS[Math.min(ERAS.length, Math.max(1, era)) - 1];
}

/** An empty island: everything on it is built with what you earn from now on. */
export function starterCity(): CityState {
  const grid: Tile[][] = Array.from({ length: GRID }, () => Array.from({ length: GRID }, () => null));
  return { v: 2, era: 1, grid, spentCoins: 0, spentGems: 0, breakGems: 0, pv: PRICE_VERSION, createdAt: new Date().toISOString() };
}

/** What is built and reached, at today's prices: used when prices change. */
export function reprice(state: CityState): CityState {
  let coins = 0;
  for (const row of state.grid) for (const tile of row) if (tile) coins += tileValue(tile);
  let gems = 0;
  for (let e = 2; e <= state.era; e++) gems += eraInfo(e).gems;
  return { ...state, spentCoins: coins, spentGems: gems + (state.breakGems ?? 0), pv: PRICE_VERSION };
}

export type CityAction =
  | { action: "build"; x: number; y: number; kind: Kind }
  | { action: "upgrade"; x: number; y: number }
  | { action: "demolish"; x: number; y: number }
  | { action: "era" };

export type Wallet = {
  coins: number;
  gems: number;
  focusMinutes: number;
  sleepHours: number;
  bedtimesMade: number;
  stepGoals: number;
  calorieGoals: number;
  /** Today's numbers from the band, for the goal bars. */
  today: { steps: number | null; calories: number | null };
};

/** Checks an action against the rules. Returns the new state, or the reason it isn't allowed. */
export function applyAction(state: CityState, wallet: Wallet, a: CityAction): { state: CityState } | { error: string } {
  const next: CityState = structuredClone(state);
  if (a.action === "era") {
    const target = eraInfo(state.era + 1);
    if (state.era >= ERAS.length) return { error: "This is already the last era" };
    if (population(state) < target.population) return { error: `${target.name} needs ${target.population} inhabitants` };
    if (wallet.gems < target.gems) return { error: `${target.name} costs ${target.gems} gems` };
    next.era += 1;
    next.spentGems += target.gems;
    return { state: next };
  }
  const { x, y } = a;
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= GRID || y >= GRID) return { error: "Outside the map" };
  const tile = state.grid[y][x];
  if (a.action === "build") {
    if (tile) return { error: "Something is already built here" };
    const cost = KINDS[a.kind].cost;
    if (wallet.coins < cost) return { error: `Costs ${cost} coins` };
    next.grid[y][x] = { k: a.kind, l: 1 };
    next.spentCoins += cost;
    return { state: next };
  }
  if (!tile) return { error: "Nothing built here" };
  if (a.action === "upgrade") {
    if (tile.l >= KINDS[tile.k].maxLevel) return { error: "Already at the highest level" };
    if (tile.l + 1 > state.era) return { error: `Needs the ${eraInfo(tile.l + 1).name} era first` };
    const cost = upgradeCost(tile.k, tile.l);
    if (wallet.coins < cost) return { error: `Costs ${cost} coins` };
    next.grid[y][x] = { k: tile.k, l: tile.l + 1 };
    next.spentCoins += cost;
    return { state: next };
  }
  // Demolish: half of what went into it comes back.
  next.grid[y][x] = null;
  next.spentCoins -= Math.floor(tileValue(tile) / 2);
  return { state: next };
}
