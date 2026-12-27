import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  lt,
  lte,
  ne,
  notExists,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { env } from '../../config/env.js';
import { db } from '../../db/index.js';
import {
  appointmentEvents,
  appointments,
  customers,
  employees,
  type Appointment,
  type AppointmentEvent,
  type AppointmentEventActor,
  type AppointmentEventType,
  type Employee,
  type Notification,
  type ServiceType,
} from '../../db/schema/index.js';
import { generateBookingCode, normalizeBookingCode } from '../../utils/bookingCode.js';
import { formatTimeWindow, isWithinBusinessHours } from '../../utils/date.js';
import {
  calculateDistanceKm,
  resolveCoordinates,
  type Coordinates,
} from '../../utils/geo.js';
import { logger } from '../../utils/logger.js';
import {
  recordAppointmentBooked,
  recordAppointmentCancelled,
  recordAppointmentRescheduled,
  recordAvailabilityMiss,
} from '../../utils/metrics.js';
import {
  buildPhoneMatchCandidates,
  normalizePhone,
  phonesMatch,
} from '../../utils/validation.js';
import {
  notifyAppointmentArrived,
  notifyAppointmentBooked,
  notifyAppointmentCancelled,
  notifyAppointmentCompleted,
  notifyAppointmentInProgress,
  notifyAppointmentRescheduled,
} from '../notifications/notification.service.js';
import { buildTrackingUrl } from '../notifications/notification.templates.js';
import type { AppointmentNotificationContext } from '../notifications/notification.types.js';
import type {
  AppointmentHistoryQueryInput,
  AvailabilityQueryInput,
  CreateAppointmentInput,
  OwnedAppointmentLookupInput,
  RescheduleAppointmentInput,
} from './appointment.schema.js';

const ACTIVE_APPOINTMENT_STATUSES = ['pending', 'confirmed', 'arrived', 'in_progress'] as const;
const MODIFIABLE_APPOINTMENT_STATUSES = ['pending', 'confirmed'] as const;
const ON_SITE_APPOINTMENT_STATUSES = ['arrived', 'in_progress'] as const;
const LOCATION_HISTORY_STATUSES = ['pending', 'confirmed', 'arrived', 'in_progress', 'completed'] as const;
const BUFFER_MS = env.APPOINTMENT_BUFFER_MINUTES * 60 * 1000;
const MAX_BOOKING_CODE_RETRIES = 5;

type DbExecutor = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

export type LocationSource =
  | 'employee_live_location'
  | 'last_appointment'
  | 'employee_base'
  | 'unknown';
export type SelectionStrategy = 'nearest_distance' | 'availability_fallback';

export interface AssignedEmployeeSummary {
  id: number;
  name: string;
  phone: string;
  serviceType: ServiceType;
}

export interface RankedAvailableEmployee extends AssignedEmployeeSummary {
  distanceKm: number | null;
  lastKnownAddress: string | null;
  locationSource: LocationSource;
  activeJobsOnDay: number;
}

export interface AssignmentDetails {
  selectionStrategy: SelectionStrategy;
  distanceKm: number | null;
  lastKnownAddress: string | null;
  locationSource: LocationSource;
}

export interface AppointmentWithEmployee extends Appointment {
  trackingUrl: string;
  employee: AssignedEmployeeSummary;
}

export interface AppointmentActorContext {
  actorType: AppointmentEventActor;
  actorUserId?: number | null;
  actorEmployeeId?: number | null;
  callerPhone?: string | null;
  reason?: string;
}

export interface AppointmentEventRecord extends AppointmentEvent {
  previousEmployeeName: string | null;
  newEmployeeName: string | null;
}

export interface TrackerTimelineStep {
  step: 'booked' | 'arrived' | 'in_progress' | 'completed';
  label: string;
  completed: boolean;
  current: boolean;
  timestamp: Date | null;
}

export interface AppointmentTrackerView {
  bookingCode: string;
  trackingToken: string;
  trackingUrl: string;
  status: Appointment['status'];
  serviceType: ServiceType;
  problem: string;
  address: string;
  arrivalWindow: string;
  slotStart: Date;
  slotEnd: Date;
  milestones: {
    bookedAt: Date;
    arrivedAt: Date | null;
    startedAt: Date | null;
    completedAt: Date | null;
  };
  timeline: TrackerTimelineStep[];
  technician: {
    name: string;
    phone: string;
    liveLocation: {
      latitude: number;
      longitude: number;
      updatedAt: Date | null;
    } | null;
  };
}

export interface SuggestedSlot {
  slotStart: Date;
  slotEnd: Date;
  arrivalWindow: string;
  availableCount: number;
  nearestEmployee: {
    id: number;
    name: string;
    distanceKm: number | null;
    locationSource: LocationSource;
  };
}

export interface AvailabilityResult {
  serviceType: ServiceType;
  slotStart: Date;
  slotEnd: Date;
  bufferMinutes: number;
  available: boolean;
  availableCount: number;
  selectionStrategy: SelectionStrategy;
  availableEmployees: RankedAvailableEmployee[];
  suggestedSlots: SuggestedSlot[];
}

export type ResolveOwnedAppointmentResult =
  | { outcome: 'found'; appointment: AppointmentWithEmployee }
  | { outcome: 'not_found' }
  | { outcome: 'forbidden' }
  | { outcome: 'multiple_matches'; appointments: AppointmentWithEmployee[] };

export type BookAppointmentResult =
  | {
      outcome: 'booked';
      appointment: AppointmentWithEmployee;
      assignment: AssignmentDetails;
      notifications: Notification[];
    }
  | {
      outcome: 'idempotent_replay';
      appointment: AppointmentWithEmployee;
      notifications: Notification[];
    }
  | {
      outcome: 'customer_not_found';
    }
  | {
      outcome: 'no_availability';
      suggestedSlots: SuggestedSlot[];
    };

export type RescheduleAppointmentResult =
  | {
      outcome: 'rescheduled';
      appointment: AppointmentWithEmployee;
      assignment: AssignmentDetails;
      notifications: Notification[];
      reassigned: boolean;
    }
  | {
      outcome: 'unchanged';
      appointment: AppointmentWithEmployee;
    }
  | { outcome: 'not_found' }
  | { outcome: 'forbidden' }
  | { outcome: 'invalid_status'; appointment: AppointmentWithEmployee }
  | {
      outcome: 'no_availability';
      appointment: AppointmentWithEmployee;
      suggestedSlots: SuggestedSlot[];
    };

export type CancelAppointmentResult =
  | {
      outcome: 'cancelled';
      appointment: AppointmentWithEmployee;
      notifications: Notification[];
    }
  | { outcome: 'not_found' }
  | { outcome: 'forbidden' }
  | { outcome: 'already_cancelled'; appointment: AppointmentWithEmployee }
  | { outcome: 'cannot_cancel_in_progress'; appointment: AppointmentWithEmployee }
  | { outcome: 'cannot_cancel_completed'; appointment: AppointmentWithEmployee };

export type LifecycleTransitionResult =
  | {
      outcome: 'updated';
      appointment: AppointmentWithEmployee;
      notifications: Notification[];
    }
  | { outcome: 'not_found' }
  | { outcome: 'invalid_status'; appointment: AppointmentWithEmployee };

interface LastLocationRecord {
  address: string;
  latitude: number | null;
  longitude: number | null;
  slotEnd: Date;
}

