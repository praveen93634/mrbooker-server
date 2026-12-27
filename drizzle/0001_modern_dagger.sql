ALTER TABLE "appointments" DROP CONSTRAINT IF EXISTS "appointments_status_check";--> statement-breakpoint
ALTER TABLE "notifications" DROP CONSTRAINT IF EXISTS "notifications_channel_check";--> statement-breakpoint
DROP INDEX IF EXISTS "appointments_employee_slot_active_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "appointments_employee_last_location_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "appointments_customer_phone_active_idx";--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "tracking_token" text DEFAULT gen_random_uuid()::text;--> statement-breakpoint
UPDATE "appointments" SET "tracking_token" = gen_random_uuid()::text WHERE "tracking_token" IS NULL;--> statement-breakpoint
ALTER TABLE "appointments" ALTER COLUMN "tracking_token" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "arrived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "external_message_id" text;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "error_message" text;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "appointments_employee_slot_active_idx" ON "appointments" USING btree ("employee_id","slot_start","slot_end") WHERE "appointments"."status" IN ('pending', 'confirmed', 'arrived', 'in_progress');--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "appointments_employee_last_location_idx" ON "appointments" USING btree ("employee_id","slot_end" DESC) WHERE "appointments"."status" IN ('pending', 'confirmed', 'arrived', 'in_progress', 'completed');--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "appointments_customer_phone_active_idx" ON "appointments" USING btree ("customer_phone","slot_start") WHERE "appointments"."status" IN ('pending', 'confirmed', 'arrived', 'in_progress');--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'appointments_tracking_token_unique'
      AND conrelid = 'public.appointments'::regclass
  ) THEN
    ALTER TABLE "appointments" ADD CONSTRAINT "appointments_tracking_token_unique" UNIQUE("tracking_token");
  END IF;
END $$;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'appointments_status_check'
      AND conrelid = 'public.appointments'::regclass
  ) THEN
    ALTER TABLE "appointments" ADD CONSTRAINT "appointments_status_check" CHECK ("appointments"."status" IN ('pending', 'confirmed', 'arrived', 'in_progress', 'completed', 'cancelled'));
  END IF;
END $$;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'notifications_channel_check'
      AND conrelid = 'public.notifications'::regclass
  ) THEN
    ALTER TABLE "notifications" ADD CONSTRAINT "notifications_channel_check" CHECK ("notifications"."channel" IN ('sms', 'whatsapp', 'email'));
  END IF;
END $$;