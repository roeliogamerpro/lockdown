import { z } from "zod";
import { passwordMatches, startLogin } from "@/lib/auth";

// Max 5 attempts per minute per IP. In memory: Lockdown runs as one instance.
const attempts = new Map<string, number[]>();

export async function POST(request: Request) {
  const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "?";
  const now = Date.now();
  const recent = (attempts.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= 5) return Response.json({ error: "Too many attempts, wait a minute" }, { status: 429 });
  attempts.set(ip, [...recent, now]);

  const body = z.object({ password: z.string().min(1).max(200) }).safeParse(await request.json().catch(() => null));
  if (!body.success || !passwordMatches(body.data.password)) {
    return Response.json({ error: "Wrong password" }, { status: 401 });
  }
  attempts.delete(ip);
  await startLogin();
  return Response.json({ ok: true });
}
