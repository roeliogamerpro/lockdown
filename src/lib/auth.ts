import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { devices, loginSessions, type DeviceKind } from "@/db/schema";

const COOKIE = "lockdown_session";
const VALID_MS = 30 * 24 * 60 * 60 * 1000;

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function newToken() {
  return randomBytes(32).toString("base64url");
}

/** Compares the password with LOCKDOWN_PASSWORD without leaking timing. */
export function passwordMatches(password: string): boolean {
  const expected = process.env.LOCKDOWN_PASSWORD;
  if (!expected) throw new Error("LOCKDOWN_PASSWORD is missing");
  const a = createHash("sha256").update(password).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export async function startLogin() {
  const token = newToken();
  const expiresAt = new Date(Date.now() + VALID_MS);
  await db.insert(loginSessions).values({ id: hashToken(token), expiresAt });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function stopLogin() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.delete(loginSessions).where(eq(loginSessions.id, hashToken(token)));
  jar.delete(COOKIE);
}

async function loggedIn(): Promise<boolean> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return false;
  const [row] = await db
    .select({ id: loginSessions.id })
    .from(loginSessions)
    .where(and(eq(loginSessions.id, hashToken(token)), gt(loginSessions.expiresAt, new Date())));
  return Boolean(row);
}

/** For pages: sends you to /login when you aren't logged in. */
export async function requireLogin() {
  if (!(await loggedIn())) redirect("/login");
}

export type Caller = { kind: "user" } | { kind: "device"; id: string; name: string; deviceKind: DeviceKind };

/**
 * For the API: either the browser cookie, or a device token as `Authorization: Bearer <token>`
 * or `?token=<token>` (EventSource and the lock screen can't set headers).
 */
export async function caller(request: Request): Promise<Caller | null> {
  const header = request.headers.get("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : new URL(request.url).searchParams.get("token");
  if (token) {
    const [device] = await db.select().from(devices).where(eq(devices.tokenHash, hashToken(token)));
    if (!device) return null;
    // Not more often than once a minute, so a stream doesn't write constantly.
    if (!device.lastSeenAt || Date.now() - device.lastSeenAt.getTime() > 60_000) {
      await db.update(devices).set({ lastSeenAt: new Date() }).where(eq(devices.id, device.id));
    }
    return { kind: "device", id: device.id, name: device.name, deviceKind: device.kind };
  }
  return (await loggedIn()) ? { kind: "user" } : null;
}

export function unauthorized() {
  return Response.json({ error: "Not logged in" }, { status: 401 });
}

/**
 * Responses to requests made with `?token=` (a device such as the control deck on the iPad) may be read by any page:
 * the token is the permission, cookies play no part.
 */
export function withDeviceCors(request: Request, response: Response) {
  if (new URL(request.url).searchParams.has("token")) response.headers.set("Access-Control-Allow-Origin", "*");
  return response;
}
