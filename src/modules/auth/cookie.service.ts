import type { CookieOptions, Response } from 'express';
import { env } from '../../config/env.js';
import type { TokenPairResult } from './token.service.js';

export const ACCESS_COOKIE_NAME = 'mb_sid';
export const REFRESH_COOKIE_NAME = 'mb_rt';

const DURATION_MULTIPLIERS_MS: Record<string, number> = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
};

const DEFAULT_ACCESS_MAX_AGE_MS = 15 * 60 * 1000;

export const parseDurationMs = (duration: string): number => {
  const match = duration.trim().match(/^(\d+)\s*([smhd])$/i);
  if (!match) {
    return DEFAULT_ACCESS_MAX_AGE_MS;
  }

  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multiplier = DURATION_MULTIPLIERS_MS[unit];

  return Number.isFinite(amount) && multiplier ? amount * multiplier : DEFAULT_ACCESS_MAX_AGE_MS;
};

const buildBaseCookieOptions = (path: string): CookieOptions => ({
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: env.COOKIE_SAME_SITE,
  path,
  ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
});

export const setAuthCookies = (res: Response, tokens: TokenPairResult): void => {
  const accessMaxAgeMs = parseDurationMs(tokens.expiresIn);
  const refreshMaxAgeMs = env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;

  res.cookie(ACCESS_COOKIE_NAME, tokens.accessToken, {
    ...buildBaseCookieOptions('/'),
    maxAge: accessMaxAgeMs,
  });

  res.cookie(REFRESH_COOKIE_NAME, tokens.refreshToken, {
    ...buildBaseCookieOptions('/api/auth'),
    maxAge: refreshMaxAgeMs,
  });
};

export const clearAuthCookies = (res: Response): void => {
  res.clearCookie(ACCESS_COOKIE_NAME, buildBaseCookieOptions('/'));
  res.clearCookie(REFRESH_COOKIE_NAME, buildBaseCookieOptions('/api/auth'));
};
