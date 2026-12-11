import { caller, unauthorized } from "@/lib/auth";
import { broadcast, getState, onState, type LiveState } from "@/lib/live";

// NGINX on Cloudbase closes a connection after 60 s without data, so a comment line goes out every 15 s.
const HEARTBEAT_MS = 15_000;

/**
 * Server-Sent Events: sends `event: state` straight away and again on every change.
 * The PC agent, the lock screen and the web app all listen here.
 */
export async function GET(request: Request) {
  if (!(await caller(request))) return unauthorized();

  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      let last: LiveState | null = null;
      const send = (text: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          cleanup();
        }
      };
      const sendState = (state: LiveState) => {
        last = state;
        send(`event: state\ndata: ${JSON.stringify(state)}\n\n`);
      };

      const unsubscribe = onState(sendState);
      const heartbeat = setInterval(() => {
        send(`: ping\n\n`);
        // After a server restart there is no timer yet that ends a running session; this catches it.
        if (last?.session && new Date(last.session.endsAt).getTime() <= Date.now()) void broadcast().catch(console.error);
      }, HEARTBEAT_MS);

      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {}
      };
      request.signal.addEventListener("abort", cleanup);

      send(`retry: 3000\n\n`);
      sendState(await getState());
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // Otherwise NGINX holds the messages back in its buffer.
      "X-Accel-Buffering": "no",
      // banner.js on another site (the iPad control deck) listens with a device token in the address, no cookies.
      ...(new URL(request.url).searchParams.has("token") ? { "Access-Control-Allow-Origin": "*" } : {}),
    },
  });
}
