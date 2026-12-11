/**
 * The Postgres address. DATABASE_URL if you set it yourself; otherwise the `<NAME>_URL` variable that Cloudbase
 * gives every app for each database in its project (the first one that points at Postgres).
 */
export function databaseUrl(): string | undefined {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const found = Object.entries(process.env)
    .filter(([key, value]) => key.endsWith("_URL") && /^postgres(ql)?:\/\//.test(value ?? ""))
    .sort(([a], [b]) => a.localeCompare(b))[0];
  return found?.[1];
}
