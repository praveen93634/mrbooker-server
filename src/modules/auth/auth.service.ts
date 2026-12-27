import { eq } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { roles, users } from '../../db/schema/index.js';
import { logger } from '../../utils/logger.js';
import type { RoleName } from '../rbac/rbac.constants.js';
import { getRolePermissionsByRoleId } from '../rbac/rbac.service.js';
import type { LoginInput, LogoutInput } from './auth.schema.js';
import { verifyPassword } from './password.service.js';
import {
  issueTokenPair,
  revokeRefreshTokens,
  rotateRefreshToken,
  type AccessTokenClaims,
  type TokenPairResult,
} from './token.service.js';

export type LoginResult =
  | { outcome: 'authenticated'; user: AccessTokenClaims; tokens: TokenPairResult }
  | { outcome: 'invalid_credentials' }
  | { outcome: 'inactive_user' };

export const loginWithPassword = async (input: LoginInput): Promise<LoginResult> => {
  const [userRow] = await db
    .select({
      id: users.id,
      email: users.email,
      passwordHash: users.passwordHash,
      name: users.name,
      roleId: users.roleId,
      roleName: roles.name,
      employeeId: users.employeeId,
      isActive: users.isActive,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.email, input.email))
    .limit(1);

  if (!userRow) {
    return { outcome: 'invalid_credentials' };
  }

  const passwordValid = await verifyPassword(input.password, userRow.passwordHash);
  if (!passwordValid) {
    logger.warn(
      { event: 'auth.login_failed', email: input.email },
      'Invalid password login attempt',
    );
    return { outcome: 'invalid_credentials' };
  }

  if (!userRow.isActive) {
    return { outcome: 'inactive_user' };
  }

  const permissionCodes = await getRolePermissionsByRoleId(userRow.roleId);
  const claims: AccessTokenClaims = {
    userId: userRow.id,
    email: userRow.email,
    name: userRow.name,
    role: userRow.roleName as RoleName,
    permissions: permissionCodes,
    employeeId: userRow.employeeId,
  };

  await db
    .update(users)
    .set({ lastLoginAt: new Date() })
    .where(eq(users.id, userRow.id));

  const tokens = await issueTokenPair(claims);

  logger.info(
    {
      event: 'auth.login_succeeded',
      userId: claims.userId,
      role: claims.role,
      employeeId: claims.employeeId,
    },
    'User authenticated successfully',
  );

  return {
    outcome: 'authenticated',
    user: claims,
    tokens,
  };
};

export const refreshSession = async (rawRefreshToken: string) =>
  rotateRefreshToken(rawRefreshToken);

export const logoutSession = async (
  userId: number,
  input: LogoutInput,
): Promise<void> => {
  await revokeRefreshTokens(userId, input.refreshToken, input.allDevices);
  logger.info(
    {
      event: 'auth.logout',
      userId,
      allDevices: input.allDevices,
    },
    'User session revoked',
  );
};

export const getUserProfileById = async (
  userId: number,
): Promise<AccessTokenClaims | null> => {
  const [userRow] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      roleId: users.roleId,
      roleName: roles.name,
      employeeId: users.employeeId,
      isActive: users.isActive,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.id, userId))
    .limit(1);

  if (!userRow || !userRow.isActive) {
    return null;
  }

  const permissionCodes = await getRolePermissionsByRoleId(userRow.roleId);
  return {
    userId: userRow.id,
    email: userRow.email,
    name: userRow.name,
    role: userRow.roleName as RoleName,
    permissions: permissionCodes,
    employeeId: userRow.employeeId,
  };
};
