import { z } from 'zod';
import { env } from '../config/env.js';

export interface ValidationIssue {
  field: string;
  message: string;
}

export const formatZodIssues = (
  issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>,
): ValidationIssue[] =>
  issues.map((issue) => ({
    field: issue.path.join('.'),
    message: issue.message,
  }));

export const normalizePhone = (phone: string): string =>
  phone.trim().replace(/[\s\-().]+/g, '');

/** Builds canonical phone format variants (e.g. +91XXXXXXXXXX, XXXXXXXXXX) for flexible lookups. */
export const buildPhoneMatchCandidates = (rawPhone: string): string[] => {
  const normalized = normalizePhone(rawPhone);
  const digits = normalized.replace(/\D/g, '');
  const candidates = new Set<string>();

  if (normalized.length > 0) {
    candidates.add(normalized);
  }
  if (digits.length > 0) {
    candidates.add(digits);
    candidates.add(`+${digits}`);
  }

  const defaultCountryDigits = env.DEFAULT_PHONE_COUNTRY_CODE.replace(/\D/g, '');
  const localTenDigits =
    digits.length === 10
      ? digits
      : defaultCountryDigits &&
          digits.startsWith(defaultCountryDigits) &&
          digits.length === defaultCountryDigits.length + 10
        ? digits.slice(defaultCountryDigits.length)
        : digits.length === 11 && digits.startsWith('0')
          ? digits.slice(1)
          : null;

  if (localTenDigits) {
    candidates.add(localTenDigits);
    candidates.add(`0${localTenDigits}`);
    if (defaultCountryDigits) {
      candidates.add(`${defaultCountryDigits}${localTenDigits}`);
      candidates.add(`+${defaultCountryDigits}${localTenDigits}`);
    }
  }

  return [...candidates];
};

export const phonesMatch = (firstPhone: string, secondPhone: string): boolean => {
  const firstSet = new Set(buildPhoneMatchCandidates(firstPhone));
  return buildPhoneMatchCandidates(secondPhone).some((candidate) =>
    firstSet.has(candidate),
  );
};

export const idParamSchema = z.object({
  id: z.coerce.number().int().positive('ID must be a positive integer'),
});
