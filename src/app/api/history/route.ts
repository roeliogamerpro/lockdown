import { caller, unauthorized } from "@/lib/auth";
import { getHistory } from "@/lib/history";

export async function GET(request: Request) {
  if (!(await caller(request))) return unauthorized();
  return Response.json(await getHistory());
}
