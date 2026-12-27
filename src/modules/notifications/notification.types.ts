import type { NotificationChannel, ServiceType } from '../../db/schema/constants.js';

export interface NotificationDeliveryRequest {
  recipient: string;
  subject?: string;
  message: string;
  html?: string;
  data?: Record<string, unknown>;
}

export interface NotificationDeliveryResult {
  sent: boolean;
  externalId?: string;
  error?: string;
}

export interface NotificationProvider {
  channel: NotificationChannel;
  send: (request: NotificationDeliveryRequest) => Promise<NotificationDeliveryResult>;
}

export interface AppointmentNotificationContext {
  appointmentId: number;
  bookingCode: string;
  trackingToken: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string | null;
  address: string;
  problem: string;
  serviceType: ServiceType;
  slotStart: Date;
  slotEnd: Date;
  employeeName: string;
  employeePhone: string;
  employeePushToken?: string | null;
}

export interface RescheduleNotificationContext extends AppointmentNotificationContext {
  previousSlotStart: Date;
  previousSlotEnd: Date;
  previousEmployee?: {
    name: string;
    phone: string;
    pushToken?: string | null;
  };
}
