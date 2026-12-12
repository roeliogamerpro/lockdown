import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { db } from "@/db";
import { devices } from "@/db/schema";
import { hashToken } from "@/lib/auth";
import { LockScreen } from "./LockScreen";

export const metadata: Metadata = { title: "Locked" };

/**
 * The page the PC agent shows full screen in desk mode: timer plus study helper.
 * Opened with the PC's device token in the address, because the agent's window has no login cookie.
 * `?screen=extra` is the plain version for the other monitors, `?screen=warning` the small bedtime warning.
 */
export default async function LockPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; screen?: string; claude?: string; shutdown?: string }>;
}) {
  const { token, screen, claude, shutdown } = await searchParams;
  const [device] = token ? await db.select({ id: devices.id }).from(devices).where(eq(devices.tokenHash, hashToken(token))) : [];
  if (!device || !token) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6 text-center text-zinc-400">
        This device token is unknown. Create a device under Devices and put its token in the agent&apos;s config.
      </main>
    );
  }
  // `claude=window`: claude.ai in its own window next to this one; `claude=screen`: on the other monitor. No chat here.
  return (
    <LockScreen
      token={token}
      screen={screen === "extra" || screen === "warning" ? screen : "main"}
      claudeWindow={claude === "window"}
      claudeScreen={claude === "screen"}
      shutdownAt={Number(shutdown) || null}
    />
  );
}