const getUniqueViolationConstraint = (error: unknown): string | null => {
  if (!error || typeof error !== 'object') {
    return null;
  }

  const candidate = error as {
    code?: unknown;
    constraint?: unknown;
    constraint_name?: unknown;
    cause?: { code?: unknown; constraint?: unknown; constraint_name?: unknown };
  };

  const code = candidate.code ?? candidate.cause?.code;
  if (code !== '23505') {
    return null;
  }

  const constraint =
    candidate.constraint ??
    candidate.constraint_name ??
    candidate.cause?.constraint ??
    candidate.cause?.constraint_name;

  return typeof constraint === 'string' ? constraint : '';
};

const toEmployeeSummary = (
  employee: Pick<Employee, 'id' | 'name' | 'phone' | 'serviceType'>,
): AssignedEmployeeSummary => ({
  id: employee.id,
  name: employee.name,
  phone: employee.phone,
  serviceType: employee.serviceType,
});

const buildAppointmentWithEmployee = (
  appointment: Appointment,
  employee: Pick<Employee, 'id' | 'name' | 'phone' | 'serviceType'>,
): AppointmentWithEmployee => ({
  ...appointment,
  trackingUrl: buildTrackingUrl(appointment.trackingToken),
  employee: toEmployeeSummary(employee),
});

const getUtcDayBounds = (date: Date) => {
  const dayStart = new Date(date);
  dayStart.setUTCHours(0, 0, 0, 0);

  const dayEnd = new Date(dayStart);
  dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);

  return { dayStart, dayEnd };
};

const fetchLastAttendedLocations = async (
  executor: DbExecutor,
  employeeIds: number[],
  beforeSlotStart: Date,
  excludeAppointmentId?: number,
): Promise<Map<number, LastLocationRecord>> => {
  const locationMap = new Map<number, LastLocationRecord>();
  if (employeeIds.length === 0) {
    return locationMap;
  }

  const conditions: SQL[] = [
    inArray(appointments.employeeId, employeeIds),
    inArray(appointments.status, [...LOCATION_HISTORY_STATUSES]),
    lte(appointments.slotEnd, beforeSlotStart),
  ];

  if (excludeAppointmentId !== undefined) {
    conditions.push(ne(appointments.id, excludeAppointmentId));
  }

  // DISTINCT ON picks each employee's single most recent appointment before slotStart (no N+1).
  const latestRows = await executor
    .selectDistinctOn([appointments.employeeId], {
      employeeId: appointments.employeeId,
      address: appointments.address,
      latitude: appointments.latitude,
      longitude: appointments.longitude,
      slotEnd: appointments.slotEnd,
    })
    .from(appointments)
    .where(and(...conditions))
    .orderBy(appointments.employeeId, desc(appointments.slotEnd), desc(appointments.id));

  for (const row of latestRows) {
    locationMap.set(row.employeeId, {
      address: row.address,
      latitude: row.latitude,
      longitude: row.longitude,
      slotEnd: row.slotEnd,
    });
  }

  return locationMap;
};

interface FindAvailableOptions {
  excludeAppointmentId?: number;
  preferredEmployeeId?: number;
  targetCoordinates: Coordinates | null;
}

interface RankedCandidate {
  employee: Employee;
  ranked: RankedAvailableEmployee;
}

const compareRankedCandidates = (a: RankedCandidate, b: RankedCandidate): number => {
  const aHasDistance = a.ranked.distanceKm !== null;
  const bHasDistance = b.ranked.distanceKm !== null;

  // Employees with a known distance always rank ahead of employees without location data.
  if (aHasDistance && !bHasDistance) {
    return -1;
  }
  if (!aHasDistance && bHasDistance) {
    return 1;
  }

  if (aHasDistance && bHasDistance && a.ranked.distanceKm !== b.ranked.distanceKm) {
    return a.ranked.distanceKm! - b.ranked.distanceKm!;
  }

  // Tie-breakers: fewest active jobs on that day, then lowest employee ID.
  if (a.ranked.activeJobsOnDay !== b.ranked.activeJobsOnDay) {
    return a.ranked.activeJobsOnDay - b.ranked.activeJobsOnDay;
  }

  return a.employee.id - b.employee.id;
};

const toRankedCandidate = (
  employee: Employee,
  activeJobsOnDay: number,
  lastAppointmentLocation: LastLocationRecord | undefined,
  targetCoordinates: Coordinates | null,
): RankedCandidate => {
  let locationSource: LocationSource = 'unknown';
  let lastKnownAddress: string | null = null;
  let sourceCoords: Coordinates | null = null;

  const hasLiveCoords =
    employee.lastLatitude !== null && employee.lastLongitude !== null;
  const isLivePingNewerThanAppointment =
    hasLiveCoords &&
    employee.lastLocationUpdatedAt !== null &&
    (!lastAppointmentLocation ||
      employee.lastLocationUpdatedAt >= lastAppointmentLocation.slotEnd);

  if (isLivePingNewerThanAppointment) {
    locationSource = 'employee_live_location';
    lastKnownAddress = employee.lastAddress;
    sourceCoords = {
      latitude: employee.lastLatitude!,
      longitude: employee.lastLongitude!,
    };
  } else if (lastAppointmentLocation) {
    locationSource = 'last_appointment';
    lastKnownAddress = lastAppointmentLocation.address;
    if (
      lastAppointmentLocation.latitude !== null &&
      lastAppointmentLocation.longitude !== null
    ) {
      sourceCoords = {
        latitude: lastAppointmentLocation.latitude,
        longitude: lastAppointmentLocation.longitude,
      };
    }
  } else if (employee.lastAddress || hasLiveCoords) {
    locationSource = 'employee_base';
    lastKnownAddress = employee.lastAddress;
    if (hasLiveCoords) {
      sourceCoords = {
        latitude: employee.lastLatitude!,
        longitude: employee.lastLongitude!,
      };
    }
  }

  const distanceKm =
    targetCoordinates && sourceCoords
      ? calculateDistanceKm(sourceCoords, targetCoordinates)
      : null;

  return {
    employee,
    ranked: {
      ...toEmployeeSummary(employee),
      distanceKm,
      lastKnownAddress,
      locationSource,
      activeJobsOnDay,
    },
  };
};

const SUGGESTION_HORIZON_HOURS = 48;

const doesBookingConflict = (
  booking: Pick<Appointment, 'status' | 'slotStart' | 'slotEnd'>,
  bufferedStart: Date,
  bufferedEnd: Date,
): boolean => {
  if (booking.status === 'arrived' || booking.status === 'in_progress') {
    return booking.slotStart < bufferedEnd;
  }

  return booking.slotStart < bufferedEnd && booking.slotEnd > bufferedStart;
};

