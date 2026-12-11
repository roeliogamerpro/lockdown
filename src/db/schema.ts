import { date, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/** Browser sessions of the one user (cookie login). Only a hash of the token is stored. */
export const loginSessions = pgTable("login_sessions", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** PC agent, Android app, Stream Deck: each gets its own token. Only a hash is stored. */
export const devices = pgTable("devices", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  kind: text("kind").$type<DeviceKind>().notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type DeviceKind = "pc" | "phone" | "streamdeck" | "other";

export const focusSessions = pgTable("focus_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  mode: text("mode").$type<Mode>().notNull(),
  /** Only for PC mode: the sites you can still open (hostnames, e.g. "wiskundeacademie.nl"). */
  allowedSites: text("allowed_sites").array().notNull().default([]),
  task: text("task").notNull().default(""),
  plannedMinutes: integer("planned_minutes").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  /** Set when the session is over, whether it was finished or given up. */
  endedAt: timestamp("ended_at", { withTimezone: true }),
  result: text("result").$type<Result>().notNull().default("running"),
});

export type Mode = "pc" | "desk";
export type Result = "running" | "completed" | "gave_up";

/** One row per day, filled by the phone (Health Connect). */
export const healthDays = pgTable("health_days", {
  day: date("day", { mode: "string" }).primaryKey(),
  steps: integer("steps"),
  calories: integer("calories"),
  sleepMinutes: integer("sleep_minutes"),
  sleepStart: timestamp("sleep_start", { withTimezone: true }),
  sleepEnd: timestamp("sleep_end", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const chatMessages = pgTable("chat_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  focusSessionId: uuid("focus_session_id").references(() => focusSessions.id, { onDelete: "set null" }),
  role: text("role").$type<"user" | "assistant">().notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
