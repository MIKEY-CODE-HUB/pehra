import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import { getPool } from './db/pool.js';
import { getConfig } from './config/env.js';
import { createLoginLimiter } from './auth/rate-limit.js';
import { createAuthRouter } from './http/routes/auth.js';
import { createSitesRouter } from './http/routes/sites.js';
import { createGuardsRouter } from './http/routes/guards.js';
import { createSupervisorRouter } from './http/routes/supervisor.js';

const PgSessionStore = connectPgSimple(session);

export function createApp({
  pool = getPool(),
  loginLimiter = createLoginLimiter(),
  testHooks = {},
} = {}) {
  const config = getConfig();
  const app = express();

  app.use(express.json());

  app.use(
    session({
      name: 'pehra.sid',
      store: new PgSessionStore({
        pool,
        tableName: 'user_sessions',
        createTableIfMissing: false,
      }),
      secret: config.sessionSecret,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.nodeEnv === 'production',
        maxAge: 1000 * 60 * 60 * 12,
      },
    })
  );

  app.get('/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.status(200).json({ status: 'ok', db: 'ok' });
    } catch {
      res.status(503).json({
        error: {
          code: 'DB_UNAVAILABLE',
          message: 'Database health check failed',
          details: [],
        },
      });
    }
  });

  app.use('/api/auth', createAuthRouter({ pool, loginLimiter }));
  app.use('/api/sites', createSitesRouter({ pool }));
  app.use('/api/guards', createGuardsRouter({ pool }));
  app.use('/api', createSupervisorRouter({ pool, testHooks }));

  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    const code = err.code || 'INTERNAL_ERROR';
    const message =
      status >= 500 ? 'Internal server error' : err.message || 'Request failed';
    res.status(status).json({
      error: {
        code,
        message,
        details: err.details || [],
      },
    });
  });

  return app;
}
