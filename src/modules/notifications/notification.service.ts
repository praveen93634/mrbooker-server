import { db } from '../../db/index.js';
import {
  notifications,
  type Notification,
  type NotificationRecipientRole,
} from '../../db/schema/index.js';
import { logger } from '../../utils/logger.js';
import { recordNotificationResult } from '../../utils/metrics.js';
import {
  buildArrivedTemplates,
  buildBookedTemplates,
  buildCancelledTemplates,
  buildCompletedTemplates,
  buildInProgressTemplates,
  buildRescheduledTemplates,
  type CustomerMessageTemplates,
  type TechnicianMessageTemplates,
} from './notification.templates.js';
import type {
  AppointmentNotificationContext,
  NotificationProvider,
  RescheduleNotificationContext,
} from './notification.types.js';
import { emailProvider } from './providers/email.provider.js';
import { pushProvider } from './providers/push.provider.js';
import { smsProvider } from './providers/sms.provider.js';
import { whatsappProvider } from './providers/whatsapp.provider.js';

interface DispatchRequest {
  provider: NotificationProvider;
  appointmentId: number;
  recipientRole: NotificationRecipientRole;
  recipient: string;
  message: string;
  subject?: string;
  html?: string;
  data?: Record<string, unknown>;
}

const dispatchAndRecord = async ({
  provider,
  appointmentId,
  recipientRole,
  recipient,
  message,
  subject,
  html,
  data,
}: DispatchRequest): Promise<Notification> => {
  let sent = false;
  let externalId: string | undefined;
  let errorMessage: string | undefined;

  try {
    const result = await provider.send({ recipient, subject, message, html, data });
    sent = result.sent;
    externalId = result.externalId;
    errorMessage = result.error;

    if (!result.sent) {
      logger.warn(
        {
          event: 'notification.failed',
          appointmentId,
          recipientRole,
          channel: provider.channel,
          reason: result.error,
        },
        'Notification provider reported delivery failure',
      );
    }
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : 'Unexpected dispatch error';
    logger.error(
      {
        event: 'notification.failed',
        appointmentId,
        recipientRole,
        channel: provider.channel,
        err: error,
      },
      'Notification dispatch threw an error',
    );
  }

  recordNotificationResult(sent);

  const [savedNotification] = await db
    .insert(notifications)
    .values({
      appointmentId,
      channel: provider.channel,
      recipientRole,
      recipient,
      subject: subject ?? null,
      message,
      status: sent ? 'sent' : 'failed',
      externalMessageId: externalId ?? null,
      errorMessage: errorMessage ?? null,
      sentAt: sent ? new Date() : null,
    })
    .returning();

  if (sent) {
    logger.info(
      {
        event: 'notification.dispatched',
        notificationId: savedNotification.id,
        appointmentId,
        recipientRole,
        channel: provider.channel,
        externalMessageId: savedNotification.externalMessageId,
      },
      'Notification recorded as sent',
    );
  }

  return savedNotification;
};

// Customers receive SMS + WhatsApp + optional Resend email.
const queueCustomerNotifications = (
  context: AppointmentNotificationContext,
  templates: CustomerMessageTemplates,
): Promise<Notification>[] => {
  const tasks: Promise<Notification>[] = [
    dispatchAndRecord({
      provider: smsProvider,
      appointmentId: context.appointmentId,
      recipientRole: 'customer',
      recipient: context.customerPhone,
      message: templates.sms,
    }),
    dispatchAndRecord({
      provider: whatsappProvider,
      appointmentId: context.appointmentId,
      recipientRole: 'customer',
      recipient: context.customerPhone,
      message: templates.whatsapp,
    }),
  ];

  if (context.customerEmail) {
    tasks.push(
      dispatchAndRecord({
        provider: emailProvider,
        appointmentId: context.appointmentId,
        recipientRole: 'customer',
        recipient: context.customerEmail,
        subject: templates.emailSubject,
        message: templates.emailText,
        html: templates.emailHtml,
      }),
    );
  }

  return tasks;
};

// Technicians receive normal SMS + mobile app push notifications (WhatsApp is customer-only).
const queueTechnicianNotifications = (
  appointmentId: number,
  recipientPhone: string,
  recipientPushToken: string | null | undefined,
  templates: TechnicianMessageTemplates,
): Promise<Notification>[] => [
  dispatchAndRecord({
    provider: smsProvider,
    appointmentId,
    recipientRole: 'technician',
    recipient: recipientPhone,
    message: templates.sms,
  }),
  dispatchAndRecord({
    provider: pushProvider,
    appointmentId,
    recipientRole: 'technician',
    recipient: recipientPushToken ?? '',
    subject: templates.pushTitle,
    message: templates.pushBody,
    data: templates.pushData,
  }),
];

export const notifyAppointmentBooked = async (
  context: AppointmentNotificationContext,
): Promise<Notification[]> => {
  const templates = buildBookedTemplates(context);

  return Promise.all([
    ...queueCustomerNotifications(context, templates.customer),
    ...queueTechnicianNotifications(
      context.appointmentId,
      context.employeePhone,
      context.employeePushToken,
      templates.technician,
    ),
  ]);
};

export const notifyAppointmentRescheduled = async (
  context: RescheduleNotificationContext,
): Promise<Notification[]> => {
  const templates = buildRescheduledTemplates(context);
  const tasks: Promise<Notification>[] = [
    ...queueCustomerNotifications(context, templates.customer),
    ...queueTechnicianNotifications(
      context.appointmentId,
      context.employeePhone,
      context.employeePushToken,
      templates.technicianAssigned,
    ),
  ];

  if (context.previousEmployee && templates.technicianPrevious) {
    tasks.push(
      ...queueTechnicianNotifications(
        context.appointmentId,
        context.previousEmployee.phone,
        context.previousEmployee.pushToken,
        templates.technicianPrevious,
      ),
    );
  }

  return Promise.all(tasks);
};

export const notifyAppointmentArrived = async (
  context: AppointmentNotificationContext,
  startedImmediately = false,
): Promise<Notification[]> =>
  Promise.all(
    queueCustomerNotifications(
      context,
      buildArrivedTemplates(context, startedImmediately),
    ),
  );

export const notifyAppointmentInProgress = async (
  context: AppointmentNotificationContext,
): Promise<Notification[]> =>
  Promise.all(queueCustomerNotifications(context, buildInProgressTemplates(context)));

export const notifyAppointmentCompleted = async (
  context: AppointmentNotificationContext,
): Promise<Notification[]> =>
  Promise.all(queueCustomerNotifications(context, buildCompletedTemplates(context)));

export const notifyAppointmentCancelled = async (
  context: AppointmentNotificationContext,
): Promise<Notification[]> => {
  const templates = buildCancelledTemplates(context);

  return Promise.all([
    ...queueCustomerNotifications(context, templates.customer),
    ...queueTechnicianNotifications(
      context.appointmentId,
      context.employeePhone,
      context.employeePushToken,
      templates.technician,
    ),
  ]);
};
