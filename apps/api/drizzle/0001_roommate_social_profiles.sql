CREATE TABLE "roommate_saved_profiles" (
	"user_id" integer NOT NULL,
	"saved_user_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roommate_saved_profiles_user_id_saved_user_id_pk" PRIMARY KEY("user_id","saved_user_id"),
	CONSTRAINT "roommate_saved_profiles_self_check" CHECK ("roommate_saved_profiles"."user_id" <> "roommate_saved_profiles"."saved_user_id")
);
--> statement-breakpoint
ALTER TABLE "roommate_profiles" DROP CONSTRAINT "roommate_profiles_smoking_check";--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD COLUMN "availability_status" text DEFAULT 'looking_for_roommate' NOT NULL;--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD COLUMN "show_age" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD COLUMN "show_gender" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD COLUMN "drinking" text;--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD COLUMN "visitors" text;--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD COLUMN "pets" text;--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD COLUMN "cooking" text;--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD COLUMN "interests" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD COLUMN "preferred_sleep_schedule" text;--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD COLUMN "preferred_cleanliness" text;--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD COLUMN "preferred_environment" text;--> statement-breakpoint
ALTER TABLE "roommate_saved_profiles" ADD CONSTRAINT "roommate_saved_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roommate_saved_profiles" ADD CONSTRAINT "roommate_saved_profiles_saved_user_id_users_id_fk" FOREIGN KEY ("saved_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_roommate_saved_profiles_saved" ON "roommate_saved_profiles" USING btree ("saved_user_id");--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD CONSTRAINT "roommate_profiles_availability_check" CHECK ("roommate_profiles"."availability_status" IN ('looking_for_room', 'looking_for_roommate', 'currently_boarding', 'open_to_relocation', 'not_looking'));--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD CONSTRAINT "roommate_profiles_drinking_check" CHECK ("roommate_profiles"."drinking" IN ('never', 'occasionally', 'frequently', 'prefer_not_to_say'));--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD CONSTRAINT "roommate_profiles_visitors_check" CHECK ("roommate_profiles"."visitors" IN ('rarely', 'sometimes', 'frequently'));--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD CONSTRAINT "roommate_profiles_pets_check" CHECK ("roommate_profiles"."pets" IN ('likes_pets', 'dislikes_pets', 'has_pets', 'no_preference'));--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD CONSTRAINT "roommate_profiles_cooking_check" CHECK ("roommate_profiles"."cooking" IN ('frequently', 'sometimes', 'rarely'));--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD CONSTRAINT "roommate_profiles_pref_sleep_check" CHECK ("roommate_profiles"."preferred_sleep_schedule" IN ('early', 'night', 'flexible'));--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD CONSTRAINT "roommate_profiles_pref_cleanliness_check" CHECK ("roommate_profiles"."preferred_cleanliness" IN ('very', 'moderate', 'flexible'));--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD CONSTRAINT "roommate_profiles_pref_environment_check" CHECK ("roommate_profiles"."preferred_environment" IN ('quiet', 'moderate', 'flexible'));--> statement-breakpoint
ALTER TABLE "roommate_profiles" ADD CONSTRAINT "roommate_profiles_smoking_check" CHECK ("roommate_profiles"."smoking" IN ('smoker', 'non_smoker', 'prefer_not_to_say'));