import { Scalar } from '@scalar/express-api-reference';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type ErrorRequestHandler, type Express } from 'express';
import { env } from '../config/env.js';
import { checkDatabaseConnection } from '../db/index.js';
import { mcpRouter } from '../mcp/http.js';
import { appointmentRouter } from '../modules/appointments/appointment.routes.js';
import { authRouter } from '../modules/auth/auth.routes.js';
import { employeeRouter } from '../modules/employees/employee.routes.js';
import { logger } from '../utils/logger.js';
import { getMemorySnapshot, getMetricsSnapshot } from '../utils/metrics.js';
import { sendResponse } from '../utils/response.js';
import { authenticate } from './middleware/authenticate.js';
import { authorize } from './middleware/authorize.js';
import { requestLogger } from './middleware/requestLogger.js';
import { openApiDocument } from './openapi.js';

const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof SyntaxError && 'status' in err && err.status === 400) {
    sendResponse(res, {
      statusCode: 400,
      message: 'Invalid JSON request body',
    });
    return;
  }

  logger.error(
    {
      event: 'http.unhandled_error',
      requestId: res.getHeader('x-request-id'),
      method: req.method,
      path: req.originalUrl,
      err,
    },
    'Unhandled server error',
  );

  sendResponse(res, {
    statusCode: 500,
    message: 'Internal server error',
  });
};

export const createApp = (): Express => {
  const app = express();
  app.set('trust proxy', 1);
  const allowedOrigins = new Set(env.CORS_ORIGINS);

  app.use(requestLogger);
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) {
          callback(null, true);
          return;
        }

        logger.warn(
          { event: 'http.cors_blocked', origin },
          'Blocked request from disallowed CORS origin',
        );
        callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'x-api-key',
        'x-caller-phone',
        'x-request-id',
        'Accept',
        'mcp-protocol-version',
        'mcp-session-id',
        'last-event-id',
      ],
      exposedHeaders: ['x-request-id', 'Mcp-Session-Id'],
    }),
  );
  app.use(express.json());
  app.use(cookieParser());

  app.get('/health', async (_req, res) => {
    const baseSnapshot = {
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      memory: getMemorySnapshot(),
    };

    try {
      const { latencyMs } = await checkDatabaseConnection();
      sendResponse(res, {
        statusCode: 200,
        message: 'Server is healthy',
        data: {
          ...baseSnapshot,
          database: 'connected',
          dbLatencyMs: latencyMs,
        },
      });
    } catch (error) {
      logger.error({ event: 'health.db_error', err: error }, 'Database health check failed');
      sendResponse(res, {
        statusCode: 503,
        message: 'Database is disconnected',
        data: {
          ...baseSnapshot,
          database: 'disconnected',
        },
      });
    }
  });

  app.get('/metrics', authenticate, authorize('monitoring', 'read'), (_req, res) => {
    sendResponse(res, {
      statusCode: 200,
      message: 'Runtime metrics fetched successfully',
      data: getMetricsSnapshot(),
    });
  });

  app.get('/api-docs.json', (_req, res) => {
    res.status(200).json(openApiDocument);
  });
  app.use(
    '/api-docs',
    Scalar({
      url: '/api-docs.json',
      pageTitle: 'MrBooker Server API Reference',
      theme: 'kepler',
      darkMode: true,
    }),
  );

  app.use('/mcp', mcpRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/employees', employeeRouter);
  app.use('/api/appointments', appointmentRouter);

  app.use((_req, res) => {
    sendResponse(res, {
      statusCode: 404,
      message: 'Route not found',
    });
  });

  app.use(errorHandler);

  return app;
};
