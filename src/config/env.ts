import 'dotenv/config';
import { z } from 'zod';

const parseOrigins = (raw: string): string[] =>
  raw
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

const optionalNonEmptyString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().min(1).optional(),
);

const optionalBoolean = z.preprocess((value) => {
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
    if (normalized === '') return undefined;
  }
  return value;
}, z.boolean().optional());

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    X_ZOHO_CATALYST_LISTEN_PORT: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.coerce.number().int().min(1).max(65535).optional(),
    ),
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:3000,http://127.0.0.1:3000')
      .transform(parseOrigins),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    DIRECT_URL: z.string().min(1).optional(),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    APP_TIMEZONE: z.string().min(1).default('Asia/Kolkata'),
    DEFAULT_SLOT_WINDOW_MINUTES: z.coerce.number().int().min(30).max(480).default(120),
    APPOINTMENT_BUFFER_MINUTES: z.coerce.number().int().min(0).max(180).default(30),
    BUSINESS_HOUR_START: z.coerce.number().int().min(0).max(23).default(8),
    BUSINESS_HOUR_END: z.coerce.number().int().min(1).max(24).default(20),
    SLOT_SUGGESTION_STEP_MINUTES: z.coerce.number().int().min(15).max(240).default(60),
    MAX_SUGGESTED_SLOTS: z.coerce.number().int().min(1).max(10).default(3),
    JWT_ACCESS_SECRET: z
      .string()
      .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    ACCESS_TOKEN_TTL: z.string().trim().min(1).default('15m'),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    COOKIE_SECURE: optionalBoolean,
    COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    COOKIE_DOMAIN: optionalNonEmptyString,
    BOOTSTRAP_ADMIN_EMAIL: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().trim().email().optional(),
    ),
    BOOTSTRAP_ADMIN_PASSWORD: optionalNonEmptyString,
    BOOTSTRAP_ADMIN_NAME: z.string().trim().min(1).default('System Admin'),
    MCP_API_KEY: optionalNonEmptyString,
    RESEND_API_KEY: optionalNonEmptyString,
    RESEND_FROM_EMAIL: z
      .string()
      .trim()
      .min(1)
      .default('MrBooker <onboarding@resend.dev>'),
    TWILIO_ACCOUNT_SID: optionalNonEmptyString,
    TWILIO_API_KEY: optionalNonEmptyString,
    TWILIO_API_SECRET: optionalNonEmptyString,
    TWILIO_AUTH_TOKEN: optionalNonEmptyString,
    TWILIO_SMS_FROM: optionalNonEmptyString,
    TWILIO_MESSAGING_SERVICE_SID: optionalNonEmptyString,
    TWILIO_WHATSAPP_FROM: optionalNonEmptyString,
    EXPO_ACCESS_TOKEN: optionalNonEmptyString,
    DEFAULT_PHONE_COUNTRY_CODE: z.string().trim().min(1).default('+91'),
    TRACKING_BASE_URL: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().trim().url().optional(),
    ),
  })
  .transform((data) => ({
    ...data,
    PORT: data.X_ZOHO_CATALYST_LISTEN_PORT ?? data.PORT,
    COOKIE_SECURE: data.COOKIE_SECURE ?? data.NODE_ENV === 'production',
  }))
  .refine(
    (data) => data.COOKIE_SAME_SITE !== 'none' || data.COOKIE_SECURE,
    {
      message: 'COOKIE_SECURE must be true when COOKIE_SAME_SITE is none',
      path: ['COOKIE_SECURE'],
    },
  )
  .refine(
    (data) => data.BUSINESS_HOUR_END > data.BUSINESS_HOUR_START,
    {
      message: 'BUSINESS_HOUR_END must be greater than BUSINESS_HOUR_START',
      path: ['BUSINESS_HOUR_END'],
    },
  );

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid environment configuration: ${details}`);
}

export const env = parsed.data;
