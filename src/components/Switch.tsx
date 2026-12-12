/** An on/off switch in the neon style; a real checkbox underneath, so labels and keyboards work. */
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <span className="relative inline-flex shrink-0 items-center">
      <input type="checkbox" aria-label={label} className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="h-6 w-11 rounded-full border border-zinc-700 bg-zinc-800 transition peer-checked:border-accent-400 peer-checked:bg-accent-400/30 peer-checked:shadow-[0_0_14px_-2px_var(--color-accent-400)] peer-focus-visible:ring-2 peer-focus-visible:ring-accent-400/50" />
      <span className="pointer-events-none absolute top-1 left-1 h-4 w-4 rounded-full bg-zinc-400 transition peer-checked:translate-x-5 peer-checked:bg-accent-300" />
    </span>
  );
}