const findAlternativeSlots = async (
  serviceType: ServiceType,
  requestedStart: Date,
  requestedEnd: Date,
  options: {
    targetCoordinates: Coordinates | null;
    excludeAppointmentId?: number;
  },
): Promise<SuggestedSlot[]> => {
  const activeEmployees = await db
    .select()
    .from(employees)
    .where(and(eq(employees.serviceType, serviceType), eq(employees.isActive, true)))
    .orderBy(asc(employees.id));

  if (activeEmployees.length === 0) {
    return [];
  }

  const employeeIds = activeEmployees.map((emp) => emp.id);
  const durationMs = requestedEnd.getTime() - requestedStart.getTime();
  const stepMs = env.SLOT_SUGGESTION_STEP_MINUTES * 60 * 1000;
  const horizonEnd = new Date(
    requestedStart.getTime() + SUGGESTION_HORIZON_HOURS * 60 * 60 * 1000,
  );
  const horizonBufferedStart = new Date(requestedStart.getTime() - BUFFER_MS);
  const horizonBufferedEnd = new Date(horizonEnd.getTime() + durationMs + BUFFER_MS);

  const bookingConditions: SQL[] = [
    inArray(appointments.employeeId, employeeIds),
    inArray(appointments.status, [...ACTIVE_APPOINTMENT_STATUSES]),
    lt(appointments.slotStart, horizonBufferedEnd),
    or(
      inArray(appointments.status, [...ON_SITE_APPOINTMENT_STATUSES]),
      gt(appointments.slotEnd, horizonBufferedStart),
    )!,
  ];

  if (options.excludeAppointmentId !== undefined) {
    bookingConditions.push(ne(appointments.id, options.excludeAppointmentId));
  }

  const [horizonBookings, initialLastLocations] = await Promise.all([
    db
      .select({
        employeeId: appointments.employeeId,
        status: appointments.status,
        slotStart: appointments.slotStart,
        slotEnd: appointments.slotEnd,
        address: appointments.address,
        latitude: appointments.latitude,
        longitude: appointments.longitude,
      })
      .from(appointments)
      .where(and(...bookingConditions))
      .orderBy(asc(appointments.slotEnd)),
    fetchLastAttendedLocations(
      db,
      employeeIds,
      requestedStart,
      options.excludeAppointmentId,
    ),
  ]);

  const bookingsByEmployee = new Map<number, typeof horizonBookings>();
  for (const booking of horizonBookings) {
    const list = bookingsByEmployee.get(booking.employeeId) ?? [];
    list.push(booking);
    bookingsByEmployee.set(booking.employeeId, list);
  }

  const suggestions: SuggestedSlot[] = [];
  const earliestCandidateMs = Math.max(requestedStart.getTime() + stepMs, Date.now() + 60_000);

  for (
    let candidateStartMs = earliestCandidateMs;
    candidateStartMs <= horizonEnd.getTime() && suggestions.length < env.MAX_SUGGESTED_SLOTS;
    candidateStartMs += stepMs
  ) {
    const candidateStart = new Date(candidateStartMs);
    const candidateEnd = new Date(candidateStartMs + durationMs);

    if (!isWithinBusinessHours(candidateStart, candidateEnd)) {
      continue;
    }

    const bufferedStart = new Date(candidateStartMs - BUFFER_MS);
    const bufferedEnd = new Date(candidateEnd.getTime() + BUFFER_MS);
    const { dayStart, dayEnd } = getUtcDayBounds(candidateStart);

    const freeCandidates: RankedCandidate[] = [];

    for (const employee of activeEmployees) {
      const empBookings = bookingsByEmployee.get(employee.id) ?? [];
      const hasConflict = empBookings.some((booking) =>
        doesBookingConflict(booking, bufferedStart, bufferedEnd),
      );

      if (hasConflict) {
        continue;
      }

      const activeJobsOnDay = empBookings.filter(
        (booking) => booking.slotStart >= dayStart && booking.slotStart < dayEnd,
      ).length;

      let latestLocation = initialLastLocations.get(employee.id);
      for (const booking of empBookings) {
        if (
          booking.slotEnd <= candidateStart &&
          (!latestLocation || booking.slotEnd >= latestLocation.slotEnd)
        ) {
          latestLocation = {
            address: booking.address,
            latitude: booking.latitude,
            longitude: booking.longitude,
            slotEnd: booking.slotEnd,
          };
        }
      }

      freeCandidates.push(
        toRankedCandidate(
          employee,
          activeJobsOnDay,
          latestLocation,
          options.targetCoordinates,
        ),
      );
    }

    if (freeCandidates.length === 0) {
      continue;
    }

    freeCandidates.sort(compareRankedCandidates);
    const best = freeCandidates[0];

    suggestions.push({
      slotStart: candidateStart,
      slotEnd: candidateEnd,
      arrivalWindow: formatTimeWindow(candidateStart, candidateEnd),
      availableCount: freeCandidates.length,
      nearestEmployee: {
        id: best.employee.id,
        name: best.employee.name,
        distanceKm: best.ranked.distanceKm,
        locationSource: best.ranked.locationSource,
      },
    });
  }

  return suggestions;
};

const rankAvailableEmployees = async (
  executor: DbExecutor,
  serviceType: ServiceType,
  slotStart: Date,
  slotEnd: Date,
  options: FindAvailableOptions,
): Promise<{
  candidates: RankedCandidate[];
  selectionStrategy: SelectionStrategy;
}> => {
  const { dayStart, dayEnd } = getUtcDayBounds(slotStart);
  const bufferedStart = new Date(slotStart.getTime() - BUFFER_MS);
  const bufferedEnd = new Date(slotEnd.getTime() + BUFFER_MS);

  // Conflict if buffered windows overlap OR the employee has an arrived/in_progress job running long.
  const conflictCondition = or(
    and(
      inArray(appointments.status, [...ACTIVE_APPOINTMENT_STATUSES]),
      lt(appointments.slotStart, bufferedEnd),
      gt(appointments.slotEnd, bufferedStart),
    ),
    and(
      inArray(appointments.status, [...ON_SITE_APPOINTMENT_STATUSES]),
      lt(appointments.slotStart, bufferedEnd),
    ),
  );

  const overlapConditions: SQL[] = [
    eq(appointments.employeeId, employees.id),
    conflictCondition!,
  ];

  if (options.excludeAppointmentId !== undefined) {
    overlapConditions.push(ne(appointments.id, options.excludeAppointmentId));
  }

  const overlappingBooking = executor
    .select({ id: appointments.id })
    .from(appointments)
    .where(and(...overlapConditions));

  const employeeConditions: SQL[] = [
    eq(employees.serviceType, serviceType),
    eq(employees.isActive, true),
    notExists(overlappingBooking),
  ];

  if (options.preferredEmployeeId !== undefined) {
    employeeConditions.push(eq(employees.id, options.preferredEmployeeId));
  }

  const activeJobsForDay = sql<number>`(
    SELECT COUNT(*)::int
    FROM ${appointments} AS day_booking
    WHERE day_booking.employee_id = ${employees.id}
      AND day_booking.status IN ('pending', 'confirmed', 'arrived', 'in_progress')
      AND day_booking.slot_start >= ${dayStart.toISOString()}::timestamptz
      AND day_booking.slot_start < ${dayEnd.toISOString()}::timestamptz
  )`;

  const freeRows = await executor
    .select({
      employee: employees,
      activeJobsOnDay: activeJobsForDay,
    })
    .from(employees)
    .where(and(...employeeConditions))
    .orderBy(asc(activeJobsForDay), asc(employees.id));

  if (freeRows.length === 0) {
    return { candidates: [], selectionStrategy: 'availability_fallback' };
  }

  const lastLocations = await fetchLastAttendedLocations(
    executor,
    freeRows.map((row) => row.employee.id),
    slotStart,
    options.excludeAppointmentId,
  );

  const candidates: RankedCandidate[] = freeRows.map(({ employee, activeJobsOnDay }) =>
    toRankedCandidate(
      employee,
      activeJobsOnDay,
      lastLocations.get(employee.id),
      options.targetCoordinates,
    ),
  );

  candidates.sort(compareRankedCandidates);

  const hasAnyDistanceMatch = candidates.some(
    (candidate) => candidate.ranked.distanceKm !== null,
  );

  return {
    candidates,
    selectionStrategy: hasAnyDistanceMatch ? 'nearest_distance' : 'availability_fallback',
  };
};

