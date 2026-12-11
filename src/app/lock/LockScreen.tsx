"use client";

import { Chat } from "@/components/Chat";
import { HoldButton } from "@/components/HoldButton";
import { formatClock, Timer } from "@/components/Timer";
import { authHeaders, useLive, useNow } from "@/components/useLive";

export function LockScreen({ token, extraScreen }: { token: string; extraScreen: boolean }) {
  const { state, offset } = useLive(token);
  const now = useNow(offset);
  const session = state?.session ?? null;

  if (extraScreen) {
    return (
      <main className="flex h-screen items-center justify-center bg-black select-none">
        {session && <span className="font-mono text-6xl text-zinc-700 tabular-nums">{formatClock(new Date(session.endsAt).getTime() - now)}</span>}
      </main>
    );
  }

  async function giveUp() {
    await fetch(`/api/session?token=${encodeURIComponent(token)}`, { method: "DELETE", headers: authHeaders(token) });
  }

  return (
    <main className="grid h-screen grid-cols-1 gap-6 bg-black p-8 lg:grid-cols-[1fr_minmax(380px,40%)]">
      <section className="flex flex-col items-center justify-center gap-6 select-none">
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
      <section className="card flex min-h-0 flex-col">
        <h2 className="mb-3 text-sm font-medium text-zinc-300">Study helper</h2>
        <Chat token={token} sessionId={session?.id ?? null} className="flex-1" />
      </section>
    </main>
  );
}
