CREATE TABLE "bedtime_nights" (
	"night" date PRIMARY KEY NOT NULL,
	"target_at" timestamp with time zone NOT NULL,
	"unlock_at" timestamp with time zone NOT NULL,
	"grace_minutes" integer NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"unlocked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
