import { z } from 'zod';

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .email('Must be a valid email address')
    .transform((value) => value.toLowerCase()),
  password: z.string().min(1, 'Password is required'),
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().trim().min(1, 'refreshToken cannot be empty').optional(),
});

export const logoutSchema = z.object({
  refreshToken: z.string().trim().min(1).optional(),
  allDevices: z.boolean().optional().default(false),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;
export type LogoutInput = z.infer<typeof logoutSchema>;
