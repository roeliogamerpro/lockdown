"use client";

import { useEffect, useRef, useState } from "react";

/** A button you have to hold down, so giving up is never a misclick. */
export function HoldButton({ onDone, children, ms = 3000 }: { onDone: () => void; children: React.ReactNode; ms?: number }) {
  const [progress, setProgress] = useState(0);
  const started = useRef<number | null>(null);
  const frame = useRef<number | null>(null);

  function stop() {
    started.current = null;
    if (frame.current) cancelAnimationFrame(frame.current);
    setProgress(0);
  }

  function tick() {
    if (started.current === null) return;
    const p = Math.min(1, (performance.now() - started.current) / ms);
    setProgress(p);
    if (p >= 1) {
      stop();
      onDone();
      return;
    }
    frame.current = requestAnimationFrame(tick);
  }

  function begin() {
    started.current = performance.now();
    frame.current = requestAnimationFrame(tick);
  }

  useEffect(() => () => stop(), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <button
      type="button"
      onPointerDown={begin}
      onPointerUp={stop}
      onPointerLeave={stop}
      onContextMenu={(e) => e.preventDefault()}
      className="btn-ghost relative overflow-hidden select-none"
    >
      <span className="absolute inset-y-0 left-0 bg-accent-600/40" style={{ width: `${progress * 100}%` }} />
      <span className="relative">{children}</span>
    </button>
  );
}
