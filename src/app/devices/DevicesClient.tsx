"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Device = { id: string; name: string; kind: string; lastSeenAt: string | null };
const KINDS = [
  { value: "pc", label: "PC (Windows agent)" },
  { value: "phone", label: "Phone (Android app)" },
  { value: "streamdeck", label: "Stream Deck" },
  { value: "other", label: "Home service (spectre) / other" },
];

export function DevicesClient() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [name, setName] = useState("");
  const [kind, setKind] = useState("pc");
  const [created, setCreated] = useState<{ name: string; token: string } | null>(null);
  const [error, setError] = useState("");

  async function load() {
    const res = await fetch("/api/devices");
    if (res.ok) setDevices(await res.json());
  }

  useEffect(() => {
    void load();
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const res = await fetch("/api/devices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, kind }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return setError(data?.error ?? "Could not create");
    setCreated({ name: data.name, token: data.token });
    setName("");
    void load();
  }

  async function remove(id: string) {
    if (!confirm("Remove this device? Its token stops working right away.")) return;
    await fetch(`/api/devices/${id}`, { method: "DELETE" });
    void load();
  }

  const origin = typeof window === "undefined" ? "" : window.location.origin;

  return (
    <main className="mx-auto max-w-3xl p-4 sm:p-6">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Devices</h1>
        <Link href="/" className="btn-ghost">Back</Link>
      </header>

      <form onSubmit={create} className="card mb-4 grid gap-3 sm:grid-cols-[1fr_200px_auto] sm:items-end">
        <div>
          <label className="label" htmlFor="name">Name</label>
          <input id="name" className="input" placeholder="Gaming PC" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div>
          <label className="label" htmlFor="kind">Type</label>
          <select id="kind" className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
            {KINDS.map((k) => (
              <option key={k.value} value={k.value}>{k.label}</option>
            ))}
          </select>
        </div>
        <button className="btn-primary">Add</button>
        {error && <p className="text-sm text-accent-400 sm:col-span-3">{error}</p>}
      </form>

      {created && (
        <div className="card mb-4 border-accent-500/50">
          <p className="mb-2 text-sm">
            Token for <strong>{created.name}</strong>. Copy it now: it is only shown once.
          </p>
          <code className="block rounded-lg bg-black p-3 text-xs break-all">{created.token}</code>
          <p className="mt-4 mb-2 text-sm text-zinc-400">For the Windows agent, put this in <code>config.json</code>:</p>
          <pre className="overflow-x-auto rounded-lg bg-black p-3 text-xs">
            {JSON.stringify({ server: origin, token: created.token }, null, 2)}
          </pre>
          <button className="btn-ghost mt-3" onClick={() => setCreated(null)}>Done</button>
        </div>
      )}

      <ul className="card divide-y divide-zinc-800">
        {devices.length === 0 && <li className="py-2 text-sm text-zinc-400">No devices yet.</li>}
        {devices.map((d) => (
          <li key={d.id} className="flex items-center justify-between gap-4 py-3">
            <div>
              <p className="font-medium">{d.name}</p>
              <p className="text-xs text-zinc-500">
                {KINDS.find((k) => k.value === d.kind)?.label ?? d.kind} ·{" "}
                {d.lastSeenAt ? `last seen ${new Date(d.lastSeenAt).toLocaleString("en-GB")}` : "never connected"}
              </p>
            </div>
            <button className="btn-ghost" onClick={() => remove(d.id)}>Remove</button>
          </li>
        ))}
      </ul>
    </main>
  );
}
