import { eq } from "drizzle-orm";
import { db } from "@/db";
import { devices } from "@/db/schema";
import { caller, unauthorized } from "@/lib/auth";

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  if ((await caller(request))?.kind !== "user") return unauthorized();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Unknown device" }, { status: 404 });
  await db.delete(devices).where(eq(devices.id, id));
  return Response.json({ ok: true });
}
