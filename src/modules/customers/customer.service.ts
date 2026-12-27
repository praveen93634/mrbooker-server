import { and, asc, eq, ilike, inArray, type SQL } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { customers, type Customer } from '../../db/schema/index.js';
import { logger } from '../../utils/logger.js';
import { buildPhoneMatchCandidates, normalizePhone } from '../../utils/validation.js';
import {
  createCustomerSchema,
  findCustomerSchema,
  type CreateCustomerInput,
  type FindCustomerInput,
} from './customer.schema.js';

export type CreateCustomerResult =
  | { outcome: 'created'; customer: Customer }
  | { outcome: 'already_exists'; customer: Customer };

const isUniqueViolation = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const candidate = error as { code?: unknown; cause?: { code?: unknown } };
  return candidate.code === '23505' || candidate.cause?.code === '23505';
};

export const findCustomerById = async (id: number): Promise<Customer | null> => {
  const [customer] = await db
    .select()
    .from(customers)
    .where(eq(customers.id, id))
    .limit(1);

  return customer ?? null;
};

export const findCustomerByPhone = async (phone: string): Promise<Customer | null> => {
  const candidates = buildPhoneMatchCandidates(phone);
  if (candidates.length === 0) {
    return null;
  }

  const [customer] = await db
    .select()
    .from(customers)
    .where(inArray(customers.phone, candidates))
    .limit(1);

  return customer ?? null;
};

export const findCustomers = async (
  criteria: FindCustomerInput,
): Promise<Customer[]> => {
  const parsed = findCustomerSchema.parse(criteria);
  const conditions: SQL[] = [];

  if (parsed.id !== undefined) {
    conditions.push(eq(customers.id, parsed.id));
  }

  if (parsed.phone !== undefined) {
    const candidates = buildPhoneMatchCandidates(parsed.phone);
    conditions.push(
      candidates.length > 0
        ? inArray(customers.phone, candidates)
        : eq(customers.phone, normalizePhone(parsed.phone)),
    );
  }

  if (parsed.email !== undefined) {
    conditions.push(ilike(customers.email, parsed.email.toLowerCase()));
  }

  if (parsed.name !== undefined) {
    conditions.push(ilike(customers.name, `%${parsed.name}%`));
  }

  return db
    .select()
    .from(customers)
    .where(and(...conditions))
    .orderBy(asc(customers.id))
    .limit(20);
};

export const createCustomer = async (
  input: CreateCustomerInput,
): Promise<CreateCustomerResult> => {
  const customerData = createCustomerSchema.parse(input);
  const existingCustomer = await findCustomerByPhone(customerData.phone);

  if (existingCustomer) {
    return { outcome: 'already_exists', customer: existingCustomer };
  }

  try {
    const [createdCustomer] = await db
      .insert(customers)
      .values({
        name: customerData.name,
        phone: customerData.phone,
        email: customerData.email ?? null,
        address: customerData.address ?? null,
      })
      .returning();

    logger.info(
      {
        event: 'customer.created',
        customerId: createdCustomer.id,
      },
      'Customer created',
    );

    return { outcome: 'created', customer: createdCustomer };
  } catch (error) {
    if (isUniqueViolation(error)) {
      const concurrentCustomer = await findCustomerByPhone(customerData.phone);
      if (concurrentCustomer) {
        return { outcome: 'already_exists', customer: concurrentCustomer };
      }
    }

    throw error;
  }
};
