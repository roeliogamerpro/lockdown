import { z } from "zod";
import { caller, unauthorized, withDeviceCors } from "@/lib/auth";
import { giveUp, startSession } from "@/lib/live";
import { parseSites } from "@/lib/sites";

const StartBody = z.object({
  mode: z.enum(["pc", "desk"]),
  minutes: z.number().int().min(1).max(1440),
  task: z.string().max(200).default(""),
  allowedSites: z.union([z.string().max(2000), z.array(z.string().max(300)).max(20)]).default([]),
  /** Rounds of focus with a message break in between. With this, `minutes` is ignored. */
  pomodoro: z
    .object({
      workMinutes: z.number().int().min(1).max(1440),
      breakMinutes: z.number().int().min(1).max(1440),
      rounds: z.number().int().min(1).max(50),
    })
    .nullish(),
});

/** Start a session. From the web app, but also from the Stream Deck or the phone with a device token. */
async function handle(request: Request) {
  if (!(await caller(request))) return unauthorized();
  const body = StartBody.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Invalid input", issues: body.error.issues }, { status: 400 });

  const { sites, invalid } = parseSites(body.data.allowedSites);
  if (invalid.length) return Response.json({ error: `Not a website: ${invalid.join(", ")}` }, { status: 400 });
  if (body.data.mode === "pc" && sites.length === 0) {
    return Response.json({ error: "Add at least one site you want to study on" }, { status: 400 });
  }

  const result = await startSession({ ...body.data, task: body.data.task.trim(), allowedSites: sites, pomodoro: body.data.pomodoro ?? null });
  if ("error" in result) return Response.json({ error: result.error }, { status: 409 });
  return Response.json(result.state);
}

/** Stop early: counts as given up. The phone app sends `?reason=left_app` when you leave it during a session. */
export async function DELETE(request: Request) {
  if (!(await caller(request))) return unauthorized();
  const reason = new URL(request.url).searchParams.get("reason") === "left_app" ? "left_app" : "gave_up";
  return Response.json(await giveUp(reason));
}

export async function POST(request: Request) {
  return withDeviceCors(request, await handle(request));
}
