"use client";

import { useEffect, useRef, useState } from "react";
import type { CityState, Wallet } from "@/lib/cityCatalog";
import { authHeaders } from "../useLive";
import type { CityEngine, Frame } from "./engine";
import { PRESETS, randomWeather, type WeatherMode } from "./weather";

export type CityData = { state: CityState; wallet: Wallet };

/** Loads the city (with a device token on the lock screen) and refreshes it now and then. */
export function useCity(token?: string, refreshMs = 0, enabled = true) {
  const [city, setCity] = useState<CityData | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let stop = false;
    const load = async () => {
      const res = await fetch(token ? `/api/city?token=${encodeURIComponent(token)}` : "/api/city", { headers: authHeaders(token) });
      if (res.ok && !stop) setCity(await res.json());
    };
    void load();
    const id = refreshMs ? setInterval(load, refreshMs) : undefined;
    return () => {
      stop = true;
      if (id) clearInterval(id);
    };
  }, [token, refreshMs, enabled]);
  return [city, setCity] as const;
}

/**
 * The 3D city in a box that fills its parent. Three.js is loaded only in the browser.
 * `interactive`: drag to turn, scroll to zoom, click a tile. Otherwise it slowly turns by itself (lock screen).
 */
export function CityScene({
  state,
  interactive = false,
  selected = null,
  onSelect,
  frame,
  weather = "random",
  className = "",
}: {
  state: CityState | null;
  interactive?: boolean;
  selected?: [number, number] | null;
  onSelect?: (x: number, y: number) => void;
  /** Where in the box the city goes, when panels cover part of it. */
  frame?: Frame;
  /** "random" changes every hour and a half; the others fix the weather. */
  weather?: WeatherMode;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<CityEngine | null>(null);
  const select = useRef(onSelect);
  select.current = onSelect;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    import("./engine")
      .then(({ CityEngine }) => {
        if (cancelled || !host.current) return;
        engine.current = new CityEngine(host.current, {
          interactive,
          autoRotate: !interactive,
          cinematic: !interactive,
          frame,
          onSelect: (x, y) => select.current?.(x, y),
        });
        setReady(true);
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      engine.current?.dispose();
      engine.current = null;
    };
  }, [interactive]);

  useEffect(() => {
    if (ready && state) engine.current?.setCity(state);
  }, [ready, state]);

  useEffect(() => {
    if (ready) engine.current?.select(selected);
  }, [ready, selected]);

  useEffect(() => {
    if (!ready) return;
    if (weather !== "random") {
      engine.current?.setWeather(PRESETS[weather]);
      return;
    }
    const update = () => engine.current?.setWeather(randomWeather());
    update();
    const id = setInterval(update, 60_000);
    return () => clearInterval(id);
  }, [ready, weather]);

  const frameKey = frame ? `${frame.x0},${frame.x1},${frame.y0},${frame.y1}` : "";
  useEffect(() => {
    if (ready && frame) engine.current?.setFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, frameKey]);

  return (
    <div ref={host} className={`overflow-hidden ${/\b(absolute|fixed)\b/.test(className) ? "" : "relative"} ${className}`}>
      {failed && <p className="absolute inset-0 grid place-items-center text-sm text-zinc-500">3D is not available on this device</p>}
    </div>
  );
}
