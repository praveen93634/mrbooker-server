import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  doublePrecision,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type {
  AppointmentEventActor,
  AppointmentEventType,
  AppointmentStatus,
  ServiceType,
} from './constants.js';
import { customers } from './customers.js';
import { employees } from './employees.js';
import { users } from './rbac.js';

export const appointments = pgTable(
  'appointments',
  {
    id: bigint('id', { mode: 'number' }).generatedAlwaysAsIdentity().primaryKey(),
    bookingCode: text('booking_code').notNull().unique('appointments_booking_code_unique'),
    trackingToken: text('tracking_token')
      .notNull()
      .unique('appointments_tracking_token_unique')
      .$defaultFn(() => randomUUID()),
    customerId: bigint('customer_id', { mode: 'number' }).references(() => customers.id, {
      onDelete: 'set null',
    }),
    employeeId: bigint('employee_id', { mode: 'number' })
      .notNull()
      .references(() => employees.id, { onDelete: 'restrict' }),
    serviceType: text('service_type').$type<ServiceType>().notNull(),
    customerName: text('customer_name').notNull(),
    customerPhone: text('customer_phone').notNull(),
    customerEmail: text('customer_email'),
    address: text('address').notNull(),
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    problem: text('problem').notNull(),
    slotStart: timestamp('slot_start', { withTimezone: true }).notNull(),
    slotEnd: timestamp('slot_end', { withTimezone: true }).notNull(),
    arrivedAt: timestamp('arrived_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    status: text('status')
      .$type<AppointmentStatus>()
      .notNull()
      .default('confirmed'),
    idempotencyKey: text('idempotency_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      'appointments_service_type_check',
      sql`${table.serviceType} IN ('plumbing', 'electrical', 'carpentry', 'appliance_repair', 'general')`,
    ),
    check(
      'appointments_status_check',
      sql`${table.status} IN ('pending', 'confirmed', 'arrived', 'in_progress', 'completed', 'cancelled')`,
    ),
    check(
      'appointments_slot_range_check',
      sql`${table.slotEnd} > ${table.slotStart}`,
    ),
    check(
      'appointments_coords_check',
      sql`(${table.latitude} IS NULL AND ${table.longitude} IS NULL) OR (${table.latitude} IS NOT NULL AND ${table.longitude} IS NOT NULL AND ${table.latitude} BETWEEN -90 AND 90 AND ${table.longitude} BETWEEN -180 AND 180)`,
    ),
    index('appointments_employee_slot_active_idx')
      .on(table.employeeId, table.slotStart, table.slotEnd)
      .where(sql`${table.status} IN ('pending', 'confirmed', 'arrived', 'in_progress')`),
    index('appointments_employee_last_location_idx')
      .on(table.employeeId, sql`${table.slotEnd} DESC`)
      .where(sql`${table.status} IN ('pending', 'confirmed', 'arrived', 'in_progress', 'completed')`),
    index('appointments_customer_phone_active_idx')
      .on(table.customerPhone, table.slotStart)
      .where(sql`${table.status} IN ('pending', 'confirmed', 'arrived', 'in_progress')`),
    index('appointments_customer_id_idx')
      .on(table.customerId)
      .where(sql`${table.customerId} IS NOT NULL`),
    uniqueIndex('appointments_idempotency_key_idx')
      .on(table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
  ],
).enableRLS();

export type Appointment = typeof appointments.$inferSelect;
export type NewAppointment = typeof appointments.$inferInsert;

export const appointmentEvents = pgTable(
  'appointment_events',
  {
    id: bigint('id', { mode: 'number' }).generatedAlwaysAsIdentity().primaryKey(),
    appointmentId: bigint('appointment_id', { mode: 'number' })
      .notNull()
      .references(() => appointments.id, { onDelete: 'cascade' }),
    bookingCode: text('booking_code').notNull(),
    eventType: text('event_type').$type<AppointmentEventType>().notNull(),
    actorType: text('actor_type').$type<AppointmentEventActor>().notNull(),
    actorUserId: bigint('actor_user_id', { mode: 'number' }).references(() => users.id, {
      onDelete: 'set null',
    }),
    actorEmployeeId: bigint('actor_employee_id', { mode: 'number' }).references(
      () => employees.id,
      { onDelete: 'set null' },
    ),
    callerPhone: text('caller_phone'),
    previousStatus: text('previous_status').$type<AppointmentStatus>(),
    newStatus: text('new_status').$type<AppointmentStatus>().notNull(),
    previousSlotStart: timestamp('previous_slot_start', { withTimezone: true }),
    previousSlotEnd: timestamp('previous_slot_end', { withTimezone: true }),
    newSlotStart: timestamp('new_slot_start', { withTimezone: true }).notNull(),
    newSlotEnd: timestamp('new_slot_end', { withTimezone: true }).notNull(),
    previousEmployeeId: bigint('previous_employee_id', { mode: 'number' }).references(
      () => employees.id,
      { onDelete: 'set null' },
    ),
    newEmployeeId: bigint('new_employee_id', { mode: 'number' }).references(
      () => employees.id,
      { onDelete: 'set null' },
    ),
    reason: text('reason'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'appointment_events_type_check',
      sql`${table.eventType} IN ('booked', 'rescheduled', 'arrived', 'in_progress', 'completed', 'cancelled')`,
    ),
    check(
      'appointment_events_actor_check',
      sql`${table.actorType} IN ('admin', 'employee', 'customer', 'mcp', 'system')`,
    ),
    check(
      'appointment_events_new_status_check',
      sql`${table.newStatus} IN ('pending', 'confirmed', 'arrived', 'in_progress', 'completed', 'cancelled')`,
    ),
    index('appointment_events_appointment_created_idx').on(
      table.appointmentId,
      sql`${table.createdAt} DESC`,
    ),
    index('appointment_events_booking_code_idx').on(
      table.bookingCode,
      sql`${table.createdAt} DESC`,
    ),
    index('appointment_events_actor_user_id_idx')
      .on(table.actorUserId)
      .where(sql`${table.actorUserId} IS NOT NULL`),
    index('appointment_events_actor_employee_id_idx')
      .on(table.actorEmployeeId)
      .where(sql`${table.actorEmployeeId} IS NOT NULL`),
    index('appointment_events_previous_employee_id_idx')
      .on(table.previousEmployeeId)
      .where(sql`${table.previousEmployeeId} IS NOT NULL`),
    index('appointment_events_new_employee_id_idx')
      .on(table.newEmployeeId)
      .where(sql`${table.newEmployeeId} IS NOT NULL`),
  ],
).enableRLS();

export type AppointmentEvent = typeof appointmentEvents.$inferSelect;
export type NewAppointmentEvent = typeof appointmentEvents.$inferInsert;
