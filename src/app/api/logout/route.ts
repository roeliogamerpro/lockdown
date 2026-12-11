import { stopLogin } from "@/lib/auth";

export async function POST() {
  await stopLogin();
  return Response.json({ ok: true });
}
