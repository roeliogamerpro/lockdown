"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BedtimeCard, BedtimeResult } from "@/components/BedtimeCard";
import { Chat } from "@/components/Chat";
import { BuyBreak } from "@/components/BuyBreak";
import { HoldButton } from "@/components/HoldButton";
import { PauseButton } from "@/components/PauseButton";
import { Timer } from "@/components/Timer";
import { useLive, useNow, type LiveState } from "@/components/useLive";
import { CALORIE_GOAL, STEP_GOAL } from "@/lib/cityCatalog";
import type { History } from "@/lib/history";
import { StartForm } from "./StartForm";

function hoursMinutes(minutes: number | null) {
  if (minutes === null) return "–";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
}

/** "Goal reached" or how much is left, for the step and calorie tiles. */
function goalText(value: number | null, goal: number, unit: string) {
  if ((value ?? 0) >= goal) return "Goal reached · +25 coins, +1 gem";
  return `${number(goal - (value ?? 0))} ${unit} to the goal of ${number(goal)}`;
}

function number(n: number | null) {
  return n === null ? "–" : n.toLocaleString("nl-NL");
}

export function Dashboard({ initialState, initialHistory }: { initialState: LiveState; initialHistory: History }) {
  const { state, offset, connected } = useLive(undefined, initialState);
  const now = useNow(offset);
  const [history, setHistory] = useState(initialHistory);
  const session = state?.session ?? null;

  const refresh = useCallback(async () => {
    const res = await fetch("/api/history");
    if (res.ok) setHistory(await res.json());
  }, []);

  // Session started or ended, or the bedtime changed: refresh the history.
  useEffect(() => {
    void refresh();
  }, [session?.id, state?.bedtime.status, state?.bedtime.phase, refresh]);

  async function giveUp() {
    await fetch("/api/session", { method: "DELETE" });
  }

  async function logout() {
    await fetch("/api/logout", { method: "POST" });
    window.location.href = "/login";
  }

  const today = history.days[0];
  const judged = history.days.map((d) => d.bedtime).filter((b) => b && ["made", "missed", "unlocked"].includes(b.result));
  const made = judged.filter((b) => b?.result === "made").length;
  const maxFocus = Math.max(60, ...history.days.map((d) => d.focusMinutes));

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6">
      <header className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h1 className="text-glow text-xl font-semibold tracking-wide text-accent-100">Lockdown</h1>
          <span
            className={`h-2 w-2 rounded-full ${connected ? "bg-accent-400 shadow-[0_0_8px_var(--color-accent-400)]" : "bg-zinc-600"}`}
            title={connected ? "Live" : "Reconnecting…"}
          />
        </div>
        <nav className="flex gap-2">
          <Link href="/city" className="btn-primary">City</Link>
          <Link href="/settings" className="btn-ghost">Bedtime</Link>
          <Link href="/devices" className="btn-ghost">Devices</Link>
          <button onClick={logout} className="btn-ghost">Log out</button>
        </nav>
      </header>

      <div className="grid gap-4 lg:grid-cols-[1fr_420px]">
        <section className="card flex flex-col items-center justify-center py-8">
          {session ? (
            <div className="flex flex-col items-center gap-5">
              <Timer session={session} now={now} />
              {session.task && <p className="max-w-md text-center text-lg">{session.task}</p>}
              {session.mode === "pc" && (
                <p className="text-center text-sm text-zinc-400">Allowed: {session.allowedSites.join(", ")}</p>
              )}
              <HoldButton onDone={giveUp}>Hold to give up</HoldButton>
              <PauseButton session={session} className="w-full max-w-xs" />
              {session.phase.kind === "work" && !session.pausedAt && <BuyBreak className="w-full max-w-xs" />}
            </div>
          ) : (
            <StartForm />
          )}
        </section>

        <section className="card flex h-[560px] flex-col">
          <h2 className="mb-3 text-sm font-medium text-zinc-300">Claude</h2>
          <Chat sessionId={session?.id ?? null} className="flex-1" />
        </section>
      </div>

      {state && (
        <section className="mt-4">
          <BedtimeCard bedtime={state.bedtime} now={now} />
        </section>
      )}

      <section className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-5">
        <Tile label="Focus today" value={hoursMinutes(today.focusMinutes)} sub={`${today.completed} done · ${today.gaveUp} given up`} />
        <Tile label="Steps today" value={number(today.steps)} sub={goalText(today.steps, STEP_GOAL, "steps")} />
        <Tile label="Calories today" value={today.calories === null ? "–" : `${number(today.calories)} kcal`} sub={goalText(today.calories, CALORIE_GOAL, "kcal")} />
        <Tile label="Sleep last night" value={hoursMinutes(today.sleepMinutes)} />
        <Tile label="Bedtimes made" value={judged.length ? `${made} / ${judged.length}` : "–"} sub="last two weeks" />
      </section>

      <section className="card mt-4 overflow-x-auto">
        <h2 className="mb-3 text-sm font-medium text-zinc-300">Last two weeks</h2>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-zinc-500 uppercase">
            <tr>
              <th className="py-2 pr-4 font-medium">Day</th>
              <th className="py-2 pr-4 font-medium">Focus</th>
              <th className="py-2 pr-4 font-medium" title="The bedtime of the night before">Bedtime</th>
              <th className="py-2 pr-4 font-medium">Sleep</th>
              <th className="py-2 pr-4 text-right font-medium">Steps</th>
              <th className="py-2 text-right font-medium">Calories</th>
            </tr>
          </thead>
          <tbody>
            {history.days.map((d) => (
              <tr key={d.day} className="border-t border-zinc-800">
                <td className="py-2 pr-4 whitespace-nowrap text-zinc-400">
                  {new Date(d.day + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}
                </td>
                <td className="w-full py-2 pr-4">
                  <div className="flex items-center gap-2">
                    <div className="h-2 rounded-full bg-accent-400 shadow-[0_0_8px_var(--color-accent-400)]" style={{ width: `${(d.focusMinutes / maxFocus) * 100}%`, minWidth: d.focusMinutes ? 4 : 0 }} />
                    <span className="text-xs whitespace-nowrap text-zinc-400">{d.focusMinutes ? hoursMinutes(d.focusMinutes) : ""}</span>
                  </div>
                </td>
                <td className="py-2 pr-4">{d.bedtime ? <BedtimeResult result={d.bedtime.result} lateBy={d.bedtime.lateBy} /> : <span className="text-zinc-600">–</span>}</td>
                <td className="py-2 pr-4 whitespace-nowrap">{hoursMinutes(d.sleepMinutes)}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{number(d.steps)}</td>
                <td className="py-2 text-right tabular-nums">{number(d.calories)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {history.sessions.length > 0 && (
        <section className="card mt-4">
          <h2 className="mb-3 text-sm font-medium text-zinc-300">Recent sessions</h2>
          <ul className="divide-y divide-zinc-800 text-sm">
            {history.sessions.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-4 py-2">
                <div className="min-w-0">
                  <p className="truncate">{s.task || (s.mode === "pc" ? "PC session" : "Desk session")}</p>
                  <p className="text-xs text-zinc-500">
                    {new Date(s.startedAt).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })} ·{" "}
                    {s.mode === "pc" ? "PC" : "Desk"} · {s.rounds ? `${s.rounds}× ${s.workMinutes}+${s.breakMinutes}` : `${s.plannedMinutes} min`}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${
                    s.result === "completed"
                      ? "bg-emerald-500/15 text-emerald-300"
                      : s.result === "gave_up"
                        ? "bg-bad-500/15 text-bad-300"
                        : "bg-zinc-700 text-zinc-200"
                  }`}
                >
                  {s.result === "completed" ? "Done" : s.result === "gave_up" ? (s.endReason === "left_app" ? "Left the app" : "Gave up") : "Running"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="card">
      <p className="text-xs tracking-wide text-zinc-500 uppercase">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-zinc-500">{sub}</p>}
    </div>
  );
}
