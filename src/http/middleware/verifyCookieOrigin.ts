import type { Request } from 'express';
import { env } from '../../config/env.js';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const allowedCookieOrigins = new Set(env.CORS_ORIGINS);

export const isStateChangingMethod = (method: string): boolean =>
  STATE_CHANGING_METHODS.has(method.toUpperCase());

const extractRequestOrigin = (req: Request): string | null => {
  const originHeader = req.header('origin');
  if (originHeader && originHeader.trim().length > 0) {
    return originHeader.trim();
  }

  const refererHeader = req.header('referer');
  if (!refererHeader) {
    return null;
  }

  try {
    return new URL(refererHeader).origin;
  } catch {
    return null;
  }
};

export const isAllowedCookieOrigin = (req: Request): boolean => {
  const requestOrigin = extractRequestOrigin(req);
  if (!requestOrigin) {
    return false;
  }

  if (allowedCookieOrigins.has(requestOrigin)) {
    return true;
  }

  const host = req.get('host');
  if (host) {
    const sameOrigin = `${req.protocol}://${host}`;
    if (requestOrigin === sameOrigin) {
      return true;
    }
  }

  return false;
};
