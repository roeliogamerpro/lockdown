"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { WeatherMode } from "@/components/city/weather";
import { CityScene, type CityData } from "@/components/city/CityScene";
import {
  CALORIE_GOAL,
  COINS_PER_FOCUS_MINUTE,
  eraInfo,
  ERAS,
  GEMS_PER_BEDTIME_MADE,
  GEMS_PER_SLEEP_HOUR,
  GOAL_COINS,
  GOAL_GEMS,
  KINDS,
  population,
  STEP_GOAL,
  tileValue,
  upgradeCost,
  type CityAction,
  type Kind,
} from "@/lib/cityCatalog";

const BUILD_ORDER: Kind[] = ["road", "house", "shop", "office", "park"];

export function CityBuilder({ initial }: { initial: CityData }) {
  const [city, setCity] = useState(initial);
  const [selected, setSelected] = useState<[number, number] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [celebrate, setCelebrate] = useState<string | null>(null);
  const [weather, setWeather] = useState<WeatherMode>("random");

  // ?weather=rain etc. to preview; otherwise the real weather.
  useEffect(() => {
    const w = new URLSearchParams(window.location.search).get("weather");
    if (w && ["random", "clear", "rain", "storm", "snow"].includes(w)) setWeather(w as WeatherMode);
  }, []);

  const { state, wallet } = city;
  const pop = population(state);
  const era = eraInfo(state.era);
  const next = state.era < ERAS.length ? eraInfo(state.era + 1) : null;
  const tile = selected ? state.grid[selected[1]][selected[0]] : null;

  useEffect(() => {
    if (!celebrate) return;
    const id = setTimeout(() => setCelebrate(null), 4200);
    return () => clearTimeout(id);
  }, [celebrate]);

  async function act(action: CityAction) {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/city", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action) });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(body.error ?? "Something went wrong");
      return;
    }
    setCity(body);
    if (action.action === "era") setCelebrate(eraInfo(body.state.era).name);
  }

  return (
    <main className="relative h-screen overflow-hidden bg-zinc-950">
      <CityScene
        state={state}
        interactive
        weather={weather}
        selected={selected}
        onSelect={(x, y) => setSelected([x, y])}
        className="absolute inset-0"
      />

      {/* Top bar: wallet and era */}
      <header className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-3 p-4">
        <div className="pointer-events-auto flex items-center gap-2">
          <Link href="/" className="btn-ghost glass">← Lockdown</Link>
          <div className="glass flex items-center gap-4 rounded-xl px-4 py-2">
            <Stat icon={<Coin />} value={wallet.coins} label="coins" />
            <Stat icon={<Gem />} value={wallet.gems} label="gems" />
            <Stat icon={<People />} value={pop} label="inhabitants" />
          </div>
        </div>
        <div className="glass pointer-events-auto w-full max-w-sm rounded-xl px-4 py-3 sm:w-auto sm:min-w-80">
          <div className="flex items-baseline justify-between gap-4">
            <p className="text-xs tracking-widest text-zinc-400 uppercase">Era {state.era}</p>
            <p className="text-lg font-semibold text-accent-300 text-glow">{era.name}</p>
          </div>
          {next ? (
            <>
              <Progress label="Inhabitants" value={pop} goal={next.population} />
              <Progress label="Gems" value={wallet.gems} goal={next.gems} />
              <button
                className="btn-primary mt-3 w-full"
                disabled={busy || pop < next.population || wallet.gems < next.gems}
                onClick={() => act({ action: "era" })}
              >
                Grow into {next.name} · {next.gems} gems
              </button>
            </>
          ) : (
            <p className="mt-1 text-sm text-zinc-400">The final era. Keep building up.</p>
          )}
        </div>
      </header>

      {/* Tile panel */}
      {selected && (
        <aside className="glass absolute right-4 bottom-4 w-[min(360px,calc(100%-2rem))] rounded-2xl p-4">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-xs tracking-widest text-zinc-400 uppercase">
              Plot {selected[0] + 1}·{selected[1] + 1}
            </p>
            <button className="text-sm text-zinc-400 hover:text-zinc-100" onClick={() => setSelected(null)}>
              Close
            </button>
          </div>
          {!tile ? (
            <div className="grid grid-cols-1 gap-2">
              {BUILD_ORDER.map((k) => (
                <button
                  key={k}
                  disabled={busy || wallet.coins < KINDS[k].cost}
                  onClick={() => act({ action: "build", x: selected[0], y: selected[1], kind: k })}
                  className="flex items-center justify-between gap-3 rounded-xl border border-zinc-700 px-3 py-2 text-left transition hover:border-accent-500 hover:bg-accent-500/10 disabled:opacity-40 disabled:hover:border-zinc-700 disabled:hover:bg-transparent"
                >
                  <span>
                    <span className="block text-sm font-medium">{k === "road" ? "Road" : KINDS[k].levels[0]}</span>
                    <span className="block text-xs text-zinc-400">{KINDS[k].about}</span>
                  </span>
                  <Price coins={KINDS[k].cost} />
                </button>
              ))}
            </div>
          ) : (
            <div>
              <p className="text-xl font-semibold">{KINDS[tile.k].levels[tile.l - 1]}</p>
              <p className="text-sm text-zinc-400">
                {KINDS[tile.k].maxLevel > 1 ? `${KINDS[tile.k].name} · level ${tile.l} of ${KINDS[tile.k].maxLevel}` : KINDS[tile.k].about}
              </p>
              {tile.l < KINDS[tile.k].maxLevel && (
                <button
                  className="btn-primary mt-4 w-full justify-between"
                  disabled={busy || tile.l + 1 > state.era || wallet.coins < upgradeCost(tile.k, tile.l)}
                  onClick={() => act({ action: "upgrade", x: selected[0], y: selected[1] })}
                >
                  <span>Upgrade to {KINDS[tile.k].levels[tile.l]}</span>
                  <Price coins={upgradeCost(tile.k, tile.l)} />
                </button>
              )}
              {tile.l < KINDS[tile.k].maxLevel && tile.l + 1 > state.era && (
                <p className="mt-2 text-xs text-zinc-400">Needs the {eraInfo(tile.l + 1).name} era first.</p>
              )}
              <button className="btn-ghost mt-2 w-full" disabled={busy} onClick={() => act({ action: "demolish", x: selected[0], y: selected[1] })}>
                Demolish (+{Math.floor(tileValue(tile) / 2)} coins back)
              </button>
            </div>
          )}
          {error && <p className="mt-3 text-sm text-accent-300">{error}</p>}
        </aside>
      )}

      {/* How you earn */}
      {!selected && (
        <aside className="glass absolute bottom-4 left-4 max-w-xs rounded-2xl p-4 text-sm text-zinc-300">
          <p className="mb-2 text-xs tracking-widest text-zinc-400 uppercase">How you earn</p>
          <p className="flex items-center gap-2"><Coin /> {COINS_PER_FOCUS_MINUTE} per minute of finished focus</p>
          <p className="mt-1 flex items-center gap-2"><Gem /> {GEMS_PER_SLEEP_HOUR} per hour of sleep</p>
          <p className="mt-1 flex items-center gap-2"><Gem /> +{GEMS_PER_BEDTIME_MADE} for every bedtime made</p>
          <p className="mt-1 flex items-center gap-2">
            <Coin /> +{GOAL_COINS} <Gem /> +{GOAL_GEMS} per daily goal reached
          </p>
          <p className="mt-4 mb-1 text-xs tracking-widest text-zinc-400 uppercase">Today&apos;s goals</p>
          <Progress label="Steps" value={wallet.today.steps ?? 0} goal={STEP_GOAL} />
          <Progress label="Active kcal" value={wallet.today.calories ?? 0} goal={CALORIE_GOAL} />
          <p className="mt-3 text-xs text-zinc-500">Click a plot to build. Drag to turn, scroll to zoom.</p>
          <p className="mt-4 mb-2 text-xs tracking-widest text-zinc-400 uppercase">Weather</p>
          <div className="flex flex-wrap gap-1.5">
            {(["random", "clear", "rain", "storm", "snow"] as const).map((w) => (
              <button
                key={w}
                onClick={() => setWeather(w)}
                className={`rounded-lg border px-2.5 py-1 text-xs capitalize transition ${
                  weather === w ? "border-accent-400 bg-accent-400/15 text-accent-100" : "border-zinc-700 text-zinc-400 hover:border-zinc-500"
                }`}
              >
                {w}
              </button>
            ))}
          </div>
        </aside>
      )}

      {celebrate && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="animate-[rise_4.2s_ease-out_forwards] text-center">
            <p className="text-sm tracking-[0.4em] text-zinc-300 uppercase">Your world grew into</p>
            <p className="text-glow mt-2 text-6xl font-bold text-accent-300 sm:text-7xl">{celebrate}</p>
          </div>
        </div>
      )}
    </main>
  );
}

