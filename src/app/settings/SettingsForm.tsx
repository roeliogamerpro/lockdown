"use client";

import Link from "next/link";
import { useState } from "react";
import type { BedtimeSettings } from "@/lib/bedtime";

// Index 0 is the night from Sunday to Monday, like the server. Shown starting on Monday.
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const NIGHTS = ["Sun → Mon", "Mon → Tue", "Tue → Wed", "Wed → Thu", "Thu → Fri", "Fri → Sat", "Sat → Sun"];

export function SettingsForm({ initial }: { initial: BedtimeSettings }) {
  const [config, setConfig] = useState(initial);
  // Remembers the times of a night you switch off, so switching it back on restores them.
  const [lastTimes, setLastTimes] = useState(initial.days.map((d) => d ?? { bedtime: "23:30", unlock: "07:00" }));
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  function setDay(i: number, value: { bedtime: string; unlock: string } | null) {
    setConfig((c) => ({ ...c, days: c.days.map((d, j) => (j === i ? value : d)) }));
    if (value) setLastTimes((t) => t.map((d, j) => (j === i ? value : d)));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    const res = await fetch("/api/bedtime", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(config),
    });
    setMessage(res.ok ? "Saved" : (await res.json().catch(() => null))?.error ?? "Could not save");
    setBusy(false);
  }

  return (
    <main className="mx-auto max-w-2xl p-4 sm:p-6">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Bedtime</h1>
        <Link href="/" className="btn-ghost">Back</Link>
      </header>

      <form onSubmit={save} className="space-y-4">
        <label className="card flex cursor-pointer items-center justify-between gap-4">
          <span>
            <span className="block font-medium">Bedtime lock</span>
            <span className="text-sm text-zinc-400">Your PC locks at bedtime until the unlock time in the morning.</span>
          </span>
          <input
            type="checkbox"
            className="h-5 w-5 accent-rose-500"
            checked={config.enabled}
            onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
          />
        </label>

        <div className="card">
          <div className="mb-2 grid grid-cols-[1fr_auto_auto] gap-3 text-xs text-zinc-500 uppercase">
            <span>Night</span>
            <span className="w-32">Bedtime</span>
            <span className="w-32">Unlock</span>
          </div>
          {ORDER.map((i) => {
            const day = config.days[i];
            return (
              <div key={i} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 border-t border-zinc-800 py-2">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="accent-rose-500"
                    checked={Boolean(day)}
                    onChange={(e) => setDay(i, e.target.checked ? lastTimes[i] : null)}
                  />
                  {NIGHTS[i]}
                </label>
                <input
                  type="time"
                  className="input w-32"
                  disabled={!day}
                  value={day?.bedtime ?? ""}
                  onChange={(e) => day && setDay(i, { ...day, bedtime: e.target.value })}
                  required={Boolean(day)}
                />
                <input
                  type="time"
                  className="input w-32"
                  disabled={!day}
                  value={day?.unlock ?? ""}
                  onChange={(e) => day && setDay(i, { ...day, unlock: e.target.value })}
                  required={Boolean(day)}
                />
              </div>
            );
          })}
          <p className="mt-3 text-xs text-zinc-500">A bedtime after midnight (like 00:30) counts for the night it belongs to.</p>
        </div>

        <div className="card grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="grace">Made if asleep within (minutes)</label>
            <input
              id="grace"
              type="number"
              min={0}
              max={120}
              className="input"
              value={config.graceMinutes}
              onChange={(e) => setConfig({ ...config, graceMinutes: Number(e.target.value) || 0 })}
            />
          </div>
          <div>
            <label className="label" htmlFor="warn">Warning before the lock (minutes)</label>
            <input
              id="warn"
              type="number"
              min={0}
              max={60}
              className="input"
              value={config.warnMinutes}
              onChange={(e) => setConfig({ ...config, warnMinutes: Number(e.target.value) || 0 })}
            />
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button className="btn-primary" disabled={busy}>Save</button>
          {message && <span className="text-sm text-zinc-400">{message}</span>}
        </div>
      </form>
    </main>
  );
}
