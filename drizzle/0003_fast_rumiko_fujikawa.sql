CREATE TABLE "appointment_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "appointment_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"appointment_id" bigint NOT NULL,
	"booking_code" text NOT NULL,
	"event_type" text NOT NULL,
	"actor_type" text NOT NULL,
	"actor_user_id" bigint,
	"actor_employee_id" bigint,
	"caller_phone" text,
	"previous_status" text,
	"new_status" text NOT NULL,
	"previous_slot_start" timestamp with time zone,
	"previous_slot_end" timestamp with time zone,
	"new_slot_start" timestamp with time zone NOT NULL,
	"new_slot_end" timestamp with time zone NOT NULL,
	"previous_employee_id" bigint,
	"new_employee_id" bigint,
	"reason" text,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "appointment_events_type_check" CHECK ("appointment_events"."event_type" IN ('booked', 'rescheduled', 'arrived', 'in_progress', 'completed', 'cancelled')),
	CONSTRAINT "appointment_events_actor_check" CHECK ("appointment_events"."actor_type" IN ('admin', 'employee', 'customer', 'mcp', 'system')),
	CONSTRAINT "appointment_events_new_status_check" CHECK ("appointment_events"."new_status" IN ('pending', 'confirmed', 'arrived', 'in_progress', 'completed', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "appointment_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "appointment_events" ADD CONSTRAINT "appointment_events_appointment_id_appointments_id_fk" FOREIGN KEY ("appointment_id") REFERENCES "public"."appointments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_events" ADD CONSTRAINT "appointment_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_events" ADD CONSTRAINT "appointment_events_actor_employee_id_employees_id_fk" FOREIGN KEY ("actor_employee_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_events" ADD CONSTRAINT "appointment_events_previous_employee_id_employees_id_fk" FOREIGN KEY ("previous_employee_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointment_events" ADD CONSTRAINT "appointment_events_new_employee_id_employees_id_fk" FOREIGN KEY ("new_employee_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "appointment_events_appointment_created_idx" ON "appointment_events" USING btree ("appointment_id","created_at" DESC);--> statement-breakpoint
CREATE INDEX "appointment_events_booking_code_idx" ON "appointment_events" USING btree ("booking_code","created_at" DESC);--> statement-breakpoint
CREATE INDEX "appointment_events_actor_user_id_idx" ON "appointment_events" USING btree ("actor_user_id") WHERE "appointment_events"."actor_user_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "appointment_events_actor_employee_id_idx" ON "appointment_events" USING btree ("actor_employee_id") WHERE "appointment_events"."actor_employee_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "appointment_events_previous_employee_id_idx" ON "appointment_events" USING btree ("previous_employee_id") WHERE "appointment_events"."previous_employee_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "appointment_events_new_employee_id_idx" ON "appointment_events" USING btree ("new_employee_id") WHERE "appointment_events"."new_employee_id" IS NOT NULL;--> statement-breakpoint
INSERT INTO "appointment_events" (
  "appointment_id",
  "booking_code",
  "event_type",
  "actor_type",
  "caller_phone",
  "previous_status",
  "new_status",
  "new_slot_start",
  "new_slot_end",
  "new_employee_id",
  "reason",
  "created_at"
)
SELECT
  a."id",
  a."booking_code",
  'booked',
  'system',
  a."customer_phone",
  NULL,
  a."status",
  a."slot_start",
  a."slot_end",
  a."employee_id",
  'Backfilled initial booking record',
  a."created_at"
FROM "appointments" a
WHERE NOT EXISTS (
  SELECT 1 FROM "appointment_events" e WHERE e."appointment_id" = a."id"
);