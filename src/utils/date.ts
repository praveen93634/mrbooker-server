import { env } from '../config/env.js';

const dateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: env.APP_TIMEZONE,
  dateStyle: 'medium',
  timeStyle: 'short',
  hour12: true,
});

const timeOnlyFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: env.APP_TIMEZONE,
  timeStyle: 'short',
  hour12: true,
});

const dayKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: env.APP_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const localPartsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: env.APP_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const weekdayFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: env.APP_TIMEZONE,
  weekday: 'long',
});

const getLocalDayAndMinutes = (date: Date): { dayKey: string; minutes: number } => {
  const parts = localPartsFormatter.formatToParts(date);
  const readPart = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '00';

  const dayKey = `${readPart('year')}-${readPart('month')}-${readPart('day')}`;
  const minutes = Number(readPart('hour')) * 60 + Number(readPart('minute'));

  return { dayKey, minutes };
};

export const isWithinBusinessHours = (
  slotStart: Date,
  slotEnd: Date,
  startHour = env.BUSINESS_HOUR_START,
  endHour = env.BUSINESS_HOUR_END,
): boolean => {
  if (slotEnd <= slotStart) {
    return false;
  }

  const startLocal = getLocalDayAndMinutes(slotStart);
  const endLocal = getLocalDayAndMinutes(slotEnd);

  // If slot ends exactly at midnight on the next day and endHour === 24, allow 24:00.
  const endMinutes =
    endLocal.dayKey !== startLocal.dayKey && endLocal.minutes === 0 && endHour === 24
      ? 24 * 60
      : endLocal.minutes;

  if (
    endLocal.dayKey !== startLocal.dayKey &&
    !(endLocal.minutes === 0 && endHour === 24)
  ) {
    return false;
  }

  return startLocal.minutes >= startHour * 60 && endMinutes <= endHour * 60;
};

export const formatTimeWindow = (slotStart: Date, slotEnd: Date): string => {
  const isSameLocalDay =
    dayKeyFormatter.format(slotStart) === dayKeyFormatter.format(slotEnd);

  if (isSameLocalDay) {
    return `${dateTimeFormatter.format(slotStart)} – ${timeOnlyFormatter.format(slotEnd)}`;
  }

  return `${dateTimeFormatter.format(slotStart)} – ${dateTimeFormatter.format(slotEnd)}`;
};

export interface CurrentDateTimeSnapshot {
  isoUtc: string;
  timeZone: string;
  localDate: string;
  localTime: string;
  weekday: string;
  localDateTime: string;
}

/** Returns current server date and time formatted in the configured application timezone. */
export const getCurrentDateTimeSnapshot = (
  now: Date = new Date(),
): CurrentDateTimeSnapshot => ({
  isoUtc: now.toISOString(),
  timeZone: env.APP_TIMEZONE,
  localDate: dayKeyFormatter.format(now),
  localTime: timeOnlyFormatter.format(now),
  weekday: weekdayFormatter.format(now),
  localDateTime: dateTimeFormatter.format(now),
});
