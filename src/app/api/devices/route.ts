import { desc } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { devices } from "@/db/schema";
import { caller, hashToken, newToken, unauthorized } from "@/lib/auth";

export async function GET(request: Request) {
  if ((await caller(request))?.kind !== "user") return unauthorized();
  const rows = await db
    .select({ id: devices.id, name: devices.name, kind: devices.kind, lastSeenAt: devices.lastSeenAt, createdAt: devices.createdAt })
    .from(devices)
    .orderBy(desc(devices.createdAt));
  return Response.json(rows);
}

/** Creates a device. The token is shown once; only its hash is stored. */
export async function POST(request: Request) {
  if ((await caller(request))?.kind !== "user") return unauthorized();
  const body = z
    .object({ name: z.string().trim().min(1).max(60), kind: z.enum(["pc", "phone", "streamdeck", "other"]) })
    .safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Give the device a name" }, { status: 400 });
  const token = newToken();
  const [row] = await db
    .insert(devices)
    .values({ ...body.data, tokenHash: hashToken(token) })
    .returning({ id: devices.id, name: devices.name, kind: devices.kind });
  return Response.json({ ...row, token });
}
