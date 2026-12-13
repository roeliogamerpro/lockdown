"use client";

import { useEffect, useState } from "react";

export type LiveSession = {
  id: string;
  mode: "pc" | "desk";
  task: string;
  allowedSites: string[];
  startedAt: string;
  endsAt: string;
  plannedMinutes: number;
  pomodoro: { workMinutes: number; breakMinutes: number; rounds: number } | null;
  pauses: { at: string; minutes: number; hold?: boolean }[];
  /** Paused: the timer stands still from here (the lock stays on). */
  pausedAt: string | null;
  phase: { kind: "work" | "break"; round: number; rounds: number; endsAt: string; bought?: boolean };
};

export type LiveBedtime = {
  phase: "off" | "warning" | "locked";
  night: string | null;
  targetAt: string | null;
  unlockAt: string | null;
  warnAt: string | null;
  /** Start of the 15-minute sleep sequence (the lock). */
  lockAt: string | null;
  /** The PC shuts down, 5 minutes before the bedtime. */
  shutdownAt: string | null;
  status: "scheduled" | "skipped" | "unlocked" | null;
};

export type LiveState = { session: LiveSession | null; bedtime: LiveBedtime; serverTime: string };

/**
 * Listens on /api/stream. `offset` is how far the server clock is ahead of this device,
 * so a countdown on a device with a wrong clock still ends at the right moment.
 */
export function useLive(token?: string, initial?: LiveState | null) {
  const [state, setState] = useState<LiveState | null>(initial ?? null);
  const [offset, setOffset] = useState(0);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const url = token ? `/api/stream?token=${encodeURIComponent(token)}` : "/api/stream";
    const source = new EventSource(url);
    source.addEventListener("state", (e) => {
      const next = JSON.parse((e as MessageEvent).data) as LiveState;
      setOffset(new Date(next.serverTime).getTime() - Date.now());
      setState(next);
      setConnected(true);
    });
    source.onerror = () => setConnected(false);
    return () => source.close();
  }, [token]);

  return { state, offset, connected };
}

/** Re-renders every `ms` milliseconds; returns the current time corrected by `offset`. */
export function useNow(offset = 0, ms = 1000) {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    setNow(Date.now() + offset);
    const id = setInterval(() => setNow(Date.now() + offset), ms);
    return () => clearInterval(id);
  }, [offset, ms]);
  return now;
}

export function authHeaders(token?: string): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}
