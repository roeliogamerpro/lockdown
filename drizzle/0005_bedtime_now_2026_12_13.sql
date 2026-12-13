-- One-off (asked for on 13 Dec 2026 at 23:22): bedtime for the night of 13 Dec is right now, so everything goes off
-- straight away (PC, socket, lamp), and the night counts again as a normal night (not "unlocked").
INSERT INTO "bedtime_nights" ("night", "target_at", "unlock_at", "grace_minutes", "status", "unlocked_at")
VALUES ('2026-12-13', now(), '2026-12-14T06:00:00Z', 30, 'scheduled', NULL)
ON CONFLICT ("night") DO UPDATE SET "target_at" = now(), "status" = 'scheduled', "unlocked_at" = NULL
  WHERE "bedtime_nights"."target_at" > now() - interval '12 hours';
