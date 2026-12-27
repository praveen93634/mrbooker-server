import { z } from 'zod';
import { normalizePhone } from '../../utils/validation.js';

export const findCustomerSchema = z
  .object({
    id: z.number().int().positive('Customer ID must be a positive integer').optional(),
    phone: z.string().trim().min(5, 'Phone number must be at least 5 characters').optional(),
    email: z.string().trim().email('Must be a valid email address').optional(),
    name: z.string().trim().min(1, 'Name cannot be empty').optional(),
  })
  .refine(
    (data) =>
      data.id !== undefined ||
      data.phone !== undefined ||
      data.email !== undefined ||
      data.name !== undefined,
    {
      message: 'Provide at least one search field: id, phone, email, or name',
    },
  );

export const createCustomerSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required'),
  phone: z
    .string()
    .trim()
    .min(5, 'Customer phone number is required')
    .transform(normalizePhone),
  email: z
    .string()
    .trim()
    .email('Must be a valid email address')
    .transform((value) => value.toLowerCase())
    .optional(),
  address: z.string().trim().min(1, 'Address cannot be empty').optional(),
});

export type FindCustomerInput = z.input<typeof findCustomerSchema>;
export type CreateCustomerInput = z.input<typeof createCustomerSchema>;
