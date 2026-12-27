import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { EncryptJWT, SignJWT, jwtDecrypt, jwtVerify, type JWTPayload } from 'jose';
import { env } from '../../config/env.js';
import { db } from '../../db/index.js';
import { refreshTokens, roles, users } from '../../db/schema/index.js';
import { logger } from '../../utils/logger.js';
import type { PermissionCode, RoleName } from '../rbac/rbac.constants.js';
import { getRolePermissionsByRoleId } from '../rbac/rbac.service.js';

const getJwtSecretKey = (): Uint8Array =>
  new TextEncoder().encode(env.JWT_ACCESS_SECRET);

const getCookieEncryptionKey = (): Uint8Array =>
  createHash('sha256').update(env.JWT_ACCESS_SECRET).digest();

export interface AccessTokenClaims {
  userId: number;
  email: string;
  name: string;
  role: RoleName;
  permissions: PermissionCode[];
  employeeId: number | null;
}

export interface TokenPairResult {
  tokenType: 'Bearer';
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
  refreshExpiresAt: string;
}

export type RotateRefreshResult =
  | { outcome: 'rotated'; tokens: TokenPairResult; user: AccessTokenClaims }
  | { outcome: 'invalid' }
  | { outcome: 'reuse_detected' }
  | { outcome: 'inactive_user' };

export const hashRefreshToken = (rawToken: string): string =>
  createHash('sha256').update(rawToken).digest('hex');

const generateOpaqueRefreshToken = (): string =>
  randomBytes(48).toString('base64url');

const getRefreshExpiryDate = (): Date =>
  new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

const toClaimPayload = (claims: AccessTokenClaims) => ({
  email: claims.email,
  name: claims.name,
  role: claims.role,
  permissions: claims.permissions,
  employeeId: claims.employeeId,
});

const extractClaimsFromPayload = (payload: JWTPayload): AccessTokenClaims | null => {
  const userId = payload.sub ? Number(payload.sub) : Number.NaN;
  if (!Number.isInteger(userId) || userId <= 0) {
    return null;
  }

  if (
    typeof payload.email !== 'string' ||
    typeof payload.name !== 'string' ||
    typeof payload.role !== 'string' ||
    !Array.isArray(payload.permissions)
  ) {
    return null;
  }

  return {
    userId,
    email: payload.email,
    name: payload.name,
    role: payload.role as RoleName,
    permissions: payload.permissions as PermissionCode[],
    employeeId: typeof payload.employeeId === 'number' ? payload.employeeId : null,
  };
};

export const signAccessToken = async (
  claims: AccessTokenClaims,
): Promise<string> =>
  new SignJWT(toClaimPayload(claims))
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(String(claims.userId))
    .setIssuedAt()
    .setExpirationTime(env.ACCESS_TOKEN_TTL)
    .sign(getJwtSecretKey());

/** Encrypts access claims into an opaque JWE string for HttpOnly browser cookies. */
export const encryptAccessToken = async (
  claims: AccessTokenClaims,
): Promise<string> =>
  new EncryptJWT(toClaimPayload(claims))
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setSubject(String(claims.userId))
    .setIssuedAt()
    .setExpirationTime(env.ACCESS_TOKEN_TTL)
    .encrypt(getCookieEncryptionKey());

export const verifyAccessToken = async (
  token: string,
): Promise<AccessTokenClaims | null> => {
  try {
    const { payload } = await jwtVerify(token, getJwtSecretKey(), {
      algorithms: ['HS256'],
    });
    return extractClaimsFromPayload(payload);
  } catch {
    return null;
  }
};

export const verifyEncryptedAccessToken = async (
  token: string,
): Promise<AccessTokenClaims | null> => {
  try {
    const { payload } = await jwtDecrypt(token, getCookieEncryptionKey(), {
      keyManagementAlgorithms: ['dir'],
      contentEncryptionAlgorithms: ['A256GCM'],
    });
    return extractClaimsFromPayload(payload);
  } catch {
    return null;
  }
};

export const issueTokenPair = async (
  claims: AccessTokenClaims,
  familyId = randomUUID(),
): Promise<TokenPairResult> => {
  const accessToken = await signAccessToken(claims);
  const rawRefreshToken = generateOpaqueRefreshToken();
  const refreshExpiresAt = getRefreshExpiryDate();

  await db.insert(refreshTokens).values({
    userId: claims.userId,
    tokenHash: hashRefreshToken(rawRefreshToken),
    familyId,
    expiresAt: refreshExpiresAt,
  });

  return {
    tokenType: 'Bearer',
    accessToken,
    refreshToken: rawRefreshToken,
    expiresIn: env.ACCESS_TOKEN_TTL,
    refreshExpiresAt: refreshExpiresAt.toISOString(),
  };
};

export const rotateRefreshToken = async (
  rawRefreshToken: string,
): Promise<RotateRefreshResult> => {
  const tokenHash = hashRefreshToken(rawRefreshToken);

  const [existingToken] = await db
    .select()
    .from(refreshTokens)
    .where(eq(refreshTokens.tokenHash, tokenHash))
    .limit(1);

  if (!existingToken) {
    return { outcome: 'invalid' };
  }

  // Reuse detection: an already-revoked token was replayed; revoke the whole session family.
  if (existingToken.revokedAt !== null) {
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(refreshTokens.familyId, existingToken.familyId),
          isNull(refreshTokens.revokedAt),
        ),
      );

    logger.warn(
      {
        event: 'auth.refresh_token_reuse_detected',
        userId: existingToken.userId,
        familyId: existingToken.familyId,
      },
      'Revoked token family after refresh token reuse attempt',
    );

    return { outcome: 'reuse_detected' };
  }

  if (existingToken.expiresAt <= new Date()) {
    return { outcome: 'invalid' };
  }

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
    .where(eq(users.id, existingToken.userId))
    .limit(1);

  if (!userRow || !userRow.isActive) {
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

  const newRawRefreshToken = generateOpaqueRefreshToken();
  const newRefreshExpiresAt = getRefreshExpiryDate();
  const newAccessToken = await signAccessToken(claims);

  await db.transaction(async (tx) => {
    const [insertedReplacement] = await tx
      .insert(refreshTokens)
      .values({
        userId: claims.userId,
        tokenHash: hashRefreshToken(newRawRefreshToken),
        familyId: existingToken.familyId,
        expiresAt: newRefreshExpiresAt,
      })
      .returning({ id: refreshTokens.id });

    await tx
      .update(refreshTokens)
      .set({
        revokedAt: new Date(),
        replacedById: insertedReplacement.id,
      })
      .where(eq(refreshTokens.id, existingToken.id));
  });

  return {
    outcome: 'rotated',
    user: claims,
    tokens: {
      tokenType: 'Bearer',
      accessToken: newAccessToken,
      refreshToken: newRawRefreshToken,
      expiresIn: env.ACCESS_TOKEN_TTL,
      refreshExpiresAt: newRefreshExpiresAt.toISOString(),
    },
  };
};

export const revokeRefreshTokens = async (
  userId: number,
  rawRefreshToken?: string,
  allDevices = false,
): Promise<void> => {
  const now = new Date();

  if (allDevices) {
    await db
      .update(refreshTokens)
      .set({ revokedAt: now })
      .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
    return;
  }

  if (rawRefreshToken) {
    await db
      .update(refreshTokens)
      .set({ revokedAt: now })
      .where(
        and(
          eq(refreshTokens.userId, userId),
          eq(refreshTokens.tokenHash, hashRefreshToken(rawRefreshToken)),
          isNull(refreshTokens.revokedAt),
        ),
      );
  }
};
