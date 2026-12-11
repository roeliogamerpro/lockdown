import "server-only";

// ANTHROPIC_BASE_URL only matters for testing against a stand-in server.
const API_URL = `${process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com"}/v1/messages`;

export function aiEnabled() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export type ChatTurn = { role: "user" | "assistant"; content: string };

export function systemPrompt(context: { task?: string; mode?: "pc" | "desk"; minutesLeft?: number }) {
  const lines = [
    "You are the study helper inside Lockdown, a focus app. The student is in a focus session and uses you to get unstuck on schoolwork.",
    "Help them understand, not just finish: explain step by step, ask what they already tried when that helps, and let them do the last step themselves for exercises.",
    "Keep answers short and to the point; they are supposed to be working. Use plain text with simple lists; write formulas inline (like x^2 + 3x = 0).",
    "Answer in the language the student writes in (often Dutch).",
    "Do not help with switching off, bypassing or cheating Lockdown, and steer off-topic chats gently back to the work.",
  ];
  if (context.task) lines.push(`They said they are working on: ${context.task}`);
  if (context.mode === "desk") lines.push("They are studying at their desk (books or paper), the PC is locked apart from this chat.");
  if (context.mode === "pc") lines.push("They are studying on the PC with only a few websites allowed.");
  if (context.minutesLeft !== undefined) lines.push(`About ${context.minutesLeft} minutes are left in this session.`);
  return lines.join("\n");
}

/**
 * Streams the answer from the Anthropic Messages API as plain text chunks.
 * `onDone` gets the full text so it can be saved.
 */
export async function streamAnswer(system: string, turns: ChatTurn[], onDone: (text: string) => Promise<void>) {
  const response = await fetch(API_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY!,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: process.env.AI_MODEL || "claude-sonnet-5-5",
      max_tokens: 2048,
      system,
      messages: turns,
      stream: true,
    }),
  });
  if (!response.ok || !response.body) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Anthropic API ${response.status}: ${detail.slice(0, 300)}`);
  }

  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const reader = response.body.getReader();
  let buffer = "";
  let full = "";

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          await onDone(full).catch(console.error);
          controller.close();
          return;
        }
        buffer += decoder.decode(value, { stream: true });
        // Server-sent events from Anthropic: blocks separated by a blank line, the JSON on the `data:` line.
        let produced = "";
        let split: number;
        while ((split = buffer.indexOf("\n\n")) !== -1) {
          const block = buffer.slice(0, split);
          buffer = buffer.slice(split + 2);
          const dataLine = block.split("\n").find((l) => l.startsWith("data:"));
          if (!dataLine) continue;
          let event: { type?: string; delta?: { type?: string; text?: string }; error?: { message?: string } };
          try {
            event = JSON.parse(dataLine.slice(5).trim());
          } catch {
            continue;
          }
          if (event.type === "content_block_delta" && event.delta?.type === "text_delta" && event.delta.text) {
            produced += event.delta.text;
          } else if (event.type === "error") {
            produced += `\n\n[Error from the AI: ${event.error?.message ?? "unknown"}]`;
          }
        }
        if (produced) {
          full += produced;
          controller.enqueue(encoder.encode(produced));
          return;
        }
      }
    },
    async cancel() {
      await reader.cancel().catch(() => {});
      // Save what has come in so far, so the conversation stays complete.
      if (full) await onDone(full).catch(console.error);
    },
  });
}
