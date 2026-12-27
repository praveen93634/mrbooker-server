import { sql } from 'drizzle-orm';
import { bigint, check, index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { appointments } from './appointments.js';
import type {
  NotificationChannel,
  NotificationRecipientRole,
  NotificationStatus,
} from './constants.js';

export const notifications = pgTable(
  'notifications',
  {
    id: bigint('id', { mode: 'number' }).generatedAlwaysAsIdentity().primaryKey(),
    appointmentId: bigint('appointment_id', { mode: 'number' })
      .notNull()
      .references(() => appointments.id, { onDelete: 'cascade' }),
    channel: text('channel').$type<NotificationChannel>().notNull(),
    recipientRole: text('recipient_role')
      .$type<NotificationRecipientRole>()
      .notNull()
      .default('customer'),
    recipient: text('recipient').notNull(),
    subject: text('subject'),
    message: text('message').notNull(),
    status: text('status').$type<NotificationStatus>().notNull(),
    externalMessageId: text('external_message_id'),
    errorMessage: text('error_message'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'notifications_channel_check',
      sql`${table.channel} IN ('sms', 'whatsapp', 'email', 'push')`,
    ),
    check(
      'notifications_recipient_role_check',
      sql`${table.recipientRole} IN ('customer', 'technician')`,
    ),
    check(
      'notifications_status_check',
      sql`${table.status} IN ('pending', 'sent', 'failed')`,
    ),
    index('notifications_appointment_id_idx').on(table.appointmentId),
  ],
).enableRLS();

export type Notification = typeof notifications.$inferSelect;
export type NewNotification = typeof notifications.$inferInsert;
