ALTER TABLE "notifications" DROP CONSTRAINT IF EXISTS "notifications_channel_check";--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN IF NOT EXISTS "push_token" text;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN IF NOT EXISTS "push_platform" text;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN IF NOT EXISTS "push_token_updated_at" timestamp with time zone;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'employees_push_platform_check'
      AND conrelid = 'public.employees'::regclass
  ) THEN
    ALTER TABLE "employees" ADD CONSTRAINT "employees_push_platform_check" CHECK ("employees"."push_platform" IS NULL OR "employees"."push_platform" IN ('expo', 'fcm', 'apns'));
  END IF;
END $$;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'notifications_channel_check'
      AND conrelid = 'public.notifications'::regclass
  ) THEN
    ALTER TABLE "notifications" ADD CONSTRAINT "notifications_channel_check" CHECK ("notifications"."channel" IN ('sms', 'whatsapp', 'email', 'push'));
  END IF;
END $$;