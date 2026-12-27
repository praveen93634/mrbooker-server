import { and, asc, eq, type SQL } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { appointments, employees, users, type Employee } from '../../db/schema/index.js';
import { resolveCoordinates } from '../../utils/geo.js';
import { logger } from '../../utils/logger.js';
import { hashPassword } from '../auth/password.service.js';
import { getRoleByName } from '../rbac/rbac.service.js';
import type {
  CreateEmployeeInput,
  ListEmployeesFilter,
  UpdateEmployeeLocationInput,
  UpdateEmployeePushTokenInput,
} from './employee.schema.js';

export type CreateEmployeeResult =
  | { outcome: 'created'; employee: Employee; accountCreated: boolean }
  | { outcome: 'email_conflict' };

export type DeleteEmployeeResult =
  | { outcome: 'deleted'; employee: Employee }
  | { outcome: 'deactivated'; employee: Employee }
  | { outcome: 'not_found' };

const isUniqueViolation = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const candidate = error as { code?: unknown; cause?: { code?: unknown } };
  return candidate.code === '23505' || candidate.cause?.code === '23505';
};

export const createEmployee = async (
  employeeData: CreateEmployeeInput,
): Promise<CreateEmployeeResult> => {
  const resolvedCoords = await resolveCoordinates(
    employeeData.lastAddress,
    employeeData.lastLatitude,
    employeeData.lastLongitude,
  );

  if (employeeData.email) {
    const [existingEmployeeWithEmail] = await db
      .select({ id: employees.id })
      .from(employees)
      .where(eq(employees.email, employeeData.email))
      .limit(1);

    const [existingUserWithEmail] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, employeeData.email))
      .limit(1);

    if (existingEmployeeWithEmail || existingUserWithEmail) {
      return { outcome: 'email_conflict' };
    }
  }

  const passwordHash = employeeData.password
    ? await hashPassword(employeeData.password)
    : null;

  try {
    const createdResult = await db.transaction(async (tx) => {
      const [createdEmployee] = await tx
        .insert(employees)
        .values({
          name: employeeData.name,
          phone: employeeData.phone,
          email: employeeData.email ?? null,
          serviceType: employeeData.serviceType,
          isActive: employeeData.isActive,
          lastAddress: employeeData.lastAddress ?? null,
          lastLatitude: resolvedCoords?.latitude ?? null,
          lastLongitude: resolvedCoords?.longitude ?? null,
          lastLocationUpdatedAt: resolvedCoords ? new Date() : null,
        })
        .returning();

      let accountCreated = false;

      if (employeeData.email && passwordHash) {
        const employeeRole = await getRoleByName('employee');
        if (!employeeRole) {
          throw new Error("RBAC 'employee' role is not seeded yet");
        }

        await tx.insert(users).values({
          email: employeeData.email,
          passwordHash,
          name: createdEmployee.name,
          roleId: employeeRole.id,
          employeeId: createdEmployee.id,
          isActive: createdEmployee.isActive,
        });
        accountCreated = true;
      }

      return { createdEmployee, accountCreated };
    });

    logger.info(
      {
        event: 'employee.created',
        employeeId: createdResult.createdEmployee.id,
        serviceType: createdResult.createdEmployee.serviceType,
        isActive: createdResult.createdEmployee.isActive,
        accountCreated: createdResult.accountCreated,
      },
      'Employee added',
    );

    return {
      outcome: 'created',
      employee: createdResult.createdEmployee,
      accountCreated: createdResult.accountCreated,
    };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { outcome: 'email_conflict' };
    }

    throw error;
  }
};

export const listEmployees = async (
  filter: ListEmployeesFilter = {},
  scopedEmployeeId?: number,
): Promise<Employee[]> => {
  const conditions: SQL[] = [];

  if (scopedEmployeeId !== undefined) {
    conditions.push(eq(employees.id, scopedEmployeeId));
  }

  if (filter.serviceType) {
    conditions.push(eq(employees.serviceType, filter.serviceType));
  }

  if (filter.activeOnly) {
    conditions.push(eq(employees.isActive, true));
  }

  const query = db.select().from(employees);
  const filteredQuery = conditions.length > 0 ? query.where(and(...conditions)) : query;

  return filteredQuery.orderBy(asc(employees.serviceType), asc(employees.id));
};