const recordAppointmentEvent = async (
  executor: DbExecutor,
  input: {
    appointmentId: number;
    bookingCode: string;
    eventType: AppointmentEventType;
    actor?: AppointmentActorContext;
    fallbackCallerPhone?: string | null;
    previousStatus?: Appointment['status'] | null;
    newStatus: Appointment['status'];
    previousSlotStart?: Date | null;
    previousSlotEnd?: Date | null;
    newSlotStart: Date;
    newSlotEnd: Date;
    previousEmployeeId?: number | null;
    newEmployeeId?: number | null;
    metadata?: Record<string, unknown>;
  },
): Promise<void> => {
  await executor.insert(appointmentEvents).values({
    appointmentId: input.appointmentId,
    bookingCode: input.bookingCode,
    eventType: input.eventType,
    actorType: input.actor?.actorType ?? 'system',
    actorUserId: input.actor?.actorUserId ?? null,
    actorEmployeeId: input.actor?.actorEmployeeId ?? null,
    callerPhone: input.actor?.callerPhone ?? input.fallbackCallerPhone ?? null,
    previousStatus: input.previousStatus ?? null,
    newStatus: input.newStatus,
    previousSlotStart: input.previousSlotStart ?? null,
    previousSlotEnd: input.previousSlotEnd ?? null,
    newSlotStart: input.newSlotStart,
    newSlotEnd: input.newSlotEnd,
    previousEmployeeId: input.previousEmployeeId ?? null,
    newEmployeeId: input.newEmployeeId ?? null,
    reason: input.actor?.reason ?? null,
    metadata: input.metadata ?? null,
  });
};

const fetchAppointmentWithEmployee = async (
  executor: DbExecutor,
  whereCondition: SQL,
): Promise<AppointmentWithEmployee | null> => {
  const [row] = await executor
    .select({
      appointment: appointments,
      employee: {
        id: employees.id,
        name: employees.name,
        phone: employees.phone,
        serviceType: employees.serviceType,
      },
    })
    .from(appointments)
    .innerJoin(employees, eq(appointments.employeeId, employees.id))
    .where(whereCondition)
    .limit(1);

  return row ? buildAppointmentWithEmployee(row.appointment, row.employee) : null;
};

const resolveNotificationContext = async (
  appointment: AppointmentWithEmployee,
): Promise<AppointmentNotificationContext> => {
  const [employeeRow] = await db
    .select({ pushToken: employees.pushToken })
    .from(employees)
    .where(eq(employees.id, appointment.employeeId))
    .limit(1);

  return {
    appointmentId: appointment.id,
    bookingCode: appointment.bookingCode,
    trackingToken: appointment.trackingToken,
    customerName: appointment.customerName,
    customerPhone: appointment.customerPhone,
    customerEmail: appointment.customerEmail,
    address: appointment.address,
    problem: appointment.problem,
    serviceType: appointment.serviceType,
    slotStart: appointment.slotStart,
    slotEnd: appointment.slotEnd,
    employeeName: appointment.employee.name,
    employeePhone: appointment.employee.phone,
    employeePushToken: employeeRow?.pushToken ?? null,
  };
};

export const checkAvailability = async (
  input: AvailabilityQueryInput,
): Promise<AvailabilityResult> => {
  const { serviceType, slotStart, slotEnd, address, latitude, longitude } = input;
  const targetCoordinates = await resolveCoordinates(address, latitude, longitude);

  const { candidates, selectionStrategy } = await rankAvailableEmployees(
    db,
    serviceType,
    slotStart,
    slotEnd,
    { targetCoordinates },
  );

  const available = candidates.length > 0;
  const suggestedSlots = available
    ? []
    : await findAlternativeSlots(serviceType, slotStart, slotEnd, {
        targetCoordinates,
      });

  return {
    serviceType,
    slotStart,
    slotEnd,
    bufferMinutes: env.APPOINTMENT_BUFFER_MINUTES,
    available,
    availableCount: candidates.length,
    selectionStrategy,
    availableEmployees: candidates.map((candidate) => candidate.ranked),
    suggestedSlots,
  };
};

export const listAppointmentsByPhone = async (
  phone: string,
  activeOnly = true,
): Promise<AppointmentWithEmployee[]> => {
  const candidates = buildPhoneMatchCandidates(phone);
  if (candidates.length === 0) {
    return [];
  }

  const conditions: SQL[] = [inArray(appointments.customerPhone, candidates)];

  if (activeOnly) {
    conditions.push(inArray(appointments.status, [...ACTIVE_APPOINTMENT_STATUSES]));
  }

  const rows = await db
    .select({
      appointment: appointments,
      employee: {
        id: employees.id,
        name: employees.name,
        phone: employees.phone,
        serviceType: employees.serviceType,
      },
    })
    .from(appointments)
    .innerJoin(employees, eq(appointments.employeeId, employees.id))
    .where(and(...conditions))
    .orderBy(asc(appointments.slotStart), asc(appointments.id));

  return rows.map(({ appointment, employee }) =>
    buildAppointmentWithEmployee(appointment, employee),
  );
};

export const resolveOwnedAppointment = async (
  lookup: OwnedAppointmentLookupInput,
): Promise<ResolveOwnedAppointmentResult> => {
  const hasExplicitIdentifier =
    lookup.bookingCode !== undefined || lookup.appointmentId !== undefined;

  if (!hasExplicitIdentifier) {
    if (!lookup.customerPhone) {
      return { outcome: 'not_found' };
    }

    const activeBookings = await listAppointmentsByPhone(lookup.customerPhone, true);

    if (activeBookings.length === 0) {
      return { outcome: 'not_found' };
    }
    if (activeBookings.length === 1) {
      return { outcome: 'found', appointment: activeBookings[0] };
    }
    return { outcome: 'multiple_matches', appointments: activeBookings };
  }

  const matchConditions: SQL[] = [];
  if (lookup.bookingCode !== undefined) {
    matchConditions.push(eq(appointments.bookingCode, normalizeBookingCode(lookup.bookingCode)));
  }
  if (lookup.appointmentId !== undefined) {
    matchConditions.push(eq(appointments.id, lookup.appointmentId));
  }

  const matchedAppointment = await fetchAppointmentWithEmployee(db, and(...matchConditions)!);
  if (!matchedAppointment) {
    return { outcome: 'not_found' };
  }

  if (
    lookup.customerPhone !== undefined &&
    !phonesMatch(matchedAppointment.customerPhone, lookup.customerPhone)
  ) {
    logger.warn(
      {
        event: 'appointment.ownership_mismatch',
        appointmentId: matchedAppointment.id,
        bookingCode: matchedAppointment.bookingCode,
      },
      'Blocked appointment access due to phone number mismatch',
    );
    return { outcome: 'forbidden' };
  }

  if (lookup.customerName !== undefined) {
    const normalizedExpected = matchedAppointment.customerName.trim().toLowerCase();
    const normalizedProvided = lookup.customerName.trim().toLowerCase();
    if (
      !normalizedExpected.includes(normalizedProvided) &&
      !normalizedProvided.includes(normalizedExpected)
    ) {
      logger.warn(
        {
          event: 'appointment.ownership_name_mismatch',
          appointmentId: matchedAppointment.id,
          bookingCode: matchedAppointment.bookingCode,
        },
        'Blocked appointment access due to customer name mismatch',
      );
      return { outcome: 'forbidden' };
    }
  }

  return { outcome: 'found', appointment: matchedAppointment };
};

