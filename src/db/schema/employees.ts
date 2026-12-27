import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  doublePrecision,
  index,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type { PushPlatform, ServiceType } from './constants.js';

export const employees = pgTable(
  'employees',
  {
    id: bigint('id', { mode: 'number' }).generatedAlwaysAsIdentity().primaryKey(),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    email: text('email').unique('employees_email_unique'),
    serviceType: text('service_type').$type<ServiceType>().notNull(),
    isActive: boolean('is_active').notNull().default(true),
    lastAddress: text('last_address'),
    lastLatitude: doublePrecision('last_latitude'),
    lastLongitude: doublePrecision('last_longitude'),
    lastLocationUpdatedAt: timestamp('last_location_updated_at', { withTimezone: true }),
    pushToken: text('push_token'),
    pushPlatform: text('push_platform').$type<PushPlatform>(),
    pushTokenUpdatedAt: timestamp('push_token_updated_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      'employees_service_type_check',
      sql`${table.serviceType} IN ('plumbing', 'electrical', 'carpentry', 'appliance_repair', 'general')`,
    ),
    check(
      'employees_last_coords_check',
      sql`(${table.lastLatitude} IS NULL AND ${table.lastLongitude} IS NULL) OR (${table.lastLatitude} IS NOT NULL AND ${table.lastLongitude} IS NOT NULL AND ${table.lastLatitude} BETWEEN -90 AND 90 AND ${table.lastLongitude} BETWEEN -180 AND 180)`,
    ),
    check(
      'employees_push_platform_check',
      sql`${table.pushPlatform} IS NULL OR ${table.pushPlatform} IN ('expo', 'fcm', 'apns')`,
    ),
    index('employees_active_service_type_idx')
      .on(table.serviceType)
      .where(sql`${table.isActive} = true`),
  ],
).enableRLS();

export type Employee = typeof employees.$inferSelect;
export type NewEmployee = typeof employees.$inferInsert;
