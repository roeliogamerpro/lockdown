/** Time zone helpers. Everything the user sees (days, bedtimes) is in LOCKDOWN_TIMEZONE, not the server's zone. */

export const TIME_ZONE = process.env.LOCKDOWN_TIMEZONE || "Europe/Amsterdam";

const partsFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function parts(date: Date) {
  const p = Object.fromEntries(partsFormat.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, s: +p.second };
}

/** "2026-12-11" for this moment in the user's time zone. */
export function localDay(date: Date): string {
  const { y, m, d } = parts(date);
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** 0 = Sunday … 6 = Saturday, for a "YYYY-MM-DD" day. */
export function weekday(day: string): number {
  return new Date(day + "T12:00:00Z").getUTCDay();
}

export function addDays(day: string, n: number): string {
  const date = new Date(day + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

/** The moment it is `time` ("23:30") on `day` in the user's time zone, also around daylight saving changes. */
export function zonedTime(day: string, time: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  const wanted = Date.UTC(y, m - 1, d, h, min);
  // The offset of the zone at a moment: what the wall clock says minus the moment itself.
  const offsetAt = (t: number) => {
    const p = parts(new Date(t));
    return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - t;
  };
  let t = wanted - offsetAt(wanted);
  t = wanted - offsetAt(t);
  return new Date(t);
}

/** "23:30" in the user's time zone. */
export function localTime(date: Date): string {
  const { h, min } = parts(date);
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}
