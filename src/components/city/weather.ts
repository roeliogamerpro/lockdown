/**
 * The city's sky: the real position of the sun over the Netherlands (so sunrise and sunset happen when they do
 * outside, whatever the device's time zone), and random weather that changes every hour and a half.
 */
export type Weather = { rain: number; snow: number; clouds: number; storm: boolean };
export type WeatherMode = "random" | "clear" | "rain" | "storm" | "snow";

/** Middle of the Netherlands. */
const LAT = 52.1;
const LON = 5.2;

export const PRESETS: Record<Exclude<WeatherMode, "random">, Weather> = {
  clear: { rain: 0, snow: 0, clouds: 0.15, storm: false },
  rain: { rain: 0.7, snow: 0, clouds: 0.85, storm: false },
  storm: { rain: 1, snow: 0, clouds: 1, storm: true },
  snow: { rain: 0, snow: 0.85, clouds: 0.75, storm: false },
};

const BLOCK_MS = 90 * 60_000;

/**
 * Random weather, the same on every screen during the same hour and a half: mostly dry, sometimes rain,
 * now and then a storm, and snow only in winter.
 */
export function randomWeather(date = new Date()): Weather {
  const k = Math.floor(date.getTime() / BLOCK_MS);
  const h = (n: number) => {
    const s = Math.sin(k * 12.9898 + n * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };
  const roll = h(1);
  const winter = [11, 0, 1].includes(date.getUTCMonth());
  if (roll < 0.04) return PRESETS.storm;
  if (winter && roll < 0.1) return { ...PRESETS.snow, snow: 0.5 + h(2) * 0.5 };
  if (roll < 0.24) return { rain: 0.35 + h(3) * 0.6, snow: 0, clouds: 0.8, storm: false };
  if (roll < 0.5) return { rain: 0, snow: 0, clouds: 0.55 + h(4) * 0.35, storm: false };
  return { rain: 0, snow: 0, clouds: h(5) * 0.45, storm: false };
}

/** The sun as seen from the Netherlands: elevation and azimuth (from north, clockwise) in degrees. */
export function sunPosition(date = new Date()) {
  const rad = Math.PI / 180;
  const d = date.getTime() / 86_400_000 + 2440587.5 - 2451545.0;
  const g = (357.529 + 0.98560028 * d) * rad;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  const ha = ((gmst * 15 + LON) * rad - ra) % (2 * Math.PI);
  const lat = LAT * rad;
  const el = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(lat) - Math.tan(dec) * Math.cos(lat)) + Math.PI;
  return { elevation: el / rad, azimuth: ((az / rad) % 360 + 360) % 360 };
}

/**
 * How dark it is: 0 in daylight, 1 at night. Follows the sun: dusk starts just before sunset and it is fully
 * dark when the sun is 8° below the horizon.
 */
export function darkness(date = new Date()) {
  const { elevation } = sunPosition(date);
  const t = Math.min(1, Math.max(0, (elevation + 8) / 12));
  return 1 - t * t * (3 - 2 * t);
}

/** `?at=2026-12-12T22:00` in the address moves the city's clock (for trying out night or dawn). */
export function cityNow() {
  if (typeof location === "undefined") return new Date();
  const at = new URLSearchParams(location.search).get("at");
  if (!at) return new Date();
  const t = new Date(at);
  if (Number.isNaN(t.getTime())) return new Date();
  if (!offset) offset = { at, delta: t.getTime() - Date.now() };
  return new Date(Date.now() + offset.delta);
}
let offset: { at: string; delta: number } | null = null;