export const createAppointment = async (
  bookingRequest: CreateAppointmentInput,
  actor?: AppointmentActorContext,
): Promise<BookAppointmentResult> => {
  // Fast idempotency check before geocoding or acquiring a transaction lock.
  if (bookingRequest.idempotencyKey) {
    const existingByKey = await fetchAppointmentWithEmployee(
      db,
      eq(appointments.idempotencyKey, bookingRequest.idempotencyKey),
    );

    if (existingByKey) {
      logger.info(
        {
          event: 'appointment.idempotent_replay',
          appointmentId: existingByKey.id,
          bookingCode: existingByKey.bookingCode,
          idempotencyKey: bookingRequest.idempotencyKey,
        },
        'Returned existing appointment for duplicate idempotency key',
      );
      return {
        outcome: 'idempotent_replay',
        appointment: existingByKey,
        notifications: [],
      };
    }
  }

  if (bookingRequest.customerId !== undefined) {
    const [customer] = await db
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.id, bookingRequest.customerId))
      .limit(1);

    if (!customer) {
      return { outcome: 'customer_not_found' };
    }
  }

  // Geocode outside the DB transaction so external HTTP calls never hold advisory locks.
  const targetCoordinates = await resolveCoordinates(
    bookingRequest.address,
    bookingRequest.latitude,
    bookingRequest.longitude,
  );

  let txResult:
    | {
        kind: 'booked';
        appointment: AppointmentWithEmployee;
        assignment: AssignmentDetails;
      }
    | { kind: 'replay'; appointment: AppointmentWithEmployee }
    | { kind: 'no_availability' }
    | null = null;

  for (let attempt = 0; attempt < MAX_BOOKING_CODE_RETRIES; attempt += 1) {
    try {
      txResult = await db.transaction(async (tx) => {
        // Serialize slot checks and assignment per service type to prevent double-booking races.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${bookingRequest.serviceType}))`);

        if (bookingRequest.idempotencyKey) {
          const existingInTx = await fetchAppointmentWithEmployee(
            tx,
            eq(appointments.idempotencyKey, bookingRequest.idempotencyKey),
          );

          if (existingInTx) {
            return { kind: 'replay', appointment: existingInTx };
          }
        }

        const { candidates, selectionStrategy } = await rankAvailableEmployees(
          tx,
          bookingRequest.serviceType,
          bookingRequest.slotStart,
          bookingRequest.slotEnd,
          { targetCoordinates },
        );

        const bestMatch = candidates[0];
        if (!bestMatch) {
          return { kind: 'no_availability' };
        }

        const [createdAppointment] = await tx
          .insert(appointments)
          .values({
            bookingCode: generateBookingCode(),
            customerId: bookingRequest.customerId ?? null,
            employeeId: bestMatch.employee.id,
            serviceType: bookingRequest.serviceType,
            customerName: bookingRequest.customerName,
            customerPhone: bookingRequest.customerPhone,
            customerEmail: bookingRequest.customerEmail ?? null,
            address: bookingRequest.address,
            latitude: targetCoordinates?.latitude ?? null,
            longitude: targetCoordinates?.longitude ?? null,
            problem: bookingRequest.problem,
            slotStart: bookingRequest.slotStart,
            slotEnd: bookingRequest.slotEnd,
            status: 'confirmed',
            idempotencyKey: bookingRequest.idempotencyKey ?? null,
          })
          .returning();

        await recordAppointmentEvent(tx, {
          appointmentId: createdAppointment.id,
          bookingCode: createdAppointment.bookingCode,
          eventType: 'booked',
          actor,
          fallbackCallerPhone: createdAppointment.customerPhone,
          previousStatus: null,
          newStatus: createdAppointment.status,
          previousSlotStart: null,
          previousSlotEnd: null,
          newSlotStart: createdAppointment.slotStart,
          newSlotEnd: createdAppointment.slotEnd,
          previousEmployeeId: null,
          newEmployeeId: createdAppointment.employeeId,
          metadata: {
            selectionStrategy,
            distanceKm: bestMatch.ranked.distanceKm,
            locationSource: bestMatch.ranked.locationSource,
          },
        });

        return {
          kind: 'booked',
          appointment: buildAppointmentWithEmployee(createdAppointment, bestMatch.employee),
          assignment: {
            selectionStrategy,
            distanceKm: bestMatch.ranked.distanceKm,
            lastKnownAddress: bestMatch.ranked.lastKnownAddress,
            locationSource: bestMatch.ranked.locationSource,
          },
        };
      });
      break;
    } catch (error) {
      const violatedConstraint = getUniqueViolationConstraint(error);

      if (violatedConstraint === 'appointments_booking_code_unique' && attempt < MAX_BOOKING_CODE_RETRIES - 1) {
        continue;
      }

      if (bookingRequest.idempotencyKey && violatedConstraint === 'appointments_idempotency_key_idx') {
        const existingAfterRace = await fetchAppointmentWithEmployee(
          db,
          eq(appointments.idempotencyKey, bookingRequest.idempotencyKey),
        );

        if (existingAfterRace) {
          return {
            outcome: 'idempotent_replay',
            appointment: existingAfterRace,
            notifications: [],
          };
        }
      }

      throw error;
    }
  }

  if (!txResult) {
    throw new Error('Failed to generate a unique booking code');
  }

  if (txResult.kind === 'replay') {
    return {
      outcome: 'idempotent_replay',
      appointment: txResult.appointment,
      notifications: [],
    };
  }

  if (txResult.kind === 'no_availability') {
    recordAvailabilityMiss();
    logger.warn(
      {
        event: 'appointment.no_availability',
        serviceType: bookingRequest.serviceType,
        slotStart: bookingRequest.slotStart.toISOString(),
        slotEnd: bookingRequest.slotEnd.toISOString(),
      },
      'No available employee found for requested slot',
    );

    const suggestedSlots = await findAlternativeSlots(
      bookingRequest.serviceType,
      bookingRequest.slotStart,
      bookingRequest.slotEnd,
      { targetCoordinates },
    );

    return { outcome: 'no_availability', suggestedSlots };
  }

  const { appointment: booked, assignment } = txResult;
  recordAppointmentBooked();
  logger.info(
    {
      event: 'appointment.booked',
      appointmentId: booked.id,
      bookingCode: booked.bookingCode,
      employeeId: booked.employeeId,
      serviceType: booked.serviceType,
      selectionStrategy: assignment.selectionStrategy,
      distanceKm: assignment.distanceKm,
      locationSource: assignment.locationSource,
      slotStart: booked.slotStart.toISOString(),
      slotEnd: booked.slotEnd.toISOString(),
    },
    'Appointment booked and employee assigned',
  );

  // Dispatch customer + technician notifications outside the DB transaction.
  const notificationContext = await resolveNotificationContext(booked);
  const dispatchedNotifications = await notifyAppointmentBooked(notificationContext);

  return {
    outcome: 'booked',
    appointment: booked,
    assignment,
    notifications: dispatchedNotifications,
  };
};

