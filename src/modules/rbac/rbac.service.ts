import { eq } from 'drizzle-orm';
import { env } from '../../config/env.js';
import { db } from '../../db/index.js';
import { permissions, rolePermissions, roles, users } from '../../db/schema/index.js';
import { logger } from '../../utils/logger.js';
import { hashPassword } from '../auth/password.service.js';
import {
  PERMISSION_CATALOG,
  ROLE_DEFINITIONS,
  ROLE_NAMES,
  type PermissionCode,
  type RoleName,
} from './rbac.constants.js';

const isMissingRelationError = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const candidate = error as { code?: unknown; cause?: { code?: unknown } };
  return candidate.code === '42P01' || candidate.cause?.code === '42P01';
};

export const getRolePermissionsByRoleId = async (
  roleId: number,
): Promise<PermissionCode[]> => {
  const rows = await db
    .select({ code: permissions.code })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(eq(rolePermissions.roleId, roleId));

  return rows.map((row) => row.code as PermissionCode);
};

export const getRoleByName = async (name: RoleName) => {
  const [role] = await db.select().from(roles).where(eq(roles.name, name)).limit(1);
  return role ?? null;
};

export const ensureRbacSeeded = async (): Promise<void> => {
  try {
    await db.transaction(async (tx) => {
      for (const roleName of ROLE_NAMES) {
        await tx
          .insert(roles)
          .values({
            name: roleName,
            description: ROLE_DEFINITIONS[roleName].description,
          })
          .onConflictDoNothing({ target: roles.name });
      }

      for (const permission of PERMISSION_CATALOG) {
        await tx
          .insert(permissions)
          .values({
            module: permission.module,
            action: permission.action,
            code: permission.code,
            description: permission.description,
          })
          .onConflictDoNothing({ target: permissions.code });
      }

      const allRoles = await tx.select().from(roles);
      const allPermissions = await tx.select().from(permissions);

      const roleIdByName = new Map(allRoles.map((r) => [r.name, r.id]));
      const permissionIdByCode = new Map(allPermissions.map((p) => [p.code, p.id]));

      for (const roleName of ROLE_NAMES) {
        const roleId = roleIdByName.get(roleName);
        if (!roleId) {
          continue;
        }

        for (const code of ROLE_DEFINITIONS[roleName].permissions) {
          const permissionId = permissionIdByCode.get(code);
          if (!permissionId) {
            continue;
          }

          await tx
            .insert(rolePermissions)
            .values({ roleId, permissionId })
            .onConflictDoNothing();
        }
      }

      if (env.BOOTSTRAP_ADMIN_EMAIL && env.BOOTSTRAP_ADMIN_PASSWORD) {
        const adminEmail = env.BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
        const adminRoleId = roleIdByName.get('admin');

        if (adminRoleId) {
          const [existingAdmin] = await tx
            .select({ id: users.id })
            .from(users)
            .where(eq(users.email, adminEmail))
            .limit(1);

          if (!existingAdmin) {
            const passwordHash = await hashPassword(env.BOOTSTRAP_ADMIN_PASSWORD);
            await tx.insert(users).values({
              email: adminEmail,
              passwordHash,
              name: env.BOOTSTRAP_ADMIN_NAME,
              roleId: adminRoleId,
              isActive: true,
            });

            logger.info(
              { event: 'rbac.admin_bootstrapped', email: adminEmail },
              'Bootstrapped initial admin user',
            );
          }
        }
      }
    });

    logger.info({ event: 'rbac.seeded' }, 'RBAC roles and permissions verified');
  } catch (error) {
    if (isMissingRelationError(error)) {
      logger.warn(
        { event: 'rbac.seed_skipped_missing_tables' },
        'RBAC tables do not exist yet; run npm run db:migrate before using auth/RBAC endpoints',
      );
      return;
    }

    throw error;
  }
};
