import { desc, gte } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { healthDays } from "@/db/schema";
import { caller, unauthorized } from "@/lib/auth";

const Day = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  steps: z.number().int().min(0).max(200_000).nullish(),
  calories: z.number().int().min(0).max(20_000).nullish(),
  sleepMinutes: z.number().int().min(0).max(24 * 60).nullish(),
  sleepStart: z.iso.datetime({ offset: true }).nullish(),
  sleepEnd: z.iso.datetime({ offset: true }).nullish(),
});

/**
 * The phone sends its Health Connect data here: steps, calories and the night's sleep per day.
 * Fields you leave out stay as they are, so steps and sleep can arrive separately.
 */
export async function POST(request: Request) {
  if (!(await caller(request))) return unauthorized();
  const body = z.object({ days: z.array(Day).min(1).max(62) }).safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Invalid input", issues: body.error.issues }, { status: 400 });

  for (const d of body.data.days) {
    const values = {
      ...(d.steps !== undefined && { steps: d.steps }),
      ...(d.calories !== undefined && { calories: d.calories }),
      ...(d.sleepMinutes !== undefined && { sleepMinutes: d.sleepMinutes }),
      ...(d.sleepStart !== undefined && { sleepStart: d.sleepStart ? new Date(d.sleepStart) : null }),
      ...(d.sleepEnd !== undefined && { sleepEnd: d.sleepEnd ? new Date(d.sleepEnd) : null }),
      updatedAt: new Date(),
    };
    await db.insert(healthDays).values({ day: d.day, ...values }).onConflictDoUpdate({ target: healthDays.day, set: values });
  }
  return Response.json({ ok: true, saved: body.data.days.length });
}

export async function GET(request: Request) {
  if (!(await caller(request))) return unauthorized();
  const days = Math.min(90, Math.max(1, Number(new URL(request.url).searchParams.get("days")) || 14));
  const from = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const rows = await db.select().from(healthDays).where(gte(healthDays.day, from)).orderBy(desc(healthDays.day));
  return Response.json(rows);
}
