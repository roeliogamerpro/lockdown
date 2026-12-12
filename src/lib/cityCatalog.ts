/**
 * The city game's rules, shared by the server (which checks every action) and the browser (which shows prices).
 * Money (coins) comes from focus, gems come from sleep.
 */

export const GRID = 12;
export const START_COINS = 30;
export const COINS_PER_FOCUS_MINUTE = 1;
export const GEMS_PER_SLEEP_HOUR = 1;
export const GEMS_PER_BEDTIME_MADE = 3;

export type Kind = "road" | "house" | "shop" | "office" | "park";
export type Tile = { k: Kind; l: number } | null;

export type CityState = {
  v: 1;
  era: number;
  grid: Tile[][];
  spentCoins: number;
  spentGems: number;
  createdAt: string;
};

export const ERAS = [
  { era: 1, name: "Village", gems: 0, population: 0 },
  { era: 2, name: "Town", gems: 5, population: 6 },
  { era: 3, name: "City", gems: 15, population: 24 },
  { era: 4, name: "Metropolis", gems: 35, population: 60 },
  { era: 5, name: "Neon Tokyo", gems: 70, population: 140 },
] as const;

export const KINDS: Record<Kind, { name: string; cost: number; maxLevel: number; levels: string[]; about: string }> = {
  road: { name: "Road", cost: 2, maxLevel: 1, levels: ["Road"], about: "Cars drive on connected roads" },
  house: {
    name: "Homes",
    cost: 10,
    maxLevel: 5,
    levels: ["Cottage", "Townhouse", "Apartments", "Residential tower", "Neon tower"],
    about: "People live here: population unlocks new eras",
  },
  shop: {
    name: "Shop",
    cost: 20,
    maxLevel: 5,
    levels: ["Market stall", "Corner shop", "Department store", "Mall", "Neon arcade"],
    about: "Awnings, shop windows and later billboards",
  },
  office: {
    name: "Office",
    cost: 30,
    maxLevel: 5,
    levels: ["Workshop", "Office", "Business center", "Skyscraper", "Megacorp HQ"],
    about: "Grows into the tallest towers of the skyline",
  },
  park: {
    name: "Park",
    cost: 15,
    maxLevel: 5,
    levels: ["Garden", "Fountain park", "Plaza", "Sky garden", "Neon garden"],
    about: "Trees, fountains and lights",
  },
};

/** Coins to go from `level` to `level + 1`. */
export function upgradeCost(kind: Kind, level: number) {
  return Math.round(KINDS[kind].cost * Math.pow(2.4, level));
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

/** A small village to start with, so the world is alive from the first visit. */
export function starterCity(): CityState {
  const grid: Tile[][] = Array.from({ length: GRID }, () => Array.from({ length: GRID }, () => null));
  for (let i = 2; i <= 9; i++) grid[6][i] = { k: "road", l: 1 };
  for (let i = 3; i <= 8; i++) grid[i][5] = { k: "road", l: 1 };
  grid[5][4] = { k: "house", l: 1 };
  grid[7][4] = { k: "house", l: 1 };
  grid[5][6] = { k: "house", l: 1 };
  grid[7][6] = { k: "park", l: 1 };
  grid[5][7] = { k: "shop", l: 1 };
  return { v: 1, era: 1, grid, spentCoins: 0, spentGems: 0, createdAt: new Date().toISOString() };
}

export type CityAction =
  | { action: "build"; x: number; y: number; kind: Kind }
  | { action: "upgrade"; x: number; y: number }
  | { action: "demolish"; x: number; y: number }
  | { action: "era" };

export type Wallet = { coins: number; gems: number; focusMinutes: number; sleepHours: number; bedtimesMade: number };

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
