import type { RequestHandler } from 'express';
import { isAllowedCookieOrigin } from '../../http/middleware/verifyCookieOrigin.js';
import { sendResponse } from '../../utils/response.js';
import { formatZodIssues } from '../../utils/validation.js';
import { loginSchema, logoutSchema, refreshTokenSchema } from './auth.schema.js';
import {
  getUserProfileById,
  loginWithPassword,
  logoutSession,
  refreshSession,
} from './auth.service.js';
import {
  clearAuthCookies,
  REFRESH_COOKIE_NAME,
  setAuthCookies,
} from './cookie.service.js';
import { encryptAccessToken } from './token.service.js';

const buildSanitizedAuthPayload = (
  tokens: { tokenType: 'Bearer'; expiresIn: string; refreshExpiresAt: string },
  user: unknown,
) => ({
  tokenType: tokens.tokenType,
  expiresIn: tokens.expiresIn,
  refreshExpiresAt: tokens.refreshExpiresAt,
  user,
});

const authenticateCredentials = async (
  req: Parameters<RequestHandler>[0],
  res: Parameters<RequestHandler>[1],
  mode: 'cookie' | 'token',
): Promise<void> => {
  const parsed = loginSchema.safeParse(req.body);

  if (!parsed.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Validation failed',
      errors: formatZodIssues(parsed.error.issues),
    });
    return;
  }

  const result = await loginWithPassword(parsed.data);

  switch (result.outcome) {
    case 'invalid_credentials':
      sendResponse(res, {
        statusCode: 401,
        message: 'Invalid email or password',
      });
      return;
    case 'inactive_user':
      sendResponse(res, {
        statusCode: 403,
        message: 'User account is deactivated',
      });
      return;
    case 'authenticated':
      if (mode === 'cookie') {
        const encryptedAccessToken = await encryptAccessToken(result.user);
        setAuthCookies(res, {
          ...result.tokens,
          accessToken: encryptedAccessToken,
        });
        sendResponse(res, {
          statusCode: 200,
          message: 'Authenticated successfully',
          data: buildSanitizedAuthPayload(result.tokens, result.user),
        });
        return;
      }

      sendResponse(res, {
        statusCode: 200,
        message: 'Authenticated successfully',
        data: {
          ...result.tokens,
          user: result.user,
        },
      });
      return;
  }
};

// Browser login: sets HttpOnly cookies and omits raw tokens from the JSON response.
export const login: RequestHandler = async (req, res) => {
  await authenticateCredentials(req, res, 'cookie');
};

// Non-browser client login (mobile app, CLI, API scripts): returns Bearer tokens in JSON.
export const issueToken: RequestHandler = async (req, res) => {
  await authenticateCredentials(req, res, 'token');
};

export const refresh: RequestHandler = async (req, res) => {
  const parsed = refreshTokenSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Validation failed',
      errors: formatZodIssues(parsed.error.issues),
    });
    return;
  }

  const bodyToken = parsed.data.refreshToken;
  const cookieToken =
    typeof req.cookies?.[REFRESH_COOKIE_NAME] === 'string'
      ? req.cookies[REFRESH_COOKIE_NAME]
      : undefined;

  const usingCookie = bodyToken === undefined;

  if (usingCookie && cookieToken && !isAllowedCookieOrigin(req)) {
    sendResponse(res, {
      statusCode: 403,
      message: 'Forbidden: invalid or missing Origin for cookie-authenticated request',
    });
    return;
  }

  const rawRefreshToken = bodyToken ?? cookieToken;
  if (!rawRefreshToken) {
    sendResponse(res, {
      statusCode: 401,
      message: 'Refresh token is required via cookie or request body',
    });
    return;
  }

  const result = await refreshSession(rawRefreshToken);

  switch (result.outcome) {
    case 'invalid':
      if (usingCookie) {
        clearAuthCookies(res);
      }
      sendResponse(res, {
        statusCode: 401,
        message: 'Invalid or expired refresh token',
      });
      return;
    case 'reuse_detected':
      if (usingCookie) {
        clearAuthCookies(res);
      }
      sendResponse(res, {
        statusCode: 401,
        message: 'Refresh token reuse detected. Session family has been revoked.',
      });
      return;
    case 'inactive_user':
      if (usingCookie) {
        clearAuthCookies(res);
      }
      sendResponse(res, {
        statusCode: 403,
        message: 'User account is deactivated',
      });
      return;
    case 'rotated':
      if (usingCookie) {
        const encryptedAccessToken = await encryptAccessToken(result.user);
        setAuthCookies(res, {
          ...result.tokens,
          accessToken: encryptedAccessToken,
        });
        sendResponse(res, {
          statusCode: 200,
          message: 'Tokens refreshed successfully',
          data: buildSanitizedAuthPayload(result.tokens, result.user),
        });
        return;
      }

      sendResponse(res, {
        statusCode: 200,
        message: 'Tokens refreshed successfully',
        data: {
          ...result.tokens,
          user: result.user,
        },
      });
      return;
  }
};

export const logout: RequestHandler = async (req, res) => {
  const parsed = logoutSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Validation failed',
      errors: formatZodIssues(parsed.error.issues),
    });
    return;
  }

  const cookieRefreshToken =
    typeof req.cookies?.[REFRESH_COOKIE_NAME] === 'string'
      ? req.cookies[REFRESH_COOKIE_NAME]
      : undefined;

  await logoutSession(req.user!.userId, {
    refreshToken: parsed.data.refreshToken ?? cookieRefreshToken,
    allDevices: parsed.data.allDevices,
  });

  clearAuthCookies(res);

  sendResponse(res, {
    statusCode: 200,
    message: 'Logged out successfully',
  });
};

export const getCurrentUser: RequestHandler = async (req, res) => {
  const profile = await getUserProfileById(req.user!.userId);

  if (!profile) {
    clearAuthCookies(res);
    sendResponse(res, {
      statusCode: 401,
      message: 'User account no longer active or missing',
    });
    return;
  }

  sendResponse(res, {
    statusCode: 200,
    message: 'Current user fetched successfully',
    data: profile,
  });
};
