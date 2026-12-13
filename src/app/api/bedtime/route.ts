import { z } from "zod";
import { caller, unauthorized, withDeviceCors } from "@/lib/auth";
import { BedtimeSettingsSchema, getBedtimeSettings, goToBedNow, nightSummaries, saveBedtimeSettings, setSkipped, unlockEarly } from "@/lib/bedtime";
import { broadcast } from "@/lib/live";

/** Schedule plus how the last two weeks went. */
export async function GET(request: Request) {
  if (!(await caller(request))) return unauthorized();
  const [settings, nights] = await Promise.all([getBedtimeSettings(), nightSummaries(14)]);
  return Response.json({ settings, nights });
}

/** Change the schedule. Only from the website. */
export async function PUT(request: Request) {
  if ((await caller(request))?.kind !== "user") return unauthorized();
  const body = BedtimeSettingsSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Invalid schedule", issues: body.error.issues }, { status: 400 });
  await saveBedtimeSettings(body.data);
  return Response.json(await broadcast());
}

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("unlock") }),
  z.object({ action: z.literal("now") }),
  z.object({ action: z.enum(["skip", "unskip"]), night: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
]);

/**
 * unlock: end tonight's lock early (the night counts as missed). skip / unskip: one night off, in advance.
 * now: start the 15-minute sleep sequence right away (from the website, the phone or the deck).
 */
async function handle(request: Request) {
  if (!(await caller(request))) return unauthorized();
  const body = Action.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Invalid input" }, { status: 400 });
  const a = body.data;
  const result = a.action === "now" ? await goToBedNow() : a.action === "unlock" ? await unlockEarly() : await setSkipped(a.night, a.action === "skip");
  if ("error" in result) return Response.json({ error: result.error }, { status: 409 });
  return Response.json(await broadcast());
}

export async function POST(request: Request) {
  return withDeviceCors(request, await handle(request));
}
