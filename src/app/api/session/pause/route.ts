import { z } from "zod";
import { caller, unauthorized, withDeviceCors } from "@/lib/auth";
import { setPaused } from "@/lib/live";

const Body = z.object({ paused: z.boolean() });

/** Pause or resume the running session: from the website, the lock screen, the phone or the control deck. */
async function handle(request: Request) {
  if (!(await caller(request))) return unauthorized();
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Invalid input" }, { status: 400 });
  const result = await setPaused(body.data.paused);
  if ("error" in result) return Response.json({ error: result.error }, { status: 409 });
  return Response.json(result.state);
}

export async function POST(request: Request) {
  return withDeviceCors(request, await handle(request));
}