export const listAppointments = async (
  scopedEmployeeId?: number,
): Promise<AppointmentWithEmployee[]> => {
  const query = db
    .select({
      appointment: appointments,
      employee: {
        id: employees.id,
        name: employees.name,
        phone: employees.phone,
        serviceType: employees.serviceType,
      },
    })
    .from(appointments)
    .innerJoin(employees, eq(appointments.employeeId, employees.id));

  const filteredQuery =
    scopedEmployeeId !== undefined
      ? query.where(eq(appointments.employeeId, scopedEmployeeId))
      : query;

  const rows = await filteredQuery.orderBy(desc(appointments.createdAt));

  return rows.map(({ appointment, employee }) =>
    buildAppointmentWithEmployee(appointment, employee),
  );
};

export const getAppointmentById = async (
  id: number,
): Promise<AppointmentWithEmployee | null> =>
  fetchAppointmentWithEmployee(db, eq(appointments.id, id));

export const rescheduleAppointment = async (
  id: number,
  input: RescheduleAppointmentInput,
  verifiedCustomerPhone?: string,
  actor?: AppointmentActorContext,
): Promise<RescheduleAppointmentResult> => {
  const { slotStart, slotEnd } = input;

  const preCheck = await getAppointmentById(id);
  if (!preCheck) {
    return { outcome: 'not_found' };
  }

  if (
    verifiedCustomerPhone !== undefined &&
    !phonesMatch(preCheck.customerPhone, verifiedCustomerPhone)
  ) {
    return { outcome: 'forbidden' };
  }

  // Resolve coordinates outside the transaction so external geocoding never holds locks.
  const targetCoordinates = await resolveCoordinates(
    preCheck.address,
    preCheck.latitude,
    preCheck.longitude,
  );

  const txResult = await db.transaction(async (tx) => {
    const existing = await fetchAppointmentWithEmployee(tx, eq(appointments.id, id));

    if (!existing) {
      return { kind: 'not_found' as const };
    }

    if (!MODIFIABLE_APPOINTMENT_STATUSES.includes(existing.status as 'pending' | 'confirmed')) {
      return { kind: 'invalid_status' as const, appointment: existing };
    }

    if (
      existing.slotStart.getTime() === slotStart.getTime() &&
      existing.slotEnd.getTime() === slotEnd.getTime()
    ) {
      return { kind: 'unchanged' as const, appointment: existing };
    }

    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${existing.serviceType}))`);

    const sameEmployeeResult = await rankAvailableEmployees(
      tx,
      existing.serviceType,
      slotStart,
      slotEnd,
      {
        excludeAppointmentId: id,
        preferredEmployeeId: existing.employeeId,
        targetCoordinates,
      },
    );

    let chosenCandidate = sameEmployeeResult.candidates[0];
    let selectionStrategy: SelectionStrategy = sameEmployeeResult.selectionStrategy;

    if (!chosenCandidate) {
      const nearestResult = await rankAvailableEmployees(
        tx,
        existing.serviceType,
        slotStart,
        slotEnd,
        {
          excludeAppointmentId: id,
          targetCoordinates,
        },
      );
      chosenCandidate = nearestResult.candidates[0];
      selectionStrategy = nearestResult.selectionStrategy;
    }

    if (!chosenCandidate) {
      return { kind: 'no_availability' as const, appointment: existing };
    }

    const [updatedAppointment] = await tx
      .update(appointments)
      .set({
        slotStart,
        slotEnd,
        employeeId: chosenCandidate.employee.id,
        latitude: existing.latitude ?? targetCoordinates?.latitude ?? null,
        longitude: existing.longitude ?? targetCoordinates?.longitude ?? null,
      })
      .where(
        and(
          eq(appointments.id, id),
          inArray(appointments.status, [...MODIFIABLE_APPOINTMENT_STATUSES]),
        ),
      )
      .returning();

    if (!updatedAppointment) {
      const latest = await fetchAppointmentWithEmployee(tx, eq(appointments.id, id));
      return latest
        ? { kind: 'invalid_status' as const, appointment: latest }
        : { kind: 'not_found' as const };
    }

    const reassigned = chosenCandidate.employee.id !== existing.employeeId;

    await recordAppointmentEvent(tx, {
      appointmentId: updatedAppointment.id,
      bookingCode: updatedAppointment.bookingCode,
      eventType: 'rescheduled',
      actor,
      fallbackCallerPhone: updatedAppointment.customerPhone,
      previousStatus: existing.status,
      newStatus: updatedAppointment.status,
      previousSlotStart: existing.slotStart,
      previousSlotEnd: existing.slotEnd,
      newSlotStart: updatedAppointment.slotStart,
      newSlotEnd: updatedAppointment.slotEnd,
      previousEmployeeId: existing.employeeId,
      newEmployeeId: updatedAppointment.employeeId,
      metadata: {
        reassigned,
        selectionStrategy,
        distanceKm: chosenCandidate.ranked.distanceKm,
        locationSource: chosenCandidate.ranked.locationSource,
      },
    });

    return {
      kind: 'rescheduled' as const,
      appointment: buildAppointmentWithEmployee(updatedAppointment, chosenCandidate.employee),
      assignment: {
        selectionStrategy,
        distanceKm: chosenCandidate.ranked.distanceKm,
        lastKnownAddress: chosenCandidate.ranked.lastKnownAddress,
        locationSource: chosenCandidate.ranked.locationSource,
      },
      previousSlotStart: existing.slotStart,
      previousSlotEnd: existing.slotEnd,
      previousEmployee: reassigned ? existing.employee : undefined,
      reassigned,
    };
  });

  switch (txResult.kind) {
    case 'not_found':
      return { outcome: 'not_found' };
    case 'invalid_status':
      return { outcome: 'invalid_status', appointment: txResult.appointment };
    case 'unchanged':
      return { outcome: 'unchanged', appointment: txResult.appointment };
    case 'no_availability': {
      recordAvailabilityMiss();
      logger.warn(
        {
          event: 'appointment.reschedule_no_availability',
          appointmentId: id,
          slotStart: slotStart.toISOString(),
          slotEnd: slotEnd.toISOString(),
        },
        'No available employee found for requested reschedule slot',
      );
      const suggestedSlots = await findAlternativeSlots(
        txResult.appointment.serviceType,
        slotStart,
        slotEnd,
        { targetCoordinates, excludeAppointmentId: id },
      );
      return {
        outcome: 'no_availability',
        appointment: txResult.appointment,
        suggestedSlots,
      };
    }
    case 'rescheduled': {
      recordAppointmentRescheduled();
      logger.info(
        {
          event: 'appointment.rescheduled',
          appointmentId: txResult.appointment.id,
          bookingCode: txResult.appointment.bookingCode,
          employeeId: txResult.appointment.employeeId,
          reassigned: txResult.reassigned,
          selectionStrategy: txResult.assignment.selectionStrategy,
          distanceKm: txResult.assignment.distanceKm,
          slotStart: txResult.appointment.slotStart.toISOString(),
          slotEnd: txResult.appointment.slotEnd.toISOString(),
        },
        'Appointment rescheduled',
      );

      const notificationContext = await resolveNotificationContext(txResult.appointment);
      let previousEmployee:
        | { name: string; phone: string; pushToken?: string | null }
        | undefined;

      if (txResult.previousEmployee) {
        const [prevRow] = await db
          .select({ pushToken: employees.pushToken })
          .from(employees)
          .where(eq(employees.id, txResult.previousEmployee.id))
          .limit(1);

        previousEmployee = {
          name: txResult.previousEmployee.name,
          phone: txResult.previousEmployee.phone,
          pushToken: prevRow?.pushToken ?? null,
        };
      }

      const dispatchedNotifications = await notifyAppointmentRescheduled({
        ...notificationContext,
        previousSlotStart: txResult.previousSlotStart,
        previousSlotEnd: txResult.previousSlotEnd,
        previousEmployee,
      });

      return {
        outcome: 'rescheduled',
        appointment: txResult.appointment,
        assignment: txResult.assignment,
        notifications: dispatchedNotifications,
        reassigned: txResult.reassigned,
      };
    }
  }
};

export const cancelAppointment = async (
  id: number,
  verifiedCustomerPhone?: string,
  actor?: AppointmentActorContext,
): Promise<CancelAppointmentResult> => {
  const existingRecord = await getAppointmentById(id);

  if (!existingRecord) {
    return { outcome: 'not_found' };
  }

  if (
    verifiedCustomerPhone !== undefined &&
    !phonesMatch(existingRecord.customerPhone, verifiedCustomerPhone)
  ) {
    return { outcome: 'forbidden' };
  }

  const txOutcome = await db.transaction(async (tx) => {
    const [updatedAppointment] = await tx
      .update(appointments)
      .set({ status: 'cancelled' })
      .where(
        and(
          eq(appointments.id, id),
          inArray(appointments.status, [...MODIFIABLE_APPOINTMENT_STATUSES]),
        ),
      )
      .returning();

    const latestRecord = await fetchAppointmentWithEmployee(tx, eq(appointments.id, id));
    if (!latestRecord) {
      return { kind: 'not_found' as const };
    }

    if (!updatedAppointment) {
      return { kind: 'not_updated' as const, appointment: latestRecord };
    }

    await recordAppointmentEvent(tx, {
      appointmentId: latestRecord.id,
      bookingCode: latestRecord.bookingCode,
      eventType: 'cancelled',
      actor,
      fallbackCallerPhone: latestRecord.customerPhone,
      previousStatus: existingRecord.status,
      newStatus: latestRecord.status,
      previousSlotStart: existingRecord.slotStart,
      previousSlotEnd: existingRecord.slotEnd,
      newSlotStart: latestRecord.slotStart,
      newSlotEnd: latestRecord.slotEnd,
      previousEmployeeId: existingRecord.employeeId,
      newEmployeeId: latestRecord.employeeId,
    });

    return { kind: 'cancelled' as const, appointment: latestRecord };
  });

  if (txOutcome.kind === 'not_found') {
    return { outcome: 'not_found' };
  }

  const latestRecord = txOutcome.appointment;
  if (txOutcome.kind === 'not_updated') {
    if (latestRecord.status === 'cancelled') {
      return { outcome: 'already_cancelled', appointment: latestRecord };
    }
    if (latestRecord.status === 'arrived' || latestRecord.status === 'in_progress') {
      return { outcome: 'cannot_cancel_in_progress', appointment: latestRecord };
    }
    return { outcome: 'cannot_cancel_completed', appointment: latestRecord };
  }

  recordAppointmentCancelled();
  logger.info(
    {
      event: 'appointment.cancelled',
      appointmentId: latestRecord.id,
      bookingCode: latestRecord.bookingCode,
      employeeId: latestRecord.employeeId,
      serviceType: latestRecord.serviceType,
    },
    'Appointment cancelled and slot released',
  );

  const notificationContext = await resolveNotificationContext(latestRecord);
  const dispatchedNotifications = await notifyAppointmentCancelled(notificationContext);

  return {
    outcome: 'cancelled',
    appointment: latestRecord,
    notifications: dispatchedNotifications,
  };
};

const transitionAppointmentStatus = async ({
  id,
  scopedEmployeeId,
  allowedCurrentStatuses,
  eventType,
  buildValues,
  eventName,
  logMessage,
  actor,
  notify,
}: {
  id: number;
  scopedEmployeeId?: number;
  allowedCurrentStatuses: readonly Appointment['status'][];
  eventType: AppointmentEventType;
  buildValues: (now: Date) => Record<string, unknown>;
  eventName: string;
  logMessage: string;
  actor?: AppointmentActorContext;
  notify: (context: AppointmentNotificationContext) => Promise<Notification[]>;
}): Promise<LifecycleTransitionResult | { outcome: 'forbidden' }> => {
  const txOutcome = await db.transaction(async (tx) => {
    const existing = await fetchAppointmentWithEmployee(tx, eq(appointments.id, id));
    if (!existing) {
      return { kind: 'not_found' as const };
    }

    if (scopedEmployeeId !== undefined && existing.employeeId !== scopedEmployeeId) {
      return { kind: 'forbidden' as const };
    }

    const now = new Date();
    const [updated] = await tx
      .update(appointments)
      .set(buildValues(now))
      .where(
        and(
          eq(appointments.id, id),
          inArray(appointments.status, [...allowedCurrentStatuses]),
        ),
      )
      .returning();

    const latest = await fetchAppointmentWithEmployee(tx, eq(appointments.id, id));
    if (!latest) {
      return { kind: 'not_found' as const };
    }
    if (!updated) {
      return { kind: 'invalid_status' as const, appointment: latest };
    }

    await recordAppointmentEvent(tx, {
      appointmentId: latest.id,
      bookingCode: latest.bookingCode,
      eventType,
      actor,
      fallbackCallerPhone: latest.customerPhone,
      previousStatus: existing.status,
      newStatus: latest.status,
      previousSlotStart: existing.slotStart,
      previousSlotEnd: existing.slotEnd,
      newSlotStart: latest.slotStart,
      newSlotEnd: latest.slotEnd,
      previousEmployeeId: existing.employeeId,
      newEmployeeId: latest.employeeId,
    });

    return { kind: 'updated' as const, appointment: latest };
  });

  if (txOutcome.kind === 'not_found') {
    return { outcome: 'not_found' };
  }
  if (txOutcome.kind === 'forbidden') {
    return { outcome: 'forbidden' };
  }
  if (txOutcome.kind === 'invalid_status') {
    return { outcome: 'invalid_status', appointment: txOutcome.appointment };
  }

  const latest = txOutcome.appointment;

  logger.info(
    {
      event: eventName,
      appointmentId: latest.id,
      bookingCode: latest.bookingCode,
      employeeId: latest.employeeId,
      status: latest.status,
    },
    logMessage,
  );

  const notificationContext = await resolveNotificationContext(latest);
  const dispatchedNotifications = await notify(notificationContext);

  return {
    outcome: 'updated',
    appointment: latest,
    notifications: dispatchedNotifications,
  };
};

export const arriveAppointment = async (
  id: number,
  scopedEmployeeId?: number,
  startWork = false,
  actor?: AppointmentActorContext,
): Promise<LifecycleTransitionResult | { outcome: 'forbidden' }> =>
  transitionAppointmentStatus({
    id,
    scopedEmployeeId,
    allowedCurrentStatuses: MODIFIABLE_APPOINTMENT_STATUSES,
    eventType: startWork ? 'in_progress' : 'arrived',
    buildValues: (now) => ({
      status: startWork ? 'in_progress' : 'arrived',
      arrivedAt: now,
      ...(startWork ? { startedAt: now } : {}),
    }),
    eventName: startWork ? 'appointment.arrived_and_started' : 'appointment.arrived',
    logMessage: startWork
      ? 'Technician marked arrived and started appointment'
      : 'Technician marked as arrived at customer location',
    actor,
    notify: (context) => notifyAppointmentArrived(context, startWork),
  });

export const startAppointment = async (
  id: number,
  scopedEmployeeId?: number,
  actor?: AppointmentActorContext,
): Promise<LifecycleTransitionResult | { outcome: 'forbidden' }> =>
  transitionAppointmentStatus({
    id,
    scopedEmployeeId,
    allowedCurrentStatuses: ['pending', 'confirmed', 'arrived'],
    eventType: 'in_progress',
    buildValues: (now) => ({
      status: 'in_progress',
      arrivedAt: sql`COALESCE(${appointments.arrivedAt}, ${now.toISOString()}::timestamptz)`,
      startedAt: now,
    }),
    eventName: 'appointment.started',
    logMessage: 'Technician started appointment',
    actor,
    notify: notifyAppointmentInProgress,
  });

export const completeAppointment = async (
  id: number,
  scopedEmployeeId?: number,
  actor?: AppointmentActorContext,
): Promise<LifecycleTransitionResult | { outcome: 'forbidden' }> =>
  transitionAppointmentStatus({
    id,
    scopedEmployeeId,
    allowedCurrentStatuses: ACTIVE_APPOINTMENT_STATUSES,
    eventType: 'completed',
    buildValues: (now) => ({
      status: 'completed',
      arrivedAt: sql`COALESCE(${appointments.arrivedAt}, ${now.toISOString()}::timestamptz)`,
      startedAt: sql`COALESCE(${appointments.startedAt}, ${now.toISOString()}::timestamptz)`,
      completedAt: now,
    }),
    eventName: 'appointment.completed',
    logMessage: 'Technician completed appointment',
    actor,
    notify: notifyAppointmentCompleted,
  });

const queryAppointmentEvents = async (
  conditions: SQL[],
  order: 'asc' | 'desc',
  limit?: number,
): Promise<AppointmentEventRecord[]> => {
  const prevEmp = alias(employees, 'prev_emp');
  const nextEmp = alias(employees, 'next_emp');

  const baseQuery = db
    .select({
      event: appointmentEvents,
      previousEmployeeName: prevEmp.name,
      newEmployeeName: nextEmp.name,
    })
    .from(appointmentEvents)
    .leftJoin(prevEmp, eq(appointmentEvents.previousEmployeeId, prevEmp.id))
    .leftJoin(nextEmp, eq(appointmentEvents.newEmployeeId, nextEmp.id));

  const filtered =
    conditions.length > 0 ? baseQuery.where(and(...conditions)) : baseQuery;

  const ordered =
    order === 'asc'
      ? filtered.orderBy(asc(appointmentEvents.createdAt), asc(appointmentEvents.id))
      : filtered.orderBy(desc(appointmentEvents.createdAt), desc(appointmentEvents.id));

  const rows = limit !== undefined ? await ordered.limit(limit) : await ordered;

  return rows.map((row) => ({
    ...row.event,
    previousEmployeeName: row.previousEmployeeName ?? null,
    newEmployeeName: row.newEmployeeName ?? null,
  }));
};

export const listAppointmentHistory = async (
  appointmentId: number,
): Promise<AppointmentEventRecord[]> =>
  queryAppointmentEvents([eq(appointmentEvents.appointmentId, appointmentId)], 'asc');

export const listAdminAppointmentHistory = async (
  filters: AppointmentHistoryQueryInput,
): Promise<AppointmentEventRecord[]> => {
  const conditions: SQL[] = [];

  if (filters.appointmentId !== undefined) {
    conditions.push(eq(appointmentEvents.appointmentId, filters.appointmentId));
  }
  if (filters.bookingCode !== undefined) {
    conditions.push(eq(appointmentEvents.bookingCode, filters.bookingCode));
  }
  if (filters.eventType !== undefined) {
    conditions.push(eq(appointmentEvents.eventType, filters.eventType));
  }
  if (filters.callerPhone !== undefined) {
    const candidates = buildPhoneMatchCandidates(filters.callerPhone);
    conditions.push(
      candidates.length > 0
        ? inArray(appointmentEvents.callerPhone, candidates)
        : eq(appointmentEvents.callerPhone, normalizePhone(filters.callerPhone)),
    );
  }

  return queryAppointmentEvents(conditions, 'desc', filters.limit);
};

export const getAppointmentTrackerByToken = async (
  trackingToken: string,
): Promise<AppointmentTrackerView | null> => {
  const [row] = await db
    .select({
      appointment: appointments,
      employee: {
        name: employees.name,
        phone: employees.phone,
        lastLatitude: employees.lastLatitude,
        lastLongitude: employees.lastLongitude,
        lastLocationUpdatedAt: employees.lastLocationUpdatedAt,
      },
    })
    .from(appointments)
    .innerJoin(employees, eq(appointments.employeeId, employees.id))
    .where(eq(appointments.trackingToken, trackingToken))
    .limit(1);

  if (!row) {
    return null;
  }

  const { appointment, employee } = row;
  const status = appointment.status;
  const hasArrived =
    status === 'arrived' ||
    status === 'in_progress' ||
    status === 'completed' ||
    appointment.arrivedAt !== null;
  const hasStarted =
    status === 'in_progress' ||
    status === 'completed' ||
    appointment.startedAt !== null;
  const isCompleted = status === 'completed';

  const hasLiveLocation =
    employee.lastLatitude !== null && employee.lastLongitude !== null;

  return {
    bookingCode: appointment.bookingCode,
    trackingToken: appointment.trackingToken,
    trackingUrl: buildTrackingUrl(appointment.trackingToken),
    status,
    serviceType: appointment.serviceType,
    problem: appointment.problem,
    address: appointment.address,
    arrivalWindow: formatTimeWindow(appointment.slotStart, appointment.slotEnd),
    slotStart: appointment.slotStart,
    slotEnd: appointment.slotEnd,
    milestones: {
      bookedAt: appointment.createdAt,
      arrivedAt: appointment.arrivedAt,
      startedAt: appointment.startedAt,
      completedAt: appointment.completedAt,
    },
    timeline: [
      {
        step: 'booked',
        label: 'Booked & Technician Assigned',
        completed: status !== 'cancelled',
        current: status === 'pending' || status === 'confirmed',
        timestamp: appointment.createdAt,
      },
      {
        step: 'arrived',
        label: 'Technician Arrived',
        completed: hasArrived,
        current: status === 'arrived',
        timestamp: appointment.arrivedAt,
      },
      {
        step: 'in_progress',
        label: 'Work In Progress',
        completed: hasStarted,
        current: status === 'in_progress',
        timestamp: appointment.startedAt,
      },
      {
        step: 'completed',
        label: 'Task Completed',
        completed: isCompleted,
        current: isCompleted,
        timestamp: appointment.completedAt,
      },
    ],
    technician: {
      name: employee.name,
      phone: employee.phone,
      liveLocation: hasLiveLocation
        ? {
            latitude: employee.lastLatitude!,
            longitude: employee.lastLongitude!,
            updatedAt: employee.lastLocationUpdatedAt,
          }
        : null,
    },
  };
};
