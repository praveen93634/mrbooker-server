import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import { logger } from '../../utils/logger.js';
import { recordHttpRequest } from '../../utils/metrics.js';

export const requestLogger: RequestHandler = (req, res, next) => {
  const incomingRequestId = req.header('x-request-id');
  const requestId =
    incomingRequestId && incomingRequestId.trim().length > 0
      ? incomingRequestId.trim()
      : randomUUID();

  res.setHeader('x-request-id', requestId);

  const startedAt = process.hrtime.bigint();

  res.on('finish', () => {
    const durationMs =
      Math.round((Number(process.hrtime.bigint() - startedAt) / 1_000_000) * 100) / 100;
    const { statusCode } = res;

    recordHttpRequest(statusCode);

    const logPayload = {
      event: 'http.request',
      requestId,
      method: req.method,
      path: req.originalUrl,
      statusCode,
      durationMs,
    };

    if (statusCode >= 500) {
      logger.error(logPayload, 'HTTP request failed');
    } else if (statusCode >= 400) {
      logger.warn(logPayload, 'HTTP request returned client error');
    } else {
      logger.info(logPayload, 'HTTP request completed');
    }
  });

  next();
};
