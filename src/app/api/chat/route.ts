import { desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { chatMessages } from "@/db/schema";
import { aiEnabled, streamAnswer, systemPrompt } from "@/lib/ai";
import { caller, unauthorized } from "@/lib/auth";
import { getState } from "@/lib/live";

/** Each session has its own conversation; outside a session there is one loose conversation. */
function scope(sessionId: string | null) {
  return sessionId ? eq(chatMessages.focusSessionId, sessionId) : isNull(chatMessages.focusSessionId);
}

async function recent(sessionId: string | null, limit: number) {
  const rows = await db
    .select({ role: chatMessages.role, content: chatMessages.content, createdAt: chatMessages.createdAt })
    .from(chatMessages)
    .where(scope(sessionId))
    .orderBy(desc(chatMessages.createdAt))
    .limit(limit);
  return rows.reverse();
}

export async function GET(request: Request) {
  if (!(await caller(request))) return unauthorized();
  const { session } = await getState();
  return Response.json({ enabled: aiEnabled(), messages: await recent(session?.id ?? null, 100) });
}

export async function POST(request: Request) {
  if (!(await caller(request))) return unauthorized();
  if (!aiEnabled()) return Response.json({ error: "ANTHROPIC_API_KEY is not set on the server" }, { status: 503 });
  const body = z.object({ message: z.string().trim().min(1).max(8000) }).safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Empty message" }, { status: 400 });

  const { session } = await getState();
  const sessionId = session?.id ?? null;
  await db.insert(chatMessages).values({ focusSessionId: sessionId, role: "user", content: body.data.message });

  // The last 30 messages are enough context and keep the cost down.
  const history = await recent(sessionId, 30);
  const turns = history.map(({ role, content }) => ({ role, content }));
  // The API wants the conversation to start with the user.
  while (turns.length && turns[0].role !== "user") turns.shift();

  const minutesLeft = session ? Math.max(0, Math.round((new Date(session.endsAt).getTime() - Date.now()) / 60_000)) : undefined;
  const system = systemPrompt({ task: session?.task || undefined, mode: session?.mode, minutesLeft });

  try {
    const stream = await streamAnswer(system, turns, async (text) => {
      await db.insert(chatMessages).values({ focusSessionId: sessionId, role: "assistant", content: text });
    });
    return new Response(stream, {
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" },
    });
  } catch (error) {
    console.error(error);
    return Response.json({ error: "The AI could not be reached" }, { status: 502 });
  }
}

/** Clears the loose conversation outside a session ("new chat"). Session conversations stay. */
export async function DELETE(request: Request) {
  if (!(await caller(request))) return unauthorized();
  const { session } = await getState();
  if (session) return Response.json({ error: "A session's conversation can't be cleared while it runs" }, { status: 409 });
  await db.delete(chatMessages).where(isNull(chatMessages.focusSessionId));
  return Response.json({ ok: true });
}
