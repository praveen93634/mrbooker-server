import { eq } from 'drizzle-orm';
import { hashPassword } from '../modules/auth/password.service.js';
import { ensureRbacSeeded, getRoleByName } from '../modules/rbac/rbac.service.js';
import { logger } from '../utils/logger.js';
import { closeDatabaseConnection, db } from './index.js';
import { employees, users, type ServiceType } from './schema/index.js';

interface SeedEmployeeInput {
  name: string;
  phone: string;
  email: string;
  serviceType: ServiceType;
  lastAddress: string;
  lastLatitude: number;
  lastLongitude: number;
}

const DEFAULT_SEED_PASSWORD = 'admin@123';

const ADMIN_SEED = {
  email: 'admin@mrbooker.local',
  name: 'System Admin',
} as const;

const EMPLOYEE_SEEDS: readonly SeedEmployeeInput[] = [
  // 5 Plumbers
  {
    name: 'Karthik Rajan',
    phone: '+919840100001',
    email: 'plumber1@mrbooker.local',
    serviceType: 'plumbing',
    lastAddress: 'Perambur, Chennai',
    lastLatitude: 13.1187,
    lastLongitude: 80.2337,
  },
  {
    name: 'Suresh Babu',
    phone: '+919840100002',
    email: 'plumber2@mrbooker.local',
    serviceType: 'plumbing',
    lastAddress: 'Nungambakkam, Chennai',
    lastLatitude: 13.0604,
    lastLongitude: 80.2496,
  },
  {
    name: 'Manikandan S',
    phone: '+919840100003',
    email: 'plumber3@mrbooker.local',
    serviceType: 'plumbing',
    lastAddress: 'Velachery, Chennai',
    lastLatitude: 12.9815,
    lastLongitude: 80.218,
  },
  {
    name: 'Dinesh Kumar',
    phone: '+919840100004',
    email: 'plumber4@mrbooker.local',
    serviceType: 'plumbing',
    lastAddress: 'Anna Nagar, Chennai',
    lastLatitude: 13.085,
    lastLongitude: 80.2101,
  },
  {
    name: 'Vigneshwaran P',
    phone: '+919840100005',
    email: 'plumber5@mrbooker.local',
    serviceType: 'plumbing',
    lastAddress: 'Adyar, Chennai',
    lastLatitude: 13.0012,
    lastLongitude: 80.2565,
  },
  // 5 Electricians
  {
    name: 'Aravindhan M',
    phone: '+919840200001',
    email: 'electrician1@mrbooker.local',
    serviceType: 'electrical',
    lastAddress: 'Kolathur, Chennai',
    lastLatitude: 13.124,
    lastLongitude: 80.2121,
  },
  {
    name: 'Prakash Natarajan',
    phone: '+919840200002',
    email: 'electrician2@mrbooker.local',
    serviceType: 'electrical',
    lastAddress: 'Saidapet, Chennai',
    lastLatitude: 13.0213,
    lastLongitude: 80.2231,
  },
  {
    name: 'Saravanan K',
    phone: '+919840200003',
    email: 'electrician3@mrbooker.local',
    serviceType: 'electrical',
    lastAddress: 'T. Nagar, Chennai',
    lastLatitude: 13.0418,
    lastLongitude: 80.2341,
  },
  {
    name: 'Balamurugan R',
    phone: '+919840200004',
    email: 'electrician4@mrbooker.local',
    serviceType: 'electrical',
    lastAddress: 'Porur, Chennai',
    lastLatitude: 13.0382,
    lastLongitude: 80.1565,
  },
  {
    name: 'Senthil Nathan',
    phone: '+919840200005',
    email: 'electrician5@mrbooker.local',
    serviceType: 'electrical',
    lastAddress: 'Tambaram, Chennai',
    lastLatitude: 12.9249,
    lastLongitude: 80.1,
  },
];

const ensureAdminAccount = async (
  adminRoleId: number,
  passwordHash: string,
): Promise<boolean> => {
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, ADMIN_SEED.email))
    .limit(1);

  if (existing) {
    return false;
  }

  await db.insert(users).values({
    email: ADMIN_SEED.email,
    passwordHash,
    name: ADMIN_SEED.name,
    roleId: adminRoleId,
    isActive: true,
  });

  return true;
};

const ensureEmployeeWithAccount = async (
  seed: SeedEmployeeInput,
  employeeRoleId: number,
  passwordHash: string,
): Promise<{ employeeCreated: boolean; userCreated: boolean }> => {
  return db.transaction(async (tx) => {
    let [employeeRow] = await tx
      .select()
      .from(employees)
      .where(eq(employees.email, seed.email))
      .limit(1);

    let employeeCreated = false;
    if (!employeeRow) {
      [employeeRow] = await tx
        .insert(employees)
        .values({
          name: seed.name,
          phone: seed.phone,
          email: seed.email,
          serviceType: seed.serviceType,
          isActive: true,
          lastAddress: seed.lastAddress,
          lastLatitude: seed.lastLatitude,
          lastLongitude: seed.lastLongitude,
          lastLocationUpdatedAt: new Date(),
        })
        .returning();
      employeeCreated = true;
    }

    const [existingUser] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, seed.email))
      .limit(1);

    let userCreated = false;
    if (!existingUser) {
      await tx.insert(users).values({
        email: seed.email,
        passwordHash,
        name: employeeRow.name,
        roleId: employeeRoleId,
        employeeId: employeeRow.id,
        isActive: employeeRow.isActive,
      });
      userCreated = true;
    }

    return { employeeCreated, userCreated };
  });
};

const runSeed = async (): Promise<void> => {
  await ensureRbacSeeded();

  const adminRole = await getRoleByName('admin');
  const employeeRole = await getRoleByName('employee');

  if (!adminRole || !employeeRole) {
    throw new Error('RBAC roles (admin, employee) were not found. Run npm run db:migrate first.');
  }

  const passwordHash = await hashPassword(DEFAULT_SEED_PASSWORD);
  const adminCreated = await ensureAdminAccount(adminRole.id, passwordHash);

  let employeesCreated = 0;
  let employeeUsersCreated = 0;

  for (const seed of EMPLOYEE_SEEDS) {
    const result = await ensureEmployeeWithAccount(seed, employeeRole.id, passwordHash);
    if (result.employeeCreated) {
      employeesCreated += 1;
    }
    if (result.userCreated) {
      employeeUsersCreated += 1;
    }
  }

  logger.info(
    {
      event: 'db.seed_completed',
      adminCreated,
      employeesCreated,
      employeeUsersCreated,
      totalSeedEmployees: EMPLOYEE_SEEDS.length,
    },
    'Database seed completed',
  );
};

runSeed()
  .catch((error) => {
    logger.error({ event: 'db.seed_failed', err: error }, 'Database seed failed');
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabaseConnection();
  });
