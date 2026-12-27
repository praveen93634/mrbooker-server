import { z } from 'zod';
import { PUSH_PLATFORMS, SERVICE_TYPES } from '../../db/schema/constants.js';

export const serviceTypeSchema = z.enum(SERVICE_TYPES);
export const pushPlatformSchema = z.enum(PUSH_PLATFORMS);

const latitudeSchema = z.coerce
  .number()
  .min(-90, 'latitude must be between -90 and 90')
  .max(90, 'latitude must be between -90 and 90');

const longitudeSchema = z.coerce
  .number()
  .min(-180, 'longitude must be between -180 and 180')
  .max(180, 'longitude must be between -180 and 180');

export const createEmployeeSchema = z
  .object({
    name: z.string().trim().min(1, 'Employee name is required'),
    phone: z.string().trim().min(5, 'Employee phone number is required'),
    email: z
      .string()
      .trim()
      .email('Must be a valid email address')
      .transform((value) => value.toLowerCase())
      .optional(),
    password: z
      .string()
      .min(8, 'Employee password must be at least 8 characters')
      .optional(),
    serviceType: serviceTypeSchema,
    isActive: z.boolean().optional().default(true),
    lastAddress: z.string().trim().min(1, 'lastAddress cannot be empty').optional(),
    lastLatitude: latitudeSchema.optional(),
    lastLongitude: longitudeSchema.optional(),
  })
  .refine(
    (data) =>
      (data.lastLatitude === undefined) === (data.lastLongitude === undefined),
    {
      message: 'Both lastLatitude and lastLongitude must be provided together',
      path: ['lastLatitude'],
    },
  )
  .refine((data) => data.password === undefined || data.email !== undefined, {
    message: 'email is required when setting an employee login password',
    path: ['email'],
  });

export const updateEmployeeStatusSchema = z.object({
  isActive: z.boolean(),
});

export const updateEmployeeLocationSchema = z.object({
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  address: z.string().trim().min(1, 'address cannot be empty').optional(),
});

export const updateEmployeePushTokenSchema = z.object({
  pushToken: z
    .string()
    .trim()
    .min(1, 'pushToken cannot be empty')
    .max(512, 'pushToken is too long')
    .nullable(),
  pushPlatform: pushPlatformSchema.optional(),
});

export const listEmployeesQuerySchema = z.object({
  serviceType: serviceTypeSchema.optional(),
  activeOnly: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});

export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;
export type UpdateEmployeeStatusInput = z.infer<typeof updateEmployeeStatusSchema>;
export type UpdateEmployeeLocationInput = z.infer<typeof updateEmployeeLocationSchema>;
export type UpdateEmployeePushTokenInput = z.infer<typeof updateEmployeePushTokenSchema>;
export type ListEmployeesFilter = z.infer<typeof listEmployeesQuerySchema>;
