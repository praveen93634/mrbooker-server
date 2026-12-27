import { z } from 'zod';
import { env } from '../../config/env.js';
import {
  APPOINTMENT_EVENT_TYPES,
  APPOINTMENT_STATUSES,
  SERVICE_TYPES,
} from '../../db/schema/constants.js';
import { normalizeBookingCode } from '../../utils/bookingCode.js';
import { normalizePhone } from '../../utils/validation.js';

const DEFAULT_SLOT_WINDOW_MS = env.DEFAULT_SLOT_WINDOW_MINUTES * 60 * 1000;

export const appointmentStatusSchema = z.enum(APPOINTMENT_STATUSES);
export const serviceTypeSchema = z.enum(SERVICE_TYPES);

export const isoDateTimeStringSchema = z.string().datetime({
  offset: true,
  message: 'Must be a valid ISO-8601 datetime with timezone offset',
});

const isoDateTimeSchema = isoDateTimeStringSchema.transform((value) => new Date(value));

const latitudeSchema = z.coerce
  .number()
  .min(-90, 'latitude must be between -90 and 90')
  .max(90, 'latitude must be between -90 and 90');

const longitudeSchema = z.coerce
  .number()
  .min(-180, 'longitude must be between -180 and 180')
  .max(180, 'longitude must be between -180 and 180');

const phoneSchema = z
  .string()
  .trim()
  .min(5, 'Phone number must be at least 5 characters')
  .transform(normalizePhone);

const bookingCodeSchema = z
  .string()
  .trim()
  .min(3, 'Booking code is invalid')
  .max(20, 'Booking code is invalid')
  .transform(normalizeBookingCode);

const hasMatchingCoordinatePair = (data: {
  latitude?: number;
  longitude?: number;
}): boolean => (data.latitude === undefined) === (data.longitude === undefined);

const withResolvedSlotEnd = <T extends { slotStart: Date; slotEnd?: Date }>(data: T) => ({
  ...data,
  slotEnd:
    data.slotEnd ?? new Date(data.slotStart.getTime() + DEFAULT_SLOT_WINDOW_MS),
});

export const availabilityQuerySchema = z
  .object({
    serviceType: serviceTypeSchema,
    slotStart: isoDateTimeSchema,
    slotEnd: isoDateTimeSchema.optional(),
    address: z.string().trim().min(1, 'address cannot be empty').optional(),
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
  })
  .transform(withResolvedSlotEnd)
  .refine((data) => data.slotEnd > data.slotStart, {
    message: 'slotEnd must be after slotStart',
    path: ['slotEnd'],
  })
  .refine(hasMatchingCoordinatePair, {
    message: 'Both latitude and longitude must be provided together',
    path: ['latitude'],
  });

export const createAppointmentSchema = z
  .object({
    serviceType: serviceTypeSchema,
    customerId: z.number().int().positive('customerId must be a positive integer').optional(),
    customerName: z.string().trim().min(1, 'Customer name is required'),
    customerPhone: phoneSchema,
    customerEmail: z
      .string()
      .trim()
      .email('Must be a valid email address')
      .transform((value) => value.toLowerCase())
      .optional(),
    address: z.string().trim().min(1, 'Service address is required'),
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
    problem: z.string().trim().min(1, 'Problem description is required'),
    slotStart: isoDateTimeSchema,
    slotEnd: isoDateTimeSchema.optional(),
    idempotencyKey: z
      .string()
      .trim()
      .min(1, 'idempotencyKey cannot be empty')
      .max(128, 'idempotencyKey must be at most 128 characters')
      .optional(),
  })
  .transform(withResolvedSlotEnd)
  .refine((data) => data.slotEnd > data.slotStart, {
    message: 'slotEnd must be after slotStart',
    path: ['slotEnd'],
  })
  .refine((data) => data.slotStart > new Date(), {
    message: 'slotStart must be in the future',
    path: ['slotStart'],
  })
  .refine(hasMatchingCoordinatePair, {
    message: 'Both latitude and longitude must be provided together',
    path: ['latitude'],
  });

export const rescheduleAppointmentSchema = z
  .object({
    slotStart: isoDateTimeSchema,
    slotEnd: isoDateTimeSchema.optional(),
  })
  .transform(withResolvedSlotEnd)
  .refine((data) => data.slotEnd > data.slotStart, {
    message: 'slotEnd must be after slotStart',
    path: ['slotEnd'],
  })
  .refine((data) => data.slotStart > new Date(), {
    message: 'slotStart must be in the future',
    path: ['slotStart'],
  });

export const listByPhoneQuerySchema = z.object({
  customerPhone: phoneSchema,
  activeOnly: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((value) => value === true || value === 'true')
    .optional()
    .default(true),
});

export const ownedAppointmentLookupSchema = z
  .object({
    customerPhone: phoneSchema.optional(),
    appointmentId: z.number().int().positive('appointmentId must be a positive integer').optional(),
    bookingCode: bookingCodeSchema.optional(),
    customerName: z.string().trim().min(1, 'Customer name cannot be empty').optional(),
  })
  .refine(
    (data) =>
      data.customerPhone !== undefined ||
      data.bookingCode !== undefined ||
      data.appointmentId !== undefined,
    {
      message: 'Provide customerPhone, bookingCode, or appointmentId to identify the appointment',
      path: ['customerPhone'],
    },
  );

export const appointmentHistoryQuerySchema = z.object({
  appointmentId: z.coerce.number().int().positive().optional(),
  bookingCode: bookingCodeSchema.optional(),
  eventType: z.enum(APPOINTMENT_EVENT_TYPES).optional(),
  callerPhone: phoneSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
});

export const trackingTokenParamSchema = z.object({
  trackingToken: z.string().uuid('Invalid tracking token'),
});

export const arriveAppointmentSchema = z.object({
  startWork: z.boolean().optional().default(false),
});

export type AvailabilityQueryInput = z.infer<typeof availabilityQuerySchema>;
export type CreateAppointmentInput = z.infer<typeof createAppointmentSchema>;
export type RescheduleAppointmentInput = z.infer<typeof rescheduleAppointmentSchema>;
export type OwnedAppointmentLookupInput = z.infer<typeof ownedAppointmentLookupSchema>;
export type AppointmentHistoryQueryInput = z.infer<typeof appointmentHistoryQuerySchema>;
export type ArriveAppointmentInput = z.infer<typeof arriveAppointmentSchema>;
