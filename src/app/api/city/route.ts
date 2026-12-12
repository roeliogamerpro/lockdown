import { z } from "zod";
import { caller, unauthorized } from "@/lib/auth";
import { cityAction, getCity } from "@/lib/city";

/** The city and the wallet. Devices may look (the lock screen shows the city); only you can build. */
export async function GET(request: Request) {
  if (!(await caller(request))) return unauthorized();
  return Response.json(await getCity());
}

const Kind = z.enum(["road", "house", "shop", "office", "park"]);
const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("build"), x: z.number().int(), y: z.number().int(), kind: Kind }),
  z.object({ action: z.literal("upgrade"), x: z.number().int(), y: z.number().int() }),
  z.object({ action: z.literal("demolish"), x: z.number().int(), y: z.number().int() }),
  z.object({ action: z.literal("era") }),
]);

export async function POST(request: Request) {
  if ((await caller(request))?.kind !== "user") return unauthorized();
  const body = Action.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Invalid action" }, { status: 400 });
  const result = await cityAction(body.data);
  if ("error" in result) return Response.json({ error: result.error }, { status: 409 });
  return Response.json(result.city);
}
