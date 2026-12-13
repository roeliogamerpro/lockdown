import { date, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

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
  /** Pomodoro: focus minutes per round, break minutes in between, number of rounds. Null = one block. */
  workMinutes: integer("work_minutes"),
  breakMinutes: integer("break_minutes"),
  rounds: integer("rounds"),
  /** Why a session was given up: on purpose, or the phone app was left (Forest-style). */
  endReason: text("end_reason").$type<EndReason>(),
  /** Breaks bought with gems: a pause of `minutes` from `at`; the session (and its Pomodoro plan) moves on by that much. */
  pauses: jsonb("pauses").$type<{ at: string; minutes: number; hold?: boolean }[]>().notNull().default([]),
  /** Paused (on hold): the timer stands still from here, the lock stays on. */
  pausedAt: timestamp("paused_at", { withTimezone: true }),
});

export type EndReason = "gave_up" | "left_app";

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

/** Small settings stored as JSON, one row per setting (for now: "bedtime"). */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * One row per night (the date of the evening). Written when the night's warning starts, so a later change to the
 * schedule doesn't rewrite the past, and when you skip a night or unlock early.
 */
export const bedtimeNights = pgTable("bedtime_nights", {
  night: date("night", { mode: "string" }).primaryKey(),
  targetAt: timestamp("target_at", { withTimezone: true }).notNull(),
  unlockAt: timestamp("unlock_at", { withTimezone: true }).notNull(),
  graceMinutes: integer("grace_minutes").notNull(),
  /** scheduled: normal night · skipped: turned off for this night in advance · unlocked: unlocked early */
  status: text("status").$type<NightStatus>().notNull().default("scheduled"),
  unlockedAt: timestamp("unlocked_at", { withTimezone: true }),
});

export type NightStatus = "scheduled" | "skipped" | "unlocked";
