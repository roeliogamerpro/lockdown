import "server-only";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import { databaseUrl } from "./url";

// Not checked at import: on Cloudbase the database address only exists while the app runs, not during the build.
const connectionString = databaseUrl();
if (!connectionString && process.env.NEXT_PHASE !== "phase-production-build") {
  console.error("No database: set DATABASE_URL, or add a Postgres database to the app's Cloudbase project.");
}

// In development Next.js reloads modules; reuse the pool so connections don't leak.
const globalForPool = globalThis as unknown as { pool?: Pool };
const pool = globalForPool.pool ?? new Pool({ connectionString, max: 5 });
if (process.env.NODE_ENV !== "production") globalForPool.pool = pool;

export const db = drizzle(pool, { schema });