function Stat({ icon, value, label }: { icon: React.ReactNode; value: number; label: string }) {
  return (
    <span className="flex items-center gap-1.5" title={label}>
      {icon}
      <span className="font-semibold tabular-nums">{value.toLocaleString("nl-NL")}</span>
    </span>
  );
}

function Progress({ label, value, goal }: { label: string; value: number; goal: number }) {
  const p = goal ? Math.min(1, value / goal) : 1;
  return (
    <div className="mt-2">
      <div className="flex justify-between text-xs text-zinc-400">
        <span>{label}</span>
        <span className={`tabular-nums ${value >= goal ? "text-accent-300" : ""}`}>
          {value >= goal ? "Reached · " : ""}
          {Math.min(value, goal).toLocaleString("nl-NL")} / {goal.toLocaleString("nl-NL")}
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-800">
        <div className="h-full rounded-full bg-accent-400 shadow-[0_0_10px_var(--color-accent-400)] transition-all" style={{ width: `${p * 100}%` }} />
      </div>
    </div>
  );
}

function Price({ coins }: { coins: number }) {
  return (
    <span className="flex shrink-0 items-center gap-1 text-sm font-semibold tabular-nums">
      <Coin /> {coins}
    </span>
  );
}

export function Coin() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <circle cx="8" cy="8" r="7" fill="#ffd23d" stroke="#b8860b" strokeWidth="1.5" />
      <path d="M8 4.5v7M6 6.3h3a1.2 1.2 0 010 2.4H7a1.2 1.2 0 000 2.4h3" stroke="#8a6200" strokeWidth="1.2" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function Gem() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path d="M4 2h8l3 4-7 8-7-8z" fill="#5ee7ff" stroke="#0aa5c8" strokeWidth="1" strokeLinejoin="round" />
      <path d="M1 6h14M5.5 2L8 14l2.5-12" stroke="#0aa5c8" strokeWidth="0.8" fill="none" />
    </svg>
  );
}

function People() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden fill="currentColor" className="text-zinc-300">
      <circle cx="5.5" cy="5" r="2.3" />
      <circle cx="11" cy="5.5" r="2" />
      <path d="M1 14c0-3 2-4.5 4.5-4.5S10 11 10 14zM9.5 9.6c.5-.2 1-.3 1.5-.3 2.2 0 4 1.3 4 4.7h-4" />
    </svg>
  );
}
