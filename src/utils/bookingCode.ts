import { randomInt } from 'node:crypto';

// Unambiguous uppercase alphabet (omits 0, O, 1, I) so codes are easy to read aloud on phone calls.
const BOOKING_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const BOOKING_CODE_PREFIX = 'MB';
const BOOKING_CODE_LENGTH = 4;

export const generateBookingCode = (): string => {
  let suffix = '';
  for (let i = 0; i < BOOKING_CODE_LENGTH; i += 1) {
    suffix += BOOKING_CODE_ALPHABET[randomInt(BOOKING_CODE_ALPHABET.length)];
  }

  return `${BOOKING_CODE_PREFIX}-${suffix}`;
};

export const normalizeBookingCode = (code: string): string =>
  code.trim().toUpperCase().replace(/\s+/g, '');
