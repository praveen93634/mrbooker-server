import type { RequestHandler } from 'express';
import { ACCESS_COOKIE_NAME } from '../../modules/auth/cookie.service.js';
import {
  verifyAccessToken,
  verifyEncryptedAccessToken,
  type AccessTokenClaims,
} from '../../modules/auth/token.service.js';
import { sendResponse } from '../../utils/response.js';
import { isAllowedCookieOrigin, isStateChangingMethod } from './verifyCookieOrigin.js';

export type AuthMethod = 'bearer' | 'cookie';

declare global {
  namespace Express {
    interface Request {
      user?: AccessTokenClaims;
      authMethod?: AuthMethod;
    }
  }
}

export const authenticate: RequestHandler = async (req, res, next) => {
  const authorizationHeader = req.header('authorization');

  // When an Authorization header is explicitly sent, validate it strictly with no cookie fallback.
  if (authorizationHeader !== undefined) {
    if (!authorizationHeader.startsWith('Bearer ')) {
      sendResponse(res, {
        statusCode: 401,
        message: 'Invalid authorization header format. Expected Bearer token.',
      });
      return;
    }

    const bearerToken = authorizationHeader.slice('Bearer '.length).trim();
    if (!bearerToken) {
      sendResponse(res, {
        statusCode: 401,
        message: 'Authentication required. Bearer token is empty.',
      });
      return;
    }

    const claims = await verifyAccessToken(bearerToken);
    if (!claims) {
      sendResponse(res, {
        statusCode: 401,
        message: 'Invalid or expired access token',
      });
      return;
    }

    req.user = claims;
    req.authMethod = 'bearer';
    next();
    return;
  }

  const cookieToken = req.cookies?.[ACCESS_COOKIE_NAME];
  if (typeof cookieToken !== 'string' || cookieToken.trim().length === 0) {
    sendResponse(res, {
      statusCode: 401,
      message: 'Authentication required. Provide a Bearer token or valid session cookie.',
    });
    return;
  }

  const claims = await verifyEncryptedAccessToken(cookieToken);
  if (!claims) {
    sendResponse(res, {
      statusCode: 401,
      message: 'Invalid or expired session cookie',
    });
    return;
  }

  if (isStateChangingMethod(req.method) && !isAllowedCookieOrigin(req)) {
    sendResponse(res, {
      statusCode: 403,
      message: 'Forbidden: invalid or missing Origin for cookie-authenticated request',
    });
    return;
  }

  req.user = claims;
  req.authMethod = 'cookie';
  next();
};
