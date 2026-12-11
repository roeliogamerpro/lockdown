"use client";

import { clock } from "@/components/BedtimeCard";
import { Chat } from "@/components/Chat";
import { HoldButton } from "@/components/HoldButton";
import { formatClock, Timer } from "@/components/Timer";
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
  shutdownAt = null,
}: {
  token: string;
  screen: "main" | "extra" | "warning";
  claudeWindow?: boolean;
  /** When the agent shuts Windows down at bedtime (ms, server time). */
  shutdownAt?: number | null;
}) {
  const { state, offset } = useLive(token);
  const now = useNow(offset);
  const session = state?.session ?? null;
  const bedtime = state?.bedtime;
  const bedtimeLocked = bedtime?.phase === "locked";

  if (screen === "warning") {
    return (
      <main className="flex h-screen flex-col justify-center border border-amber-500/60 bg-zinc-950 px-5 select-none">
        <p className="text-xs tracking-widest text-amber-300 uppercase">Bedtime</p>
        <p className="mt-1 text-lg">
          PC locks in{" "}
          <span className="font-mono tabular-nums">
            {bedtime?.targetAt ? formatClock(new Date(bedtime.targetAt).getTime() - now) : "–"}
          </span>
        </p>
        <p className="text-sm text-zinc-400">Save your work and wrap it up.</p>
      </main>
    );
  }

  if (screen === "extra") {
    return (
      <main className="flex h-screen items-center justify-center bg-black select-none">
        {bedtimeLocked ? (
          <span className="text-4xl text-zinc-800">Bedtime</span>
        ) : (
          session && <span className="font-mono text-6xl text-zinc-700 tabular-nums">{formatClock(new Date(session.endsAt).getTime() - now)}</span>
        )}
      </main>
    );
  }

  if (bedtimeLocked && bedtime?.unlockAt) {
    const unlock = async () => {
      await fetch(`/api/bedtime?token=${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders(token) },
        body: JSON.stringify({ action: "unlock" }),
      });
    };
    return (
      <main className="flex h-screen flex-col items-center justify-center gap-6 bg-black p-8 text-center select-none">
        <p className="text-sm tracking-[0.3em] text-zinc-500 uppercase">Lockdown</p>
        <h1 className="text-6xl font-semibold text-zinc-100">Time to sleep</h1>
        {shutdownAt ? (
          <p className="text-xl text-zinc-400">
            {shutdownAt > now ? (
              <>
                Your PC shuts down in <span className="font-mono text-zinc-200 tabular-nums">{formatClock(shutdownAt - now)}</span>. Save your work.
              </>
            ) : (
              "Shutting down…"
            )}
          </p>
        ) : (
          <p className="text-xl text-zinc-400">Your PC unlocks at {clock(bedtime.unlockAt)}.</p>
        )}
        <p className="font-mono text-zinc-600 tabular-nums">{new Date(now).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</p>
        <div className="mt-10">
          <HoldButton onDone={unlock} ms={5000}>
            Hold 5 seconds to {shutdownAt ? "cancel and unlock" : "unlock anyway"} (tonight counts as missed)
          </HoldButton>
        </div>
      </main>
    );
  }

  async function giveUp() {
    await fetch(`/api/session?token=${encodeURIComponent(token)}`, { method: "DELETE", headers: authHeaders(token) });
  }

  return (
    <main className={`grid h-screen grid-cols-1 gap-6 bg-black p-8 ${claudeWindow ? "" : "lg:grid-cols-[1fr_minmax(380px,40%)]"}`}>
      {/* With claude.ai in its own window over the right 45 %, the timer stays in the left part. */}
      <section className={`flex flex-col items-center justify-center gap-6 select-none ${claudeWindow ? "w-[55%]" : ""}`}>
        {session ? (
          <>
            <p className="text-sm tracking-[0.3em] text-zinc-500 uppercase">Lockdown</p>
            <Timer session={session} now={now} size={340} />
            {session.task && <p className="max-w-xl text-center text-2xl text-zinc-200">{session.task}</p>}
            <p className="text-zinc-500">Your PC unlocks when the time is up.</p>
            <div className="mt-6">
              <HoldButton onDone={giveUp} ms={5000}>Hold 5 seconds to give up</HoldButton>
            </div>
          </>
        ) : (
          <p className="text-zinc-400">No session running. This screen closes by itself.</p>
        )}
      </section>
      {!claudeWindow && (
        <section className="card flex min-h-0 flex-col">
          <h2 className="mb-3 text-sm font-medium text-zinc-300">Study helper</h2>
          <Chat token={token} sessionId={session?.id ?? null} className="flex-1" />
        </section>
      )}
    </main>
  );
}
