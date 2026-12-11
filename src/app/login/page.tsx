import type { Metadata } from "next";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Log in" };

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="card w-full max-w-sm">
        <h1 className="mb-1 text-2xl font-semibold">Lockdown</h1>
        <p className="mb-6 text-sm text-zinc-400">Log in to start a session.</p>
        <LoginForm />
      </div>
    </main>
  );
}
