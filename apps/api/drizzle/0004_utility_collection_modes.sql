ALTER TABLE "utility_bills" ALTER COLUMN "collection_mode" SET DEFAULT 'both';--> statement-breakpoint
UPDATE "utility_bills" SET "collection_mode" = CASE "collection_mode" WHEN 'manual' THEN 'cash' ELSE 'both' END WHERE "collection_mode" IN ('app', 'manual');
