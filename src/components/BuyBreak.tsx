"use client";

import { useEffect, useState } from "react";
import { BREAK_GEMS, BREAK_MINUTES } from "@/lib/cityCatalog";
import { authHeaders } from "./useLive";

/** Spend gems on a 5-minute break during focus. Works on the website, the lock screen (device token) and the deck. */
export function BuyBreak({ token, className = "" }: { token?: string; className?: string }) {
  const [gems, setGems] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const q = token ? `?token=${encodeURIComponent(token)}` : "";

  async function loadGems() {
    const res = await fetch(`/api/city${q}`, { headers: authHeaders(token) });
    if (res.ok) setGems((await res.json()).wallet.gems);
  }
  useEffect(() => {
    void loadGems();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function buy() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/session/break${q}`, { method: "POST", headers: authHeaders(token) });
    setBusy(false);
    if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? "Something went wrong");
    void loadGems();
  }

  const short = gems !== null && gems < BREAK_GEMS;
  return (
    <div className={`flex flex-col items-center gap-1.5 ${className}`}>
      <button className="btn-ghost w-full" disabled={busy || short} onClick={buy}>
        {BREAK_MINUTES}-minute break · {BREAK_GEMS} gems
      </button>
      <p className="text-xs text-zinc-500">
        {error ?? (gems === null ? "" : short ? `You have ${gems} gems: go to bed on time and reach your goals to earn more` : `You have ${gems} gems`)}
      </p>
    </div>
  );
}
