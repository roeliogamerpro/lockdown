"use client";

import { clock } from "@/components/BedtimeCard";
import { Chat } from "@/components/Chat";
import { BuyBreak } from "@/components/BuyBreak";
import { HoldButton } from "@/components/HoldButton";
import { PauseButton } from "@/components/PauseButton";
import { formatClock, Timer } from "@/components/Timer";
import { CityScene, useCity } from "@/components/city/CityScene";
import type { Frame } from "@/components/city/engine";
import { authHeaders, useLive, useNow } from "@/components/useLive";

/**
 * What the PC agent shows. `screen`:
 * - main:    the full lock screen (session timer + study helper, or the bedtime screen)
 * - extra:   plain black for the other monitors
 * - warning: the small corner window in the minutes before the bedtime lock
 */
export function LockScreen({
  token,
  screen,
  claudeWindow = false,
  claudeScreen = false,
  shutdownAt: shutdownAtArg = null,
}: {
  token: string;
  screen: "main" | "extra" | "warning";
  claudeWindow?: boolean;
  /** claude.ai fills the second monitor: this screen is all timer and city. */
  claudeScreen?: boolean;
  /** When the agent shuts Windows down at bedtime (ms, server time). */
  shutdownAt?: number | null;
}) {
  const shutdownAtProp = shutdownAtArg;
  const { state, offset } = useLive(token);
  const now = useNow(offset);
  const session = state?.session ?? null;
  const bedtime = state?.bedtime;
  const bedtimeLocked = bedtime?.phase === "locked";
  // Your city, watched but not touched. The warning window is too small for it.
  const [city] = useCity(token, 5 * 60_000, screen !== "warning");
  const world = (frame: Frame) => <CityScene state={city?.state ?? null} frame={frame} className="pointer-events-none absolute inset-0" />;

  if (screen === "warning") {
    return (
      <main className="flex h-screen flex-col justify-center border border-amber-400/60 bg-zinc-950 px-5 select-none">
        <p className="text-xs tracking-widest text-amber-300 uppercase">Bedtime</p>
        <p className="mt-1 text-lg">
          Sleep mode in{" "}
          <span className="font-mono tabular-nums">
            {bedtime?.lockAt ? formatClock(new Date(bedtime.lockAt).getTime() - now) : "–"}
          </span>
        </p>
        <p className="text-sm text-zinc-400">Save your work and wrap it up.</p>
      </main>
    );
  }

  if (screen === "extra") {
    return (
      <main className="relative h-screen overflow-hidden bg-black select-none">
        {world({ x0: 0.05, x1: 0.95, y0: 0.04, y1: 0.84 })}
        <div className="glass absolute bottom-6 left-1/2 -translate-x-1/2 rounded-2xl px-6 py-3 text-center">
          {bedtimeLocked ? (
            <span className="text-2xl text-zinc-200">Time to sleep</span>
          ) : (
            session && (
              <span className="text-glow font-mono text-4xl text-accent-100 tabular-nums">{formatClock(new Date(session.endsAt).getTime() - now)}</span>
            )
          )}
        </div>
      </main>
    );
  }

  if (bedtimeLocked && bedtime?.unlockAt) {
    // The server says when the PC shuts down (5 minutes before the bedtime); the agent's own value is a fallback.
    const beforeLightsOut = bedtime.targetAt ? now < new Date(bedtime.targetAt).getTime() : false;
    const shutdownAt = beforeLightsOut ? (bedtime.shutdownAt ? new Date(bedtime.shutdownAt).getTime() : shutdownAtProp) : null;
    const unlock = async () => {
      await fetch(`/api/bedtime?token=${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders(token) },
        body: JSON.stringify({ action: "unlock" }),
      });
    };
    return (
      <main className="relative h-screen overflow-hidden bg-black select-none">
        {world({ x0: 0.15, x1: 0.85, y0: 0.4, y1: 0.98 })}
        <div className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-zinc-950/90 to-transparent" />
        <div className="relative flex flex-col items-center gap-5 px-8 pt-[8vh] text-center">
          <p className="text-sm tracking-[0.3em] text-zinc-400 uppercase">Lockdown</p>
          <h1 className="text-glow text-6xl font-semibold text-accent-50">Time to sleep</h1>
          {shutdownAt ? (
            <p className="text-xl text-zinc-300">
              {shutdownAt > now ? (
                <>
                  Sleep mode. Your PC shuts down in <span className="font-mono text-accent-100 tabular-nums">{formatClock(shutdownAt - now)}</span>, the
                  lights go out at {clock(bedtime.targetAt ?? bedtime.unlockAt)}.
                </>
              ) : (
                "Shutting down…"
              )}
            </p>
          ) : (
            <p className="text-xl text-zinc-300">Your PC unlocks at {clock(bedtime.unlockAt)}.</p>
          )}
          <p className="font-mono text-zinc-400 tabular-nums">{new Date(now).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</p>
          <div className="mt-4">
            <HoldButton onDone={unlock} ms={5000}>
              Hold 5 seconds to {shutdownAt ? "cancel and unlock" : "unlock anyway"} (tonight counts as missed)
            </HoldButton>
          </div>
        </div>
      </main>
    );
  }

  async function giveUp() {
    await fetch(`/api/session?token=${encodeURIComponent(token)}`, { method: "DELETE", headers: authHeaders(token) });
  }

  // With claude.ai in its own window this page is only the left part of the screen, so all of it is visible
  // (minus the strip the Claude window overlaps). Without it, the chat takes the right 40 %.
  const visible = claudeScreen ? 1 : claudeWindow ? 0.97 : 0.6;
  return (
    <main className="relative h-screen overflow-hidden bg-black">
      {world({ x0: 0.03, x1: visible - 0.03, y0: 0.04, y1: 0.7 })}
      {/* The timer as a bar along the bottom of the visible part, so the city gets the rest. */}
      <section
        className="absolute bottom-8 left-0 flex justify-center px-8 select-none"
        style={{ width: claudeScreen ? "100%" : claudeWindow ? "calc(100% - 24px)" : `${visible * 100}%` }}
      >
        {session ? (
          <div className="glass flex max-w-full items-center gap-8 rounded-3xl px-8 py-6">
            <Timer session={session} now={now} size={190} />
            <div className="flex min-w-0 flex-col items-start gap-3">
              <p className="text-xs tracking-[0.3em] text-zinc-400 uppercase">Lockdown</p>
              {session.task && <p className="max-w-md text-2xl leading-snug text-zinc-50">{session.task}</p>}
              <p className="text-sm text-zinc-400">Your PC unlocks when the time is up.</p>
              <HoldButton onDone={giveUp} ms={5000}>Hold 5 seconds to give up</HoldButton>
              <div className="flex w-full gap-2">
                <PauseButton session={session} token={token} className="flex-1" />
              </div>
              {!session.pausedAt && <BuyBreak token={token} className="w-full" />}
            </div>
          </div>
        ) : (
          <p className="glass rounded-2xl px-6 py-4 text-zinc-300">No session running. This screen closes by itself.</p>
        )}
      </section>
      {!claudeWindow && !claudeScreen && (
        <section className="card absolute top-8 right-8 bottom-8 flex w-[calc(40%-2rem)] min-w-0 flex-col bg-zinc-950/85">
          <h2 className="mb-3 text-sm font-medium text-zinc-300">Study helper</h2>
          <Chat token={token} sessionId={session?.id ?? null} className="min-h-0 flex-1" />
        </section>
      )}
    </main>
  );
}
