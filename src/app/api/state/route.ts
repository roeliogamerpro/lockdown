import { caller, unauthorized } from "@/lib/auth";
import { getState } from "@/lib/live";

export async function GET(request: Request) {
  if (!(await caller(request))) return unauthorized();
  return Response.json(await getState());
}
