import type { Server } from 'node:http';
import { env } from './config/env.js';
import { checkDatabaseConnection, closeDatabaseConnection } from './db/index.js';
import { createApp } from './http/app.js';
import { ensureRbacSeeded } from './modules/rbac/rbac.service.js';
import { logger } from './utils/logger.js';

let activeServer: Server | null = null;
let isShuttingDown = false;

const shutdown = (reason: string, exitCode = 0): void => {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;
  logger.info({ event: 'server.shutdown', reason }, 'Shutting down gracefully');

  const closeDatabaseAndExit = async () => {
    try {
      await closeDatabaseConnection();
      logger.info({ event: 'db.closed' }, 'Database connection closed');
      process.exit(exitCode);
    } catch (error) {
      logger.error({ event: 'db.close_error', err: error }, 'Error closing database connection');
      process.exit(1);
    }
  };

  if (activeServer) {
    activeServer.close(() => {
      void closeDatabaseAndExit();
    });
  } else {
    void closeDatabaseAndExit();
  }
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  logger.error(
    { event: 'process.unhandled_rejection', err: reason },
    'Unhandled promise rejection',
  );
  shutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (error) => {
  logger.fatal(
    { event: 'process.uncaught_exception', err: error },
    'Uncaught exception',
  );
  shutdown('uncaughtException', 1);
});

const warmupDatabaseAndRbac = async (): Promise<void> => {
  const { latencyMs } = await checkDatabaseConnection();
  logger.info({ event: 'db.connected', latencyMs }, 'Connected to Postgres database');

  await ensureRbacSeeded();
};

const bootstrap = async (): Promise<void> => {
  const app = createApp();

  // Bind immediately on 0.0.0.0 so Zoho Catalyst's 10s startup port probe succeeds.
  await new Promise<void>((resolve) => {
    activeServer = app.listen(env.PORT, '0.0.0.0', () => {
      logger.info(
        {
          event: 'server.started',
          port: env.PORT,
          nodeEnv: env.NODE_ENV,
          logLevel: env.LOG_LEVEL,
          timezone: env.APP_TIMEZONE,
          corsOrigins: env.CORS_ORIGINS,
          docsUrl: `http://localhost:${env.PORT}/api-docs`,
        },
        `Server listening on http://0.0.0.0:${env.PORT} (API docs at /api-docs)`,
      );
      resolve();
    });
  });

  await warmupDatabaseAndRbac();
};

bootstrap().catch((error) => {
  logger.fatal({ event: 'server.start_failed', err: error }, 'Failed to start server');
  process.exit(1);
});
