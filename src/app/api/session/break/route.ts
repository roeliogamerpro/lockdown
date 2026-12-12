import { caller, unauthorized } from "@/lib/auth";
import { buyBreak } from "@/lib/live";

/** Buy a 5-minute break with gems, from the website, the lock screen or the phone. */
export async function POST(request: Request) {
  if (!(await caller(request))) return unauthorized();
  const result = await buyBreak();
  if ("error" in result) return Response.json({ error: result.error }, { status: 409 });
  return Response.json(result.state);
}
