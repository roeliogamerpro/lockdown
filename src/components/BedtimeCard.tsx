"use client";

import Link from "next/link";
import { useState } from "react";
import { formatClock } from "./Timer";
import type { LiveBedtime } from "./useLive";

export function clock(iso: string) {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** Tonight's bedtime on the dashboard: when, a countdown during the warning, and skipping a night in advance. */
export function BedtimeCard({ bedtime, now }: { bedtime: LiveBedtime; now: number }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function act(action: "skip" | "unskip" | "unlock" | "now") {
    setBusy(true);
    setError("");
    const res = await fetch("/api/bedtime", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(action === "unlock" || action === "now" ? { action } : { action, night: bedtime.night }),
    });
    if (!res.ok) setError((await res.json().catch(() => null))?.error ?? "That didn't work");
    setBusy(false);
  }

  const sleepNow = (
    <button
      className="btn-primary"
      disabled={busy}
      onClick={() => act("now")}
      title="Starts the 15-minute sleep sequence now: PC locks, lamp dims, PC off after 10 minutes, power and phone off at 15"
    >
      Bedtime
    </button>
  );

  if (!bedtime.night || !bedtime.targetAt || !bedtime.unlockAt) {
    return (
      <div className="card flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs tracking-wide text-zinc-500 uppercase">Bedtime</p>
          <p className="mt-1 text-sm text-zinc-300">No bedtime tonight.</p>
          {error && <p className="mt-1 text-sm text-bad-300">{error}</p>}
        </div>
        <div className="flex gap-2">
          {sleepNow}
          <Link href="/settings" className="btn-ghost">Set bedtime</Link>
        </div>
      </div>
    );
  }

  const beforeWarning = bedtime.warnAt ? now < new Date(bedtime.warnAt).getTime() : false;

  return (
    <div className={`card flex flex-wrap items-center justify-between gap-4 ${bedtime.phase === "warning" ? "border-amber-500/60" : ""}`}>
      <div>
        <p className="text-xs tracking-wide text-zinc-500 uppercase">Bedtime tonight</p>
        {bedtime.status === "skipped" ? (
          <p className="mt-1 text-lg">Off tonight</p>
        ) : bedtime.status === "unlocked" ? (
          <p className="mt-1 text-lg">Unlocked early: tonight counts as missed</p>
        ) : bedtime.phase === "warning" ? (
          <p className="mt-1 text-lg text-amber-300">
            Sleep mode in <span className="font-mono tabular-nums">{formatClock(new Date(bedtime.lockAt ?? bedtime.targetAt).getTime() - now)}</span>, wrap it up
          </p>
        ) : bedtime.phase === "locked" ? (
          <p className="mt-1 text-lg">
            {now < new Date(bedtime.targetAt).getTime() ? `Sleep mode: lights out at ${clock(bedtime.targetAt)}` : `Locked until ${clock(bedtime.unlockAt)}. Go to sleep.`}
          </p>
        ) : (
          <p className="mt-1 text-lg">
            {clock(bedtime.targetAt)}{" "}
            <span className="text-sm text-zinc-500">
              · sleep mode from {clock(bedtime.lockAt ?? bedtime.targetAt)} · unlocks {clock(bedtime.unlockAt)}
            </span>
          </p>
        )}
        {error && <p className="mt-1 text-sm text-bad-300">{error}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {bedtime.phase !== "locked" && sleepNow}
        {beforeWarning && bedtime.status === "scheduled" && (
          <button className="btn-ghost" disabled={busy} onClick={() => act("skip")} title="For a late match or shift. Only before the warning.">
            Skip tonight
          </button>
        )}
        {beforeWarning && bedtime.status === "skipped" && (
          <button className="btn-ghost" disabled={busy} onClick={() => act("unskip")}>Turn back on</button>
        )}
        <Link href="/settings" className="btn-ghost">Schedule</Link>
      </div>
    </div>
  );
}

const LABELS: Record<string, { text: string; className: string }> = {
  made: { text: "Made", className: "text-emerald-300" },
  missed: { text: "Missed", className: "text-bad-300" },
  unlocked: { text: "Unlocked", className: "text-bad-300" },
  skipped: { text: "Off", className: "text-zinc-500" },
  pending: { text: "Waiting for band", className: "text-zinc-500" },
  no_data: { text: "No data", className: "text-zinc-500" },
  upcoming: { text: "Tonight", className: "text-zinc-400" },
};

/** One cell in the two-week table: the result plus how late (or early) you fell asleep. */
export function BedtimeResult({ result, lateBy }: { result: string; lateBy: number | null }) {
  const label = LABELS[result] ?? { text: result, className: "" };
  const detail =
    lateBy === null || result === "upcoming" ? "" : lateBy <= 0 ? ` (${-lateBy}m early)` : ` (${lateBy}m late)`;
  return (
    <span className={`text-xs whitespace-nowrap ${label.className}`}>
      {label.text}
      <span className="text-zinc-500">{detail}</span>
    </span>
  );
}
