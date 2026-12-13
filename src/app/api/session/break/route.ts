import { caller, unauthorized, withDeviceCors } from "@/lib/auth";
import { buyBreak } from "@/lib/live";

/** Buy a 5-minute break with gems, from the website, the lock screen or the phone. */
async function handle(request: Request) {
  if (!(await caller(request))) return unauthorized();
  const result = await buyBreak();
  if ("error" in result) return Response.json({ error: result.error }, { status: 409 });
  return Response.json(result.state);
}

export async function POST(request: Request) {
  return withDeviceCors(request, await handle(request));
}