export const getEmployeeById = async (id: number): Promise<Employee | null> => {
  const [employee] = await db
    .select()
    .from(employees)
    .where(eq(employees.id, id))
    .limit(1);

  return employee ?? null;
};

export const updateEmployeeStatus = async (
  id: number,
  isActive: boolean,
): Promise<Employee | null> => {
  const [updatedEmployee] = await db
    .update(employees)
    .set({ isActive })
    .where(eq(employees.id, id))
    .returning();

  if (!updatedEmployee) {
    return null;
  }

  logger.info(
    {
      event: 'employee.status_updated',
      employeeId: updatedEmployee.id,
      isActive: updatedEmployee.isActive,
    },
    'Employee availability status updated',
  );

  return updatedEmployee;
};

export const updateEmployeeLocation = async (
  id: number,
  location: UpdateEmployeeLocationInput,
): Promise<Employee | null> => {
  const [updatedEmployee] = await db
    .update(employees)
    .set({
      lastLatitude: location.latitude,
      lastLongitude: location.longitude,
      ...(location.address !== undefined ? { lastAddress: location.address } : {}),
      lastLocationUpdatedAt: new Date(),
    })
    .where(eq(employees.id, id))
    .returning();

  if (!updatedEmployee) {
    return null;
  }

  logger.info(
    {
      event: 'employee.location_updated',
      employeeId: updatedEmployee.id,
      latitude: updatedEmployee.lastLatitude,
      longitude: updatedEmployee.lastLongitude,
      hasAddress: updatedEmployee.lastAddress !== null,
    },
    'Employee live location updated from employee app',
  );

  return updatedEmployee;
};

export const updateEmployeePushToken = async (
  id: number,
  input: UpdateEmployeePushTokenInput,
): Promise<Employee | null> => {
  const inferredPlatform =
    input.pushToken === null
      ? null
      : input.pushPlatform ??
        (input.pushToken.startsWith('ExponentPushToken[') ||
        input.pushToken.startsWith('ExpoPushToken[')
          ? 'expo'
          : null);

  const [updatedEmployee] = await db
    .update(employees)
    .set({
      pushToken: input.pushToken,
      pushPlatform: inferredPlatform,
      pushTokenUpdatedAt: input.pushToken === null ? null : new Date(),
    })
    .where(eq(employees.id, id))
    .returning();

  if (!updatedEmployee) {
    return null;
  }

  logger.info(
    {
      event: 'employee.push_token_updated',
      employeeId: updatedEmployee.id,
      registered: updatedEmployee.pushToken !== null,
      pushPlatform: updatedEmployee.pushPlatform,
    },
    updatedEmployee.pushToken
      ? 'Employee mobile app push token registered'
      : 'Employee mobile app push token cleared',
  );

  return updatedEmployee;
};

export const deleteEmployee = async (id: number): Promise<DeleteEmployeeResult> => {
  const existingEmployee = await getEmployeeById(id);
  if (!existingEmployee) {
    return { outcome: 'not_found' };
  }

  const [linkedAppointment] = await db
    .select({ id: appointments.id })
    .from(appointments)
    .where(eq(appointments.employeeId, id))
    .limit(1);

  // Preserve appointment history by soft-deactivating when appointments already exist.
  if (linkedAppointment) {
    const deactivatedEmployee = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(employees)
        .set({ isActive: false })
        .where(eq(employees.id, id))
        .returning();

      await tx
        .update(users)
        .set({ isActive: false })
        .where(eq(users.employeeId, id));

      return updated;
    });

    logger.info(
      { event: 'employee.deactivated', employeeId: id },
      'Employee soft-deactivated due to existing appointments',
    );

    return { outcome: 'deactivated', employee: deactivatedEmployee };
  }

  await db.transaction(async (tx) => {
    await tx.delete(users).where(eq(users.employeeId, id));
    await tx.delete(employees).where(eq(employees.id, id));
  });

  logger.info(
    { event: 'employee.deleted', employeeId: id },
    'Employee permanently deleted',
  );

  return { outcome: 'deleted', employee: existingEmployee };
};
